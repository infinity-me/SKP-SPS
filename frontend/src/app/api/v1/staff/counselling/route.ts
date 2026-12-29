import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, loadStudentLookup, makeDeptRef, mapOpsError, requireOpsStaffApi, writeRestrictedAccessLog } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

/**
 * P7-I Strictly Isolated Counselling API.
 * - Requires `counselling.read` / `counselling.write` + AAL2.
 * - Only owning counsellor sees their private notes — ZERO override for admin/principal/HR/teacher/nurse!
 * - Excluded from all general analytics and exports!
 */
export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["counselling.read"], { requireAal2: true, allowSetupWhenFlagOff: true });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const [{ data: cases }, students, enabled] = await Promise.all([
    admin
      .from("counselling_cases")
      .select("id, case_ref, student_id, intake_category, private_note, follow_up_date, family_summary_safe, family_summary_released, status, created_at")
      .eq("school_id", guard.schoolId)
      .eq("owner_profile_id", guard.profileId)
      .order("created_at", { ascending: false })
      .limit(50),
    loadStudentLookup(admin, guard.schoolId),
    isDepartmentEnabled(admin, guard.schoolId, "counselling_enabled"),
  ]);
  const stuMap = new Map(students.map((s) => [s.id, s]));

  if ((cases ?? []).length > 0) {
    await writeRestrictedAccessLog(admin, { schoolId: guard.schoolId, domain: "counselling", recordId: cases![0].id, actorProfileId: guard.profileId, action: "view", purpose: "Counsellor caseload review" });
  }
  return privateJson({
    success: true,
    requestId: guard.requestId,
    departmentEnabled: enabled,
    cases: (cases ?? []).map((c: { student_id: string }) => ({ ...c, student_name: stuMap.get(c.student_id)?.full_name || "Student", admission_no: stuMap.get(c.student_id)?.admission_no || "" })),
    students,
  }, 200, guard.requestId, guard.routeCtx);
}

export async function POST(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["counselling.write"], { requireAal2: true, featureFlagKey: "counselling_enabled" });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action || "create_case");

  if (action === "update_case" || action === "release_summary") {
    const caseId = String(body?.caseId || "");
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body?.status && ["open", "monitoring", "referred", "closed"].includes(String(body.status))) patch.status = String(body.status);
    if (body?.followUpDate !== undefined) patch.follow_up_date = body.followUpDate ? String(body.followUpDate) : null;
    if (body?.familySummary !== undefined) {
      const safe = body.familySummary ? String(body.familySummary).slice(0, 300) : null;
      patch.family_summary_safe = safe;
      patch.family_summary_released = Boolean(body.releaseSummaryToFamily && safe);
    }
    const { data, error } = await admin.from("counselling_cases").update(patch).eq("id", caseId).eq("school_id", guard.schoolId).eq("owner_profile_id", guard.profileId).select("id, status, follow_up_date, family_summary_safe, family_summary_released").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    await writeRestrictedAccessLog(admin, { schoolId: guard.schoolId, domain: "counselling", recordId: caseId, actorProfileId: guard.profileId, action: "update", purpose: "Caseload update" });
    return privateJson({ success: true, requestId: guard.requestId, case: data }, 200, guard.requestId, guard.routeCtx);
  }

  const purpose = String(body?.purpose || "").trim();
  if (!purpose) {
    return privateJson(errorEnvelope({ code: "PURPOSE_REQUIRED", message: "Record the access purpose before saving.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }

  const { data, error } = await admin
    .from("counselling_cases")
    .insert({
      school_id: guard.schoolId,
      student_id: String(body?.studentId || ""),
      case_ref: makeDeptRef("CNS"),
      owner_profile_id: guard.profileId,
      intake_category: String(body?.category || "guidance").slice(0, 60),
      private_note: String(body?.privateNote || "").slice(0, 2000),
      follow_up_date: body?.followUpDate ? String(body.followUpDate) : null,
      family_summary_safe: body?.familySummary ? String(body.familySummary).slice(0, 300) : null,
      family_summary_released: Boolean(body?.releaseSummaryToFamily && body?.familySummary),
      status: "open",
    })
    .select("id, case_ref, student_id, intake_category, status, family_summary_released")
    .single();
  if (error) {
    const m = mapOpsError(error);
    return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
  }
  await writeRestrictedAccessLog(admin, { schoolId: guard.schoolId, domain: "counselling", recordId: data.id, actorProfileId: guard.profileId, action: "create", purpose });
  return privateJson({ success: true, requestId: guard.requestId, case: data }, 201, guard.requestId, guard.routeCtx);
}
