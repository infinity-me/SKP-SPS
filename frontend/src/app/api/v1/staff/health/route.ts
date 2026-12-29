import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, loadStudentLookup, mapOpsError, requireOpsStaffApi, writeRestrictedAccessLog } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

/**
 * P7-I Restricted Health Desk API.
 * - Clinical notes strictly require `health.notes.read` / `health.notes.write` + AAL2.
 * - ZERO override for admin, it_admin, principal, director, HR, teacher, or counsellor!
 * - `health.emergency.read` returns ONLY minimum approved emergency contacts & action instructions.
 * - Access logs NEVER copy note text!
 */
export async function GET(request: NextRequest) {
  const mode = request.nextUrl.searchParams.get("mode") || "visits";
  if (mode === "emergency") {
    const guard = await requireOpsStaffApi(request, ["health.emergency.read"], { allowSetupWhenFlagOff: true });
    if (!guard.ok) return guard.response;
    const admin = getOpsAdminClient();
    if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
    const studentId = request.nextUrl.searchParams.get("studentId");
    let q = admin.from("student_emergency_contacts").select("id, student_id, contact_name, relationship, phone_masked, action_instruction_safe, priority").eq("school_id", guard.schoolId).order("priority").limit(50);
    if (studentId) q = q.eq("student_id", studentId);
    const { data } = await q;
    return privateJson({ success: true, requestId: guard.requestId, mode: "emergency", contacts: data ?? [] }, 200, guard.requestId, guard.routeCtx);
  }

  const guard = await requireOpsStaffApi(request, ["health.notes.read"], { requireAal2: true, allowSetupWhenFlagOff: true });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const [{ data: visits }, students, enabled] = await Promise.all([
    admin
      .from("health_visits")
      .select("id, student_id, visit_date, complaint_category, clinical_note_private, follow_up_action_private, family_summary_safe, family_summary_released, created_at")
      .eq("school_id", guard.schoolId)
      .order("visit_date", { ascending: false })
      .limit(50),
    loadStudentLookup(admin, guard.schoolId),
    isDepartmentEnabled(admin, guard.schoolId, "health_enabled"),
  ]);
  const stuMap = new Map(students.map((s) => [s.id, s]));

  if ((visits ?? []).length > 0) {
    await writeRestrictedAccessLog(admin, { schoolId: guard.schoolId, domain: "health", recordId: visits![0].id, actorProfileId: guard.profileId, action: "view", purpose: "Routine nurse desk review" });
  }
  const enriched = (visits ?? []).map((v: { student_id: string }) => ({
    ...v,
    student_name: stuMap.get(v.student_id)?.full_name || "Student",
    admission_no: stuMap.get(v.student_id)?.admission_no || "",
  }));
  const { data: contacts } = await admin.from("student_emergency_contacts").select("id, student_id, contact_name, relationship, phone_masked, action_instruction_safe, priority").eq("school_id", guard.schoolId).order("priority").limit(100);
  return privateJson({
    success: true,
    requestId: guard.requestId,
    departmentEnabled: enabled,
    visits: enriched,
    contacts: (contacts ?? []).map((c: { student_id: string }) => ({ ...c, student_name: stuMap.get(c.student_id)?.full_name || "Student" })),
    students,
  }, 200, guard.requestId, guard.routeCtx);
}

export async function POST(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["health.notes.write"], { requireAal2: true, featureFlagKey: "health_enabled" });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action || "create_visit");

  if (action === "save_emergency_contact") {
    const { data, error } = await admin.from("student_emergency_contacts").insert({
      school_id: guard.schoolId,
      student_id: String(body?.studentId || ""),
      contact_name: String(body?.contactName || "").trim(),
      relationship: String(body?.relationship || "Guardian").trim(),
      phone_masked: String(body?.phoneMasked || "").trim().slice(0, 30),
      action_instruction_safe: body?.actionInstructionSafe ? String(body.actionInstructionSafe).slice(0, 160) : null,
      priority: Math.max(1, Math.min(5, Number(body?.priority || 1))),
      updated_by: guard.profileId,
    }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, contact: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "release_summary" || action === "update_visit") {
    const visitId = String(body?.visitId || "");
    const safeSummary = body?.familySummary ? String(body.familySummary).slice(0, 300) : null;
    const { data, error } = await admin.from("health_visits").update({
      family_summary_safe: safeSummary,
      family_summary_released: Boolean(body?.releaseSummaryToFamily && safeSummary),
      updated_at: new Date().toISOString(),
    }).eq("id", visitId).eq("school_id", guard.schoolId).select("id, family_summary_safe, family_summary_released").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    await writeRestrictedAccessLog(admin, { schoolId: guard.schoolId, domain: "health", recordId: visitId, actorProfileId: guard.profileId, action: "update", purpose: "Update safe family summary release" });
    return privateJson({ success: true, requestId: guard.requestId, visit: data }, 200, guard.requestId, guard.routeCtx);
  }

  const purpose = String(body?.purpose || "").trim();
  if (!purpose) {
    return privateJson(errorEnvelope({ code: "PURPOSE_REQUIRED", message: "Record the access purpose before saving.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }

  const { data, error } = await admin
    .from("health_visits")
    .insert({
      school_id: guard.schoolId,
      student_id: String(body?.studentId || ""),
      visit_date: String(body?.visitDate || new Date().toISOString().slice(0, 10)),
      complaint_category: String(body?.category || "general").slice(0, 60),
      clinical_note_private: String(body?.clinicalNote || "").slice(0, 2000),
      follow_up_action_private: body?.followUp ? String(body.followUp).slice(0, 500) : null,
      family_summary_safe: body?.familySummary ? String(body.familySummary).slice(0, 300) : null,
      family_summary_released: Boolean(body?.releaseSummaryToFamily && body?.familySummary),
      recorded_by: guard.profileId,
    })
    .select("id, student_id, visit_date, complaint_category, family_summary_released")
    .single();
  if (error) {
    const m = mapOpsError(error);
    return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
  }

  // Strictly NO clinical note text in restricted_access_logs or inbox notifications!
  await writeRestrictedAccessLog(admin, { schoolId: guard.schoolId, domain: "health", recordId: data.id, actorProfileId: guard.profileId, action: "create", purpose });
  return privateJson({ success: true, requestId: guard.requestId, visit: data }, 201, guard.requestId, guard.routeCtx);
}
