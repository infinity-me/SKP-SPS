import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import contracts from "../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { requireFamilyApi } from "@/server/academics/db";

const { errorEnvelope } = contracts;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyDb = SupabaseClient<any>;

export function getOpsAdminClient(): AnyDb | null {
  const c = createPhase3AdminClient();
  return c ? (c as unknown as AnyDb) : null;
}

export async function requireOpsStaffApi(
  request: NextRequest,
  allowedPerms: string[],
  opts: { requireAal2?: boolean; featureFlagKey?: string; allowSetupWhenFlagOff?: boolean } = {}
) {
  const isWrite = request.method !== "GET" && request.method !== "HEAD";
  const guard = await requireAdminApi(request, allowedPerms, {
    requireAal2: opts.requireAal2 ?? false,
    checkCsrf: isWrite,
  });
  if (!guard.ok) return guard;
  const schoolId = guard.schoolId;
  if (!schoolId || !guard.identity.profile) {
    return {
      ok: false as const,
      response: privateJson(
        errorEnvelope({ code: "NO_SCHOOL_MEMBERSHIP", message: "No active school membership found.", requestId: guard.requestId }),
        403,
        guard.requestId,
        guard.routeCtx
      ),
    };
  }

  // Optional department feature-flag gate (strictly enforced server-side!)
  if (opts.featureFlagKey && !opts.allowSetupWhenFlagOff) {
    const admin = getOpsAdminClient();
    if (admin) {
      const enabled = await isDepartmentEnabled(admin, schoolId, opts.featureFlagKey);
      if (!enabled) {
        return {
          ok: false as const,
          response: privateJson(
            errorEnvelope({
              code: "DEPARTMENT_DISABLED",
              message: "This department module is currently turned off for this school.",
              requestId: guard.requestId,
            }),
            403,
            guard.requestId,
            guard.routeCtx
          ),
        };
      }
    }
  }

  return {
    ok: true as const,
    routeCtx: guard.routeCtx,
    identity: guard.identity,
    requestId: guard.requestId,
    schoolId,
    profileId: guard.identity.profile.id,
    hasPerm: (perm: string) =>
      guard.identity.memberships.some((m) => m.schoolId === schoolId && m.permissionCodes.includes(perm)),
    hasRole: (roleCode: string) =>
      guard.identity.memberships.some((m) => m.schoolId === schoolId && m.roleCode === roleCode),
    branchIds: guard.identity.memberships
      .filter((m) => m.schoolId === schoolId)
      .map((m) => m.branchId)
      .filter((b): b is string => Boolean(b)),
  };
}

export async function isDepartmentEnabled(admin: AnyDb, schoolId: string, flagKey: string): Promise<boolean> {
  const { data, error } = await admin
    .from("feature_flags")
    .select("enabled")
    .eq("school_id", schoolId)
    .eq("key", flagKey)
    .maybeSingle();
  if (error || !data) return false;
  return Boolean(data.enabled);
}

export async function writeRestrictedAccessLog(
  admin: AnyDb,
  params: {
    schoolId: string;
    domain: "health" | "counselling" | "payroll" | "pickup" | "complaint";
    recordId: string;
    actorProfileId: string;
    action: "view" | "create" | "update" | "print" | "download" | "emergency_view";
    purpose: string;
  }
) {
  await admin.from("restricted_access_logs").insert({
    school_id: params.schoolId,
    domain: params.domain,
    record_id: params.recordId,
    actor_profile_id: params.actorProfileId,
    access_action: params.action,
    purpose: params.purpose.slice(0, 200),
  });
}

export async function writeAuditEvent(
  admin: AnyDb,
  params: {
    schoolId: string;
    actorProfileId: string;
    action: string;
    entityType: string;
    entityId?: string | null;
    reason?: string | null;
    details?: Record<string, unknown>;
  }
) {
  // Uses service_role-only SECURITY DEFINER RPC so app_private never needs PostgREST exposure.
  // Never store raw notes, passwords, UTRs, tokens, or private clinical content in audit events.
  await admin.rpc("p7_write_audit_event", {
    p_school_id: params.schoolId,
    p_actor_profile_id: params.actorProfileId,
    p_action: params.action,
    p_entity_type: params.entityType,
    p_entity_id: params.entityId ?? "unknown",
    p_reason: params.reason ?? null,
    p_redacted_diff: params.details ?? {},
  });
}

export async function writeAuditEventStrict(
  admin: AnyDb,
  params: {
    schoolId: string;
    actorProfileId: string;
    action: string;
    entityType: string;
    entityId?: string | null;
    reason?: string | null;
    details?: Record<string, unknown>;
  }
): Promise<{ ok: true } | { ok: false; code: string }> {
  try {
    const { error } = await admin.rpc("p7_write_audit_event", {
      p_school_id: params.schoolId,
      p_actor_profile_id: params.actorProfileId,
      p_action: params.action,
      p_entity_type: params.entityType,
      p_entity_id: params.entityId ?? "unknown",
      p_reason: params.reason ?? null,
      p_redacted_diff: params.details ?? {},
    });
    if (error) return { ok: false, code: String(error.code || "AUDIT_RPC_ERROR") };
    return { ok: true };
  } catch {
    return { ok: false, code: "AUDIT_EXCEPTION" };
  }
}

export async function loadStudentLookup(admin: AnyDb, schoolId: string, limit = 300) {
  const { data } = await admin
    .from("students")
    .select("id, full_name, admission_no, status")
    .eq("school_id", schoolId)
    .order("full_name")
    .limit(limit);
  return (data ?? []) as Array<{ id: string; full_name: string; admission_no: string; status: string }>;
}

export async function loadStaffLookup(admin: AnyDb, schoolId: string, limit = 200) {
  const { data: mems } = await admin
    .from("memberships")
    .select("profile_id, roles!inner(code, name)")
    .eq("school_id", schoolId)
    .eq("status", "active")
    .limit(limit * 2);
  const staffIds = new Set<string>();
  const rolesByProfile = new Map<string, string[]>();
  for (const m of mems ?? []) {
    const r = Array.isArray(m.roles) ? m.roles[0] : m.roles;
    const code = String((r as { code?: string } | null)?.code || "");
    if (!code || code === "student" || code === "guardian") continue;
    staffIds.add(String(m.profile_id));
    const arr = rolesByProfile.get(String(m.profile_id)) ?? [];
    if (!arr.includes(code)) arr.push(code);
    rolesByProfile.set(String(m.profile_id), arr);
  }
  if (staffIds.size === 0) return [] as Array<{ id: string; display_name: string; roles: string[] }>;
  const { data: profs } = await admin
    .from("profiles")
    .select("id, display_name, status")
    .in("id", Array.from(staffIds))
    .eq("status", "active")
    .order("display_name")
    .limit(limit);
  return (profs ?? []).map((p: { id: string; display_name: string }) => ({
    id: p.id,
    display_name: p.display_name,
    roles: rolesByProfile.get(p.id) ?? [],
  }));
}

export async function sha256HexServer(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function mapOpsError(err: unknown): { status: number; code: string; message: string } {
  const msg = String((err as { message?: string })?.message ?? err ?? "");
  const code = String((err as { code?: string })?.code ?? "");
  if (code === "23505") return { status: 409, code: "DUPLICATE_RECORD", message: "This record already exists." };
  if (code === "23514" || msg.includes("maker_checker")) {
    return { status: 403, code: "POLICY_OR_SOD_VIOLATION", message: "Action violates policy or separation of duties." };
  }
  if (code === "42501") return { status: 403, code: "FORBIDDEN", message: "You do not have permission for this action." };
  return { status: 400, code: "OPERATION_FAILED", message: "Could not save this record. Check the fields and try again." };
}

export async function fetchAllPaged<T>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message?: string } | null }>,
  pageSize = 1000,
  maxPages = 20
): Promise<{ rows: T[]; error: string | null; truncated: boolean }> {
  const rows: T[] = [];
  for (let p = 0; p < maxPages; p++) {
    const from = p * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await buildQuery(from, to);
    if (error) return { rows: [], error: error.message || "QUERY_FAILED", truncated: false };
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < pageSize) return { rows, error: null, truncated: false };
  }
  return { rows, error: null, truncated: true };
}

export function makeDeptRef(prefix: string): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `${prefix}-${hex}`;
}

export { requireFamilyApi };
