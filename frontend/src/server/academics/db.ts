import type { SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import contracts from "../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { privateJson, requireAdminApi, type AdminApiContext } from "@/lib/auth/admin-guard";
import {
  resolveAuthorizedChildren,
  resolveServerIdentity,
  type IdentityResolutionResult,
} from "@/lib/auth/identity";
import { getSchoolTodayIso } from "@/lib/school";

export type AuthorizedChildLink = Awaited<ReturnType<typeof resolveAuthorizedChildren>>[number];

const { createRequestId, errorEnvelope } = contracts;

/**
 * Untyped Supabase accessor for Phase 5 academic/family tables & RPCs until hosted 000022
 * regenerates `packages/database-types/src/index.ts`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function asAcademicsClient(client: unknown): SupabaseClient<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return client as SupabaseClient<any>;
}

export async function requireAcademicsStaffApi(
  request: NextRequest,
  requiredPermissions: string[],
  options: { requireAal2?: boolean } = {}
): Promise<AdminApiContext> {
  return requireAdminApi(request, requiredPermissions, {
    requireAal2: options.requireAal2 ?? false,
  });
}

export interface FamilyAuthContext {
  ok: true;
  requestId: string;
  identity: Extract<IdentityResolutionResult, { ok: true }>;
  routeCtx: NonNullable<ReturnType<typeof createSupabaseRouteClient>>;
  profileId: string;
  ownStudent: {
    studentId: string;
    schoolId: string;
    fullName: string;
    admissionNo: string;
    status: string;
  } | null;
  linkedChildren: AuthorizedChildLink[];
}

export type FamilyAuthResult = FamilyAuthContext | { ok: false; response: ReturnType<typeof privateJson> };

/**
 * Resolves verified authenticated Family identity (student OR guardian OR both)
 * strictly from server DB (`students.profile_id` and non-revoked active `guardian_student_links`).
 * NEVER trusts client-supplied role flags, phone numbers, or surname matching.
 */
export async function requireFamilyApi(request: NextRequest): Promise<FamilyAuthResult> {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) {
    return {
      ok: false,
      response: privateJson(
        errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Service unavailable.", requestId }),
        503,
        requestId
      ),
    };
  }

  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok) {
    return {
      ok: false,
      response: privateJson(
        errorEnvelope({ code: identity.code, message: identity.message, requestId }),
        identity.status,
        requestId,
        routeCtx
      ),
    };
  }

  if (!identity.profile) {
    return {
      ok: false,
      response: privateJson(
        errorEnvelope({ code: "PROFILE_MISSING", message: "No active school profile found for this account.", requestId }),
        403,
        requestId,
        routeCtx
      ),
    };
  }

  const allowOwnStudent =
    identity.authEntryMode === "student_id" || identity.authEntryMode === null;
  const allowGuardianChildren =
    identity.authEntryMode === "guardian_email" || identity.authEntryMode === null;

  const db = asAcademicsClient(routeCtx.supabase);
  const [{ data: own }, linked] = await Promise.all([
    allowOwnStudent
      ? db
          .from("students")
          .select("id, school_id, full_name, admission_no, status")
          .eq("profile_id", identity.profile.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    allowGuardianChildren
      ? resolveAuthorizedChildren(routeCtx.supabase, identity.profile.id)
      : Promise.resolve([]),
  ]);

  return {
    ok: true,
    requestId,
    identity,
    routeCtx,
    profileId: identity.profile.id,
    ownStudent: own
      ? {
          studentId: own.id,
          schoolId: own.school_id,
          fullName: own.full_name,
          admissionNo: own.admission_no,
          status: own.status,
        }
      : null,
    linkedChildren: linked,
  };
}

/**
 * Verifies the caller may access a specific student's data for the requested scope
 * (`academic`, `finance`, `ptm`, `messages`). Returns non-disclosing 403 on denial.
 */
export function resolveScopedStudent(
  ctx: FamilyAuthContext,
  requestedStudentId: string | null,
  requiredScope: "academic" | "finance" | "ptm" | "messages" = "academic"
):
  | { studentId: string; schoolId: string; fullName: string; admissionNo: string; relationship: string; isGuardian: boolean; scopes: string[] }
  | null {
  const candidates: Array<{
    studentId: string;
    schoolId: string;
    fullName: string;
    admissionNo: string;
    relationship: string;
    isGuardian: boolean;
    scopes: string[];
  }> = [];

  if (ctx.ownStudent) {
    candidates.push({
      ...ctx.ownStudent,
      relationship: "self",
      isGuardian: false,
      scopes: ["academic", "finance", "messages"],
    });
  }
  for (const child of ctx.linkedChildren) {
    const scopes = Array.isArray(child.scopes) ? child.scopes : [];
    const allows =
      requiredScope === "ptm" ? scopes.includes("ptm") || scopes.includes("academic") : scopes.includes(requiredScope);
    if (!allows) continue;
    if (!candidates.some((c) => c.studentId === child.studentId)) {
      candidates.push({
        studentId: child.studentId,
        schoolId: child.schoolId,
        fullName: child.fullName,
        admissionNo: child.admissionNo,
        relationship: child.relationship,
        isGuardian: true,
        scopes,
      });
    }
  }

  if (candidates.length === 0) return null;
  if (!requestedStudentId) return candidates[0];
  return candidates.find((c) => c.studentId === requestedStudentId) ?? null;
}

/**
 * Checks whether the staff profile currently holds a live `teaching_assignments` row OR
 * an active published `substitutions` grant for the given section/date (and optional subject).
 */
export async function isTeacherAuthorizedForSectionDate(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: SupabaseClient<any>,
  params: {
    schoolId: string;
    teacherProfileId: string;
    sectionId: string;
    onDate?: string;
    subjectId?: string | null;
  }
): Promise<boolean> {
  const onDate = params.onDate || getSchoolTodayIso();
  let taQ = admin
    .from("teaching_assignments")
    .select("id")
    .eq("school_id", params.schoolId)
    .eq("section_id", params.sectionId)
    .eq("profile_id", params.teacherProfileId)
    .eq("status", "active")
    .lte("valid_from", onDate)
    .or(`valid_to.is.null,valid_to.gte.${onDate}`);
  if (params.subjectId) taQ = taQ.eq("subject_id", params.subjectId);
  const { data: ta } = await taQ.limit(1);
  if (ta && ta.length > 0) return true;

  const { data: subs } = await admin
    .from("substitutions")
    .select("id, timetable_entries!inner(section_id, subject_id)")
    .eq("school_id", params.schoolId)
    .eq("substitute_profile_id", params.teacherProfileId)
    .eq("substitute_date", onDate)
    .eq("status", "published")
    .eq("timetable_entries.section_id", params.sectionId);
  if (!subs || subs.length === 0) return false;
  if (!params.subjectId) return true;
  return subs.some((row: { timetable_entries?: { subject_id?: string } | Array<{ subject_id?: string }> }) => {
    const te = Array.isArray(row.timetable_entries) ? row.timetable_entries[0] : row.timetable_entries;
    return te?.subject_id === params.subjectId;
  });
}

export function mapAcademicsError(error: { code?: string; message?: string } | null | undefined): {
  status: number;
  code: string;
  message: string;
} {
  const msg = String(error?.message || "");
  if (msg.includes("AUTH_REQUIRED") || msg.includes("SESSION_REVOKED")) {
    return { status: 401, code: "UNAUTHENTICATED", message: "Please sign in again to continue." };
  }
  if (msg.includes("MFA_AAL2_REQUIRED")) {
    return {
      status: 403,
      code: "MFA_AAL2_REQUIRED",
      message: "Complete authenticator verification (MFA) before performing this action.",
    };
  }
  if (msg.includes("FORBIDDEN")) {
    return { status: 403, code: "FORBIDDEN", message: "Your account is not permitted to perform this action." };
  }
  if (msg.includes("SELF_APPROVAL_PROHIBITED")) {
    return { status: 403, code: "SELF_APPROVAL_PROHIBITED", message: "A second authorised reviewer must approve this item." };
  }
  if (msg.includes("STALE_VERSION")) {
    return { status: 409, code: "STALE_VERSION", message: "This record was updated by someone else. Refresh and try again." };
  }
  if (msg.includes("SLOT_UNAVAILABLE") || msg.includes("PTM_TIME_CLASH") || error?.code === "23505" || error?.code === "23P01") {
    return {
      status: 409,
      code: msg.includes("PTM_TIME_CLASH")
        ? "PTM_TIME_CLASH"
        : msg.includes("SLOT_UNAVAILABLE")
        ? "SLOT_UNAVAILABLE"
        : "CONFLICT",
      message: msg.includes("PTM_TIME_CLASH")
        ? "You already have a PTM meeting booked at this overlapping time."
        : msg.includes("SLOT_UNAVAILABLE")
        ? "This slot was just booked by someone else. Choose another open time."
        : "This entry overlaps or duplicates an existing active record.",
    };
  }
  if (msg.includes("INCOMPLETE_REGISTER")) {
    return { status: 422, code: "INCOMPLETE_REGISTER", message: "Mark every eligible student before finalising the register." };
  }
  if (msg.includes("INCOMPLETE_MARKS")) {
    return { status: 422, code: "INCOMPLETE_MARKS", message: "Every student must have a mark, absent, or exempt status before publishing reports." };
  }
  if (msg.includes("EXAM_NOT_READY_FOR_PUBLISH")) {
    return { status: 422, code: "EXAM_NOT_READY", message: "Move this examination to review or locked state before publishing reports." };
  }
  if (msg.includes("INVALID_SCORE") || msg.includes("ZERO_ACTIVE_WEIGHT") || msg.includes("REASON_REQUIRED") || msg.includes("SESSION_CANCELLED")) {
    return { status: 422, code: "VALIDATION_FAILED", message: msg.split("\n")[0].replace(/_/g, " ").toLowerCase() };
  }
  if (msg.includes("NOT_FOUND")) {
    return { status: 404, code: "NOT_FOUND", message: "The requested record was not found." };
  }
  return { status: 500, code: "ACADEMICS_ERROR", message: "We could not complete that academic request right now." };
}
