import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../../../packages/database-types/src/index";
import { getBearerTokenForClient, getTransportAuthErrorForClient } from "@/lib/supabase/server";
import { getSchoolTodayIso } from "@/lib/school";
import {
  extractJwtSessionId,
  isRoleAllowedForEntryMode,
  readSessionEntryMode,
  type ResolvedAuthEntryMode,
} from "./school-id";
import {
  isGuardianLinkActive,
  isMembershipDateActive,
  isMfaRequiredForRoles,
  resolveDashboardRoute,
} from "./roles";

export interface ResolvedMembership {
  membershipId: string;
  schoolId: string;
  branchId: string | null;
  roleCode: string;
  roleName: string;
  validFrom: string;
  validTo: string | null;
  permissionCodes: string[];
}

export interface MfaStatus {
  currentLevel: string | null;
  nextLevel: string | null;
  mfaRequired: boolean;
  satisfied: boolean;
}

export type IdentityResolutionResult =
  | { ok: false; status: 503; code: "AUTH_UNCONFIGURED"; message: string }
  | { ok: false; status: 400; code: string; message: string }
  | { ok: false; status: 401; code: string; message: string }
  | { ok: false; status: 403; code: "ACCOUNT_SUSPENDED"; message: string }
  | {
      ok: true;
      authUser: {
        id: string;
        email: string | null;
        lastSignInAt: string | null;
      };
      authEntryMode: ResolvedAuthEntryMode | null;
      profile: {
        id: string;
        displayName: string;
        loginId: string | null;
        locale: string;
        status: string;
      } | null;
      memberships: ResolvedMembership[];
      activeRoles: string[];
      mfa: MfaStatus;
      dashboardRoute: string;
      targetPortal: string;
    };

/**
 * Authoritative server-side identity resolver backed strictly by Supabase Auth (`getUser()`)
 * and DB-stored `profiles`, `memberships`, `roles`, `role_permissions`, `permissions`.
 *
 * NEVER trusts `user_metadata`, `localStorage`, query params, or client role headers.
 */
export async function resolveServerIdentity(
  supabase: SupabaseClient<Database> | null,
  options?: { skipEntryModeFilter?: boolean }
): Promise<IdentityResolutionResult> {
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "AUTH_UNCONFIGURED",
      message: "Authentication service is not configured for this environment.",
    };
  }

  const transportErr = getTransportAuthErrorForClient(supabase);
  if (transportErr) {
    return {
      ok: false,
      status: transportErr.status,
      code: transportErr.code,
      message: transportErr.message,
    };
  }

  const bearerToken = getBearerTokenForClient(supabase);
  const {
    data: { user },
    error: authError,
  } = bearerToken ? await supabase.auth.getUser(bearerToken) : await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      status: 401,
      code: "AUTH_REQUIRED",
      message: "Please sign in to access this resource.",
    };
  }

  // Resolve verified session entry mode (`student_id`, `teacher_id`, `guardian_email`, `admin_email`).
  let sessionId = extractJwtSessionId(bearerToken);
  if (!sessionId && !bearerToken) {
    try {
      const { data: sData } = await supabase.auth.getSession();
      sessionId = extractJwtSessionId(sData?.session?.access_token);
    } catch {
      sessionId = null;
    }
  }
  const entryLookup = await readSessionEntryMode(sessionId);
  const authEntryMode: ResolvedAuthEntryMode | null = entryLookup.mode
    ? entryLookup.mode
    : entryLookup.tablePresent
    ? "direct_provider"
    : null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, display_name, login_id, locale, status")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  if (profile && profile.status !== "active") {
    return {
      ok: false,
      status: 403,
      code: "ACCOUNT_SUSPENDED",
      message: "Your account is suspended or archived. Please contact the school office.",
    };
  }

  const schoolToday = getSchoolTodayIso();
  const memberships: ResolvedMembership[] = [];

  if (profile) {
    const { data: rawMemberships } = await supabase
      .from("memberships")
      .select("id, school_id, branch_id, role_id, valid_from, valid_to, status")
      .eq("profile_id", profile.id)
      .eq("status", "active");

    const activeRows = (rawMemberships ?? []).filter((m) =>
      isMembershipDateActive(m.valid_from, m.valid_to, schoolToday)
    );

    if (activeRows.length > 0) {
      const roleIds = Array.from(new Set(activeRows.map((m) => m.role_id)));
      const [{ data: roleRows }, { data: rolePermRows }] = await Promise.all([
        supabase.from("roles").select("id, code, name").in("id", roleIds),
        supabase
          .from("role_permissions")
          .select("role_id, permission_id")
          .in("role_id", roleIds),
      ]);

      const permIds = Array.from(
        new Set((rolePermRows ?? []).map((rp) => rp.permission_id))
      );
      const { data: permRows } =
        permIds.length > 0
          ? await supabase.from("permissions").select("id, code").in("id", permIds)
          : { data: [] as Array<{ id: string; code: string }> };

      const roleById = new Map((roleRows ?? []).map((r) => [r.id, r]));
      const permById = new Map((permRows ?? []).map((p) => [p.id, p.code]));
      const permsByRole = new Map<string, string[]>();

      for (const rp of rolePermRows ?? []) {
        const code = permById.get(rp.permission_id);
        if (!code) continue;
        const list = permsByRole.get(rp.role_id) ?? [];
        if (!list.includes(code)) list.push(code);
        permsByRole.set(rp.role_id, list);
      }

      for (const row of activeRows) {
        const role = roleById.get(row.role_id);
        if (!role) continue;
        // Strict server-side entry-mode gate: a guardian email session, student ID session,
        // teacher ID session, or unrecorded direct provider session can NEVER cross roles!
        if (
          !options?.skipEntryModeFilter &&
          authEntryMode !== null &&
          !isRoleAllowedForEntryMode(authEntryMode, role.code)
        ) {
          continue;
        }
        memberships.push({
          membershipId: row.id,
          schoolId: row.school_id,
          branchId: row.branch_id,
          roleCode: role.code,
          roleName: role.name,
          validFrom: row.valid_from,
          validTo: row.valid_to,
          permissionCodes: (permsByRole.get(row.role_id) ?? []).sort(),
        });
      }
    }
  }

  const activeRoles = Array.from(new Set(memberships.map((m) => m.roleCode)));
  const mfaRequired = isMfaRequiredForRoles(activeRoles);

  let currentLevel: string | null = null;
  let nextLevel: string | null = null;
  try {
    const { data: aalData } = bearerToken
      ? await supabase.auth.mfa.getAuthenticatorAssuranceLevel(bearerToken)
      : await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    currentLevel = aalData?.currentLevel ?? null;
    nextLevel = aalData?.nextLevel ?? null;
  } catch {
    currentLevel = null;
    nextLevel = null;
  }

  const mfa: MfaStatus = {
    currentLevel,
    nextLevel,
    mfaRequired,
    satisfied: !mfaRequired || currentLevel === "aal2",
  };

  const routes = resolveDashboardRoute(activeRoles);

  return {
    ok: true,
    authUser: {
      id: user.id,
      email: user.email ?? null,
      lastSignInAt: user.last_sign_in_at ?? null,
    },
    authEntryMode,
    profile: profile
      ? {
          id: profile.id,
          displayName: profile.display_name,
          loginId: profile.login_id,
          locale: profile.locale,
          status: profile.status,
        }
      : null,
    memberships,
    activeRoles,
    mfa,
    dashboardRoute: routes.currentRoute,
    targetPortal: routes.targetRoute,
  };
}

export function hasSchoolCapability(
  identity: Extract<IdentityResolutionResult, { ok: true }>,
  schoolId: string,
  permissionCode: string
): boolean {
  return identity.memberships.some(
    (m) => m.schoolId === schoolId && m.permissionCodes.includes(permissionCode)
  );
}

/**
 * Resolves verified, active, non-revoked children strictly linked to the authenticated guardian.
 * Never links by phone, email, surname, or admission number.
 */
export async function resolveAuthorizedChildren(
  supabase: SupabaseClient<Database>,
  profileId: string
) {
  const schoolToday = getSchoolTodayIso();

  const { data: guardianRows } = await supabase
    .from("guardians")
    .select("id, school_id, verification_status")
    .eq("profile_id", profileId)
    .eq("verification_status", "verified");

  if (!guardianRows || guardianRows.length === 0) {
    return [];
  }

  const guardianIds = guardianRows.map((g) => g.id);
  const { data: linkRows } = await supabase
    .from("guardian_student_links")
    .select("id, school_id, guardian_id, student_id, relationship, scopes, starts_at, ends_at, revoked_at")
    .in("guardian_id", guardianIds)
    .is("revoked_at", null);

  const activeLinks = (linkRows ?? []).filter((l) =>
    isGuardianLinkActive(l, schoolToday)
  );

  if (activeLinks.length === 0) {
    return [];
  }

  const studentIds = Array.from(new Set(activeLinks.map((l) => l.student_id)));
  const { data: studentRows } = await supabase
    .from("students")
    .select("id, school_id, admission_no, full_name, status")
    .in("id", studentIds);

  const studentById = new Map((studentRows ?? []).map((s) => [s.id, s]));

  return activeLinks
    .map((link) => {
      const student = studentById.get(link.student_id);
      if (!student || student.school_id !== link.school_id) return null;
      return {
        linkId: link.id,
        schoolId: link.school_id,
        studentId: student.id,
        admissionNo: student.admission_no,
        fullName: student.full_name,
        studentStatus: student.status,
        relationship: link.relationship,
        scopes: link.scopes,
        startsAt: link.starts_at,
        endsAt: link.ends_at,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}
