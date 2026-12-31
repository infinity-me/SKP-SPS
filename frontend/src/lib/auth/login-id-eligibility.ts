import type { SupabaseClient } from "@supabase/supabase-js";
import { isMembershipDateActive } from "@/lib/auth/roles";
import { isStaffIdRoleCode, normalizeSchoolId } from "@/lib/auth/school-id";

export type LoginIdCategory = "student" | "staff";
export type LoginIdSourceKind = "student_admission_no" | "student_sr_no" | "employee_no" | "manual_school_id";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AdminDb = SupabaseClient<any>;

export const MAX_ADMIN_SCAN_ROWS = 50_000;
export const MAX_PROFILE_SCAN_ROWS = 50_000;
export const MAX_ACTIVE_ID_SCAN_ROWS = 50_000;

export interface LinkedSourceRecord {
  id: string;
  sourceKind: "student_admission_no" | "student_sr_no" | "employee_no";
  category: LoginIdCategory;
  schoolNumber: string;
  label: string;
  status: string;
  active: boolean;
  branchId: string | null;
  branchName: string | null;
}

export interface BranchOption {
  id: string;
  code: string;
  name: string;
  isDefault: boolean;
}

export interface EligibilityInput {
  schoolId: string;
  schoolToday?: string;
  profileId: string;
  category: LoginIdCategory;
  identifier: string;
  sourceKind: LoginIdSourceKind;
  sourceRecordId?: string | null;
  branchId?: string | null;
  excludeIdentifierId?: string | null;
  requireActiveSource?: boolean;
}

export interface EligibilityResult {
  eligible: boolean;
  status:
    | "READY"
    | "ADMIN_EMAIL_ONLY"
    | "PROFILE_INACTIVE"
    | "CATEGORY_ROLE_MISMATCH"
    | "BRANCH_INVALID"
    | "INVALID_IDENTIFIER"
    | "SOURCE_REQUIRED"
    | "SOURCE_MISMATCH"
    | "SOURCE_INACTIVE"
    | "CONFLICT_EXISTING"
    | "CONFLICT_PROFILE_CATEGORY"
    | "CHECK_FAILED";
  primaryCode: string;
  httpStatus: number;
  reasons: string[];
  identifierRaw?: string;
  identifierNorm?: string;
  resolvedBranchId?: string | null;
  linkedLabel?: string | null;
  authUserId?: string | null;
}

export function getSchoolTodayIst(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

export function firstRel<T>(rel: unknown): T | null {
  if (Array.isArray(rel)) return (rel[0] ?? null) as T | null;
  return (rel ?? null) as T | null;
}

/**
 * Loads EVERY active date-valid `admin` profile ID in this school.
 * Fails closed (`ok: false`) if a query fails OR if the scan cap is reached —
 * NEVER decide administrator exclusion from a partial scan!
 */
export async function loadSchoolAdminProfileIds(
  adminDb: AdminDb,
  schoolId: string,
  schoolToday: string
): Promise<{ ok: true; ids: Set<string> } | { ok: false; code: string; message: string }> {
  const ids = new Set<string>();
  const pageSize = 1000;
  for (let start = 0; start < MAX_ADMIN_SCAN_ROWS; start += pageSize) {
    const { data, error } = await adminDb
      .from("memberships")
      .select("id, profile_id, valid_from, valid_to, roles!inner(code)")
      .eq("school_id", schoolId)
      .eq("status", "active")
      .eq("roles.code", "admin")
      .order("id", { ascending: true })
      .range(start, start + pageSize - 1);
    if (error) {
      return { ok: false, code: "ADMIN_CHECK_FAILED", message: "Could not verify administrator exclusions." };
    }
    const rows = (data ?? []) as Array<{ profile_id: string; valid_from: string; valid_to: string | null }>;
    for (const r of rows) {
      if (isMembershipDateActive(r.valid_from, r.valid_to, schoolToday)) ids.add(r.profile_id);
    }
    if (rows.length < pageSize) return { ok: true, ids };
  }
  return {
    ok: false,
    code: "ADMIN_CHECK_INCOMPLETE",
    message: "Administrator exclusion scan reached its safety bound; refusing partial eligibility check.",
  };
}

/**
 * Loads active branches for this school so clerks choose readable branch names (never UUIDs).
 */
export async function loadSchoolBranches(
  adminDb: AdminDb,
  schoolId: string
): Promise<{ ok: true; branches: BranchOption[]; byId: Map<string, BranchOption> } | { ok: false; message: string }> {
  const { data, error } = await adminDb
    .from("branches")
    .select("id, code, name, is_default, status")
    .eq("school_id", schoolId)
    .eq("status", "active")
    .order("is_default", { ascending: false })
    .order("name", { ascending: true })
    .limit(200);
  if (error) return { ok: false, message: "Could not load school branches." };
  const branches: BranchOption[] = ((data ?? []) as Array<Record<string, unknown>>).map((b) => ({
    id: String(b.id),
    code: String(b.code || ""),
    name: String(b.name || b.code || "Branch"),
    isDefault: Boolean(b.is_default),
  }));
  const byId = new Map(branches.map((b) => [b.id, b]));
  return { ok: true, branches, byId };
}

/**
 * Loads ONLY authorized school/branch source records linked to the selected profile
 * with human-readable class/section/designation context (never exposes raw UUIDs as names).
 */
export async function listLinkedSourceRecords(
  adminDb: AdminDb,
  schoolId: string,
  profileId: string,
  category: LoginIdCategory
): Promise<{ ok: true; records: LinkedSourceRecord[]; branches: BranchOption[] } | { ok: false; message: string }> {
  const branchRes = await loadSchoolBranches(adminDb, schoolId);
  if (!branchRes.ok) return branchRes;

  const records: LinkedSourceRecord[] = [];
  if (category === "student") {
    const { data: stuRows, error: stuErr } = await adminDb
      .from("students")
      .select("id, admission_no, sr_no, full_name, status, branch_id")
      .eq("school_id", schoolId)
      .eq("profile_id", profileId)
      .order("admission_no", { ascending: true })
      .limit(50);
    if (stuErr) return { ok: false, message: "Could not load linked student records." };
    const stus = (stuRows ?? []) as Array<{
      id: string;
      admission_no: string;
      sr_no: string | null;
      full_name: string;
      status: string;
      branch_id: string | null;
    }>;

    // Enrich with latest active enrolment class/section label (so duplicate Hindi names are unmistakable!)
    const enrLabelByStu = new Map<string, string>();
    if (stus.length > 0) {
      const { data: enrRows } = await adminDb
        .from("enrolments")
        .select("student_id, roll_no, status, effective_from, sections(name, classes(name))")
        .eq("school_id", schoolId)
        .in("student_id", stus.map((s) => s.id))
        .eq("status", "active")
        .order("effective_from", { ascending: false })
        .limit(100);
      for (const er of (enrRows ?? []) as Array<Record<string, unknown>>) {
        const sid = String(er.student_id || "");
        if (!sid || enrLabelByStu.has(sid)) continue;
        const sec = firstRel<{ name?: string; classes?: unknown }>(er.sections);
        const cls = firstRel<{ name?: string }>(sec?.classes);
        const parts: string[] = [];
        if (cls?.name) parts.push(sec?.name ? `${cls.name} - ${sec.name}` : cls.name);
        if (er.roll_no != null) parts.push(`Roll ${er.roll_no}`);
        if (parts.length > 0) enrLabelByStu.set(sid, parts.join(" · "));
      }
    }

    for (const s of stus) {
      const bName = s.branch_id ? branchRes.byId.get(s.branch_id)?.name ?? null : null;
      const enrCtx = enrLabelByStu.get(s.id);
      const admStr = String(s.admission_no || "").trim();
      const srStr = s.sr_no ? String(s.sr_no).trim() : "";
      const ctxParts = [s.full_name, enrCtx, bName, s.status !== "active" ? `Status: ${s.status}` : null].filter(Boolean);
      if (admStr) {
        records.push({
          id: s.id,
          sourceKind: "student_admission_no",
          category: "student",
          schoolNumber: admStr,
          label: `Adm ${admStr} — ${ctxParts.join(" · ")}`,
          status: s.status,
          active: s.status === "active",
          branchId: s.branch_id,
          branchName: bName,
        });
      }
      if (srStr) {
        records.push({
          id: s.id,
          sourceKind: "student_sr_no",
          category: "student",
          schoolNumber: srStr,
          label: `SR ${srStr} — ${ctxParts.join(" · ")}`,
          status: s.status,
          active: s.status === "active",
          branchId: s.branch_id,
          branchName: bName,
        });
      }
    }
  } else {
    const { data: empRows, error: empErr } = await adminDb
      .from("employees")
      .select("id, employee_no, full_name, designation, status, branch_id")
      .eq("school_id", schoolId)
      .eq("profile_id", profileId)
      .order("employee_no", { ascending: true })
      .limit(50);
    if (empErr) return { ok: false, message: "Could not load linked employee records." };
    for (const e of (empRows ?? []) as Array<{
      id: string;
      employee_no: string;
      full_name: string;
      designation: string;
      status: string;
      branch_id: string | null;
    }>) {
      const bName = e.branch_id ? branchRes.byId.get(e.branch_id)?.name ?? null : null;
      const empNo = String(e.employee_no || "").trim();
      const ctxParts = [e.full_name, e.designation, bName, e.status !== "active" ? `Status: ${e.status}` : null].filter(Boolean);
      if (empNo) {
        records.push({
          id: e.id,
          sourceKind: "employee_no",
          category: "staff",
          schoolNumber: empNo,
          label: `Emp ${empNo} — ${ctxParts.join(" · ")}`,
          status: e.status,
          active: e.status === "active",
          branchId: e.branch_id,
          branchName: bName,
        });
      }
    }
  }

  return { ok: true, records, branches: branchRes.branches };
}

/**
 * Single authoritative server-side eligibility evaluator shared by:
 * - POST `preview_batch` (side-effect free)
 * - POST `assign`
 * - POST `reactivate`
 * - POST `issue_recovery_token`
 *
 * Re-reads live DB state on every call so a stale preview can never authorize a write.
 */
export async function evaluateLoginIdEligibility(
  adminDb: AdminDb,
  input: EligibilityInput,
  preloadedAdminIds?: Set<string>
): Promise<EligibilityResult> {
  const schoolToday = input.schoolToday || getSchoolTodayIst();
  const requireActiveSource = input.requireActiveSource !== false;

  const idCheck = normalizeSchoolId(input.identifier);
  if (!idCheck.ok) {
    return {
      eligible: false,
      status: "INVALID_IDENTIFIER",
      primaryCode: idCheck.code,
      httpStatus: 422,
      reasons: ["Invalid school identifier format (emails and spaces are not permitted; leading zeros are preserved)."],
    };
  }

  // 1. Active profile check
  const { data: prof, error: profErr } = await adminDb
    .from("profiles")
    .select("id, auth_user_id, display_name, status")
    .eq("id", input.profileId)
    .maybeSingle();
  if (profErr) {
    return {
      eligible: false,
      status: "CHECK_FAILED",
      primaryCode: "PROFILE_QUERY_FAILED",
      httpStatus: 500,
      reasons: ["Could not verify target account status."],
    };
  }
  if (!prof || prof.status !== "active") {
    return {
      eligible: false,
      status: "PROFILE_INACTIVE",
      primaryCode: "PROFILE_INVALID",
      httpStatus: 404,
      reasons: ["Active school profile not found or account is suspended."],
    };
  }

  // 2. Fail-closed admin exclusion check across ALL active date-valid memberships
  let adminIds = preloadedAdminIds;
  if (!adminIds) {
    const admRes = await loadSchoolAdminProfileIds(adminDb, input.schoolId, schoolToday);
    if (!admRes.ok) {
      return {
        eligible: false,
        status: "CHECK_FAILED",
        primaryCode: admRes.code,
        httpStatus: 500,
        reasons: [admRes.message],
      };
    }
    adminIds = admRes.ids;
  }

  // 3. Target profile memberships inside THIS school
  const { data: memRows, error: memErr } = await adminDb
    .from("memberships")
    .select("valid_from, valid_to, branch_id, roles!inner(code)")
    .eq("school_id", input.schoolId)
    .eq("profile_id", input.profileId)
    .eq("status", "active");
  if (memErr) {
    return {
      eligible: false,
      status: "CHECK_FAILED",
      primaryCode: "MEMBERSHIP_QUERY_FAILED",
      httpStatus: 500,
      reasons: ["Could not verify school membership dates."],
    };
  }
  const activeRoles = new Set<string>();
  for (const m of (memRows ?? []) as Array<{ valid_from: string; valid_to: string | null; roles: unknown }>) {
    const rObj = firstRel<{ code?: string }>(m.roles);
    if (rObj?.code && isMembershipDateActive(m.valid_from, m.valid_to, schoolToday)) {
      activeRoles.add(rObj.code);
    }
  }
  if (adminIds.has(input.profileId) || activeRoles.has("admin")) {
    return {
      eligible: false,
      status: "ADMIN_EMAIL_ONLY",
      primaryCode: "ADMIN_ACCOUNT_EMAIL_ONLY",
      httpStatus: 403,
      reasons: ["Administrator accounts must use Admin Email + MFA only."],
    };
  }
  if (input.category === "student" && !activeRoles.has("student")) {
    return {
      eligible: false,
      status: "CATEGORY_ROLE_MISMATCH",
      primaryCode: "CATEGORY_ROLE_MISMATCH",
      httpStatus: 422,
      reasons: ["Target account does not have an active, date-valid student membership in this school."],
    };
  }
  if (input.category === "staff" && !Array.from(activeRoles).some((rc) => isStaffIdRoleCode(rc))) {
    return {
      eligible: false,
      status: "CATEGORY_ROLE_MISMATCH",
      primaryCode: "CATEGORY_ROLE_MISMATCH",
      httpStatus: 422,
      reasons: ["Target account does not have an active, date-valid staff membership in this school."],
    };
  }

  // 4. Optional branch ownership verification
  let resolvedBranchId: string | null = input.branchId ?? null;
  if (resolvedBranchId) {
    const { data: br, error: brErr } = await adminDb
      .from("branches")
      .select("id, status")
      .eq("school_id", input.schoolId)
      .eq("id", resolvedBranchId)
      .maybeSingle();
    if (brErr) {
      return {
        eligible: false,
        status: "CHECK_FAILED",
        primaryCode: "BRANCH_QUERY_FAILED",
        httpStatus: 500,
        reasons: ["Could not verify school branch."],
      };
    }
    if (!br || br.status !== "active") {
      return {
        eligible: false,
        status: "BRANCH_INVALID",
        primaryCode: "BRANCH_INVALID",
        httpStatus: 422,
        reasons: ["Selected branch is inactive or does not belong to this school."],
      };
    }
  }

  // 5. Linked source ownership, active status, branch alignment, and exact normalized number match
  let linkedLabel: string | null = null;
  if (input.sourceKind === "student_admission_no" || input.sourceKind === "student_sr_no") {
    if (input.category !== "student") {
      return {
        eligible: false,
        status: "SOURCE_MISMATCH",
        primaryCode: "SOURCE_MISMATCH",
        httpStatus: 422,
        reasons: ["Student source mapping can only be used for student Registration Numbers."],
      };
    }
    if (!input.sourceRecordId) {
      return {
        eligible: false,
        status: "SOURCE_REQUIRED",
        primaryCode: "SOURCE_RECORD_REQUIRED",
        httpStatus: 422,
        reasons: ["Select the linked student record before previewing or assigning."],
      };
    }
    const { data: stu, error: stuErr } = await adminDb
      .from("students")
      .select("id, admission_no, sr_no, full_name, status, branch_id, profile_id")
      .eq("school_id", input.schoolId)
      .eq("id", input.sourceRecordId)
      .maybeSingle();
    if (stuErr) {
      return {
        eligible: false,
        status: "CHECK_FAILED",
        primaryCode: "SOURCE_QUERY_FAILED",
        httpStatus: 500,
        reasons: ["Could not verify linked student record."],
      };
    }
    const expected = input.sourceKind === "student_admission_no" ? stu?.admission_no : stu?.sr_no;
    if (!stu || stu.profile_id !== input.profileId || !expected || String(expected).trim().toUpperCase() !== idCheck.norm) {
      return {
        eligible: false,
        status: "SOURCE_MISMATCH",
        primaryCode: "SOURCE_MISMATCH",
        httpStatus: 422,
        reasons: ["Identifier does not match the selected student record linked to this account in this school."],
      };
    }
    if (requireActiveSource && stu.status !== "active") {
      return {
        eligible: false,
        status: "SOURCE_INACTIVE",
        primaryCode: "SOURCE_INACTIVE",
        httpStatus: 422,
        reasons: [`Linked student record is currently "${stu.status}" and cannot be used for active sign-in.`],
      };
    }
    if (resolvedBranchId && stu.branch_id && stu.branch_id !== resolvedBranchId) {
      return {
        eligible: false,
        status: "BRANCH_INVALID",
        primaryCode: "SOURCE_BRANCH_MISMATCH",
        httpStatus: 422,
        reasons: ["Selected branch does not match the student record's branch."],
      };
    }
    if (!resolvedBranchId && stu.branch_id) resolvedBranchId = stu.branch_id;
    linkedLabel = `${input.sourceKind === "student_admission_no" ? "Adm" : "SR"} ${String(expected).trim()} · ${stu.full_name}`;
  } else if (input.sourceKind === "employee_no") {
    if (input.category !== "staff") {
      return {
        eligible: false,
        status: "SOURCE_MISMATCH",
        primaryCode: "SOURCE_MISMATCH",
        httpStatus: 422,
        reasons: ["Employee number mapping can only be used for staff/teacher IDs."],
      };
    }
    if (!input.sourceRecordId) {
      return {
        eligible: false,
        status: "SOURCE_REQUIRED",
        primaryCode: "SOURCE_RECORD_REQUIRED",
        httpStatus: 422,
        reasons: ["Select the linked employee record before previewing or assigning."],
      };
    }
    const { data: emp, error: empErr } = await adminDb
      .from("employees")
      .select("id, employee_no, full_name, designation, status, branch_id, profile_id")
      .eq("school_id", input.schoolId)
      .eq("id", input.sourceRecordId)
      .maybeSingle();
    if (empErr) {
      return {
        eligible: false,
        status: "CHECK_FAILED",
        primaryCode: "SOURCE_QUERY_FAILED",
        httpStatus: 500,
        reasons: ["Could not verify linked employee record."],
      };
    }
    if (!emp || emp.profile_id !== input.profileId || String(emp.employee_no || "").trim().toUpperCase() !== idCheck.norm) {
      return {
        eligible: false,
        status: "SOURCE_MISMATCH",
        primaryCode: "SOURCE_MISMATCH",
        httpStatus: 422,
        reasons: ["Identifier does not match the selected employee record linked to this account in this school."],
      };
    }
    if (requireActiveSource && emp.status !== "active") {
      return {
        eligible: false,
        status: "SOURCE_INACTIVE",
        primaryCode: "SOURCE_INACTIVE",
        httpStatus: 422,
        reasons: [`Linked employee record is currently "${emp.status}" (e.g. exited or suspended).`],
      };
    }
    if (resolvedBranchId && emp.branch_id && emp.branch_id !== resolvedBranchId) {
      return {
        eligible: false,
        status: "BRANCH_INVALID",
        primaryCode: "SOURCE_BRANCH_MISMATCH",
        httpStatus: 422,
        reasons: ["Selected branch does not match the employee record's branch."],
      };
    }
    if (!resolvedBranchId && emp.branch_id) resolvedBranchId = emp.branch_id;
    linkedLabel = `Emp ${String(emp.employee_no).trim()} · ${emp.full_name}`;
  }

  // 6. Active duplicate conflict checks (both school+category+norm AND school+profile+category)
  const { data: dupIdRows, error: dupIdErr } = await adminDb
    .from("login_identifiers")
    .select("id")
    .eq("school_id", input.schoolId)
    .eq("category", input.category)
    .eq("identifier_norm", idCheck.norm)
    .eq("status", "active")
    .limit(2);
  if (dupIdErr) {
    return {
      eligible: false,
      status: "CHECK_FAILED",
      primaryCode: "CONFLICT_QUERY_FAILED",
      httpStatus: 500,
      reasons: ["Could not check existing active school IDs."],
    };
  }
  const hasOtherId = ((dupIdRows ?? []) as Array<{ id: string }>).some((r) => r.id !== input.excludeIdentifierId);
  if (hasOtherId) {
    return {
      eligible: false,
      status: "CONFLICT_EXISTING",
      primaryCode: "IDENTIFIER_CONFLICT",
      httpStatus: 409,
      identifierRaw: idCheck.raw,
      identifierNorm: idCheck.norm,
      reasons: ["This school ID is already active for another account in this school."],
    };
  }

  const { data: dupProfRows, error: dupProfErr } = await adminDb
    .from("login_identifiers")
    .select("id, identifier_raw")
    .eq("school_id", input.schoolId)
    .eq("profile_id", input.profileId)
    .eq("category", input.category)
    .eq("status", "active")
    .limit(2);
  if (dupProfErr) {
    return {
      eligible: false,
      status: "CHECK_FAILED",
      primaryCode: "CONFLICT_QUERY_FAILED",
      httpStatus: 500,
      reasons: ["Could not check existing active mappings for this account."],
    };
  }
  const otherProfRow = ((dupProfRows ?? []) as Array<{ id: string; identifier_raw: string }>).find(
    (r) => r.id !== input.excludeIdentifierId
  );
  if (otherProfRow) {
    return {
      eligible: false,
      status: "CONFLICT_PROFILE_CATEGORY",
      primaryCode: "IDENTIFIER_CONFLICT",
      httpStatus: 409,
      identifierRaw: idCheck.raw,
      identifierNorm: idCheck.norm,
      reasons: [`This account already has an active ${input.category} login ID (${otherProfRow.identifier_raw}). Suspend it first before replacing.`],
    };
  }

  return {
    eligible: true,
    status: "READY",
    primaryCode: "READY",
    httpStatus: 200,
    reasons: [],
    identifierRaw: idCheck.raw,
    identifierNorm: idCheck.norm,
    resolvedBranchId,
    linkedLabel,
    authUserId: typeof prof.auth_user_id === "string" ? prof.auth_user_id : null,
  };
}
