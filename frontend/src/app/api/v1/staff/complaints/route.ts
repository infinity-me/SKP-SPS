import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, loadStaffLookup, mapOpsError, requireOpsStaffApi, writeRestrictedAccessLog } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { pickComplaintAssignee } = opsDomain;

/**
 * P7-L Complaints & Confidential Escalation API (extends `family_cases` + `family_case_messages`).
 * - Strictly excludes implicated staff across ALL roles.
 * - Separates private internal staff notes from authorised family responses.
 * - ZERO broad admin override (`cases.family.handle` + AAL2 required!).
 */
export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["cases.family.handle"], { requireAal2: true, allowSetupWhenFlagOff: true });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const enabled = await isDepartmentEnabled(admin, guard.schoolId, "complaints_enabled");
  const { data: allCases } = await admin
    .from("family_cases")
    .select("id, case_ref, category, subject, is_confidential, status, assigned_to, implicated_profile_ids, acknowledged_at, due_at, escalated_at, appeal_status, feedback_rating, closed_at, version, created_at")
    .eq("school_id", guard.schoolId)
    .order("created_at", { ascending: false })
    .limit(100);

  // Never show a complaint to a staff member listed in `implicated_profile_ids`!
  const visible = (allCases ?? []).filter(
    (c: { implicated_profile_ids?: string[] }) => !(c.implicated_profile_ids ?? []).includes(guard.profileId)
  );
  const visibleIds = visible.map((c: { id: string }) => c.id);
  const [msgsR, staffDirectory] = await Promise.all([
    visibleIds.length > 0
      ? admin.from("family_case_messages").select("id, case_id, author_profile_id, body, is_staff_internal, created_at").eq("school_id", guard.schoolId).in("case_id", visibleIds).order("created_at", { ascending: true }).limit(500)
      : Promise.resolve({ data: [] }),
    loadStaffLookup(admin, guard.schoolId),
  ]);
  const staffMap = new Map(staffDirectory.map((s) => [s.id, s.display_name]));
  return privateJson({
    success: true,
    requestId: guard.requestId,
    departmentEnabled: enabled,
    cases: visible.map((c: { assigned_to?: string | null }) => ({ ...c, assigned_name: c.assigned_to ? staffMap.get(c.assigned_to) || "Assigned staff" : "Unassigned" })),
    messages: (msgsR.data ?? []).map((m: { author_profile_id: string }) => ({ ...m, author_name: staffMap.get(m.author_profile_id) || "User" })),
    staffDirectory,
  }, 200, guard.requestId, guard.routeCtx);
}

export async function POST(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["cases.family.handle"], { requireAal2: true, featureFlagKey: "complaints_enabled" });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action || "");
  const caseId = String(body?.caseId || "");
  const { data: c } = await admin.from("family_cases").select("*").eq("id", caseId).eq("school_id", guard.schoolId).maybeSingle();
  if (!c) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Case not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
  if ((c.implicated_profile_ids ?? []).includes(guard.profileId)) {
    return privateJson(errorEnvelope({ code: "CONFLICT_OF_INTEREST", message: "You cannot handle a case naming you.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
  }

  if (action === "reassign") {
    const picked = pickComplaintAssignee({
      candidateProfileIds: Array.isArray(body?.candidateIds) ? (body.candidateIds as string[]) : [],
      implicatedProfileIds: c.implicated_profile_ids ?? [],
      restrictedQueueFallback: null,
    });
    const { data: upd, error } = await admin
      .from("family_cases")
      .update({ assigned_to: picked.assigneeProfileId, status: picked.usedRestrictedFallback ? "escalated" : "in_progress", version: (c.version || 1) + 1, updated_at: new Date().toISOString() })
      .eq("id", c.id)
      .select("id, assigned_to, status, version").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    await writeRestrictedAccessLog(admin, { schoolId: guard.schoolId, domain: "complaint", recordId: c.id, actorProfileId: guard.profileId, action: "update", purpose: "Case reassignment" });
    return privateJson({ success: true, requestId: guard.requestId, case: upd, usedRestrictedFallback: picked.usedRestrictedFallback }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "reply") {
    const isInternal = body?.isStaffInternal !== false;
    const text = String(body?.body || "").trim();
    if (!text) return privateJson(errorEnvelope({ code: "EMPTY_BODY", message: "Message text is required.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    const { data: msg, error } = await admin
      .from("family_case_messages")
      .insert({ school_id: guard.schoolId, case_id: c.id, author_profile_id: guard.profileId, body: text.slice(0, 2000), is_staff_internal: isInternal })
      .select("id, is_staff_internal, created_at").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    if (!c.acknowledged_at) {
      await admin.from("family_cases").update({ acknowledged_at: new Date().toISOString(), status: "in_progress" }).eq("id", c.id);
    }
    return privateJson({ success: true, requestId: guard.requestId, message: msg }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "resolve" || action === "appeal_decide") {
    const patch: Record<string, unknown> = { version: (c.version || 1) + 1, updated_at: new Date().toISOString() };
    if (action === "resolve") {
      patch.status = "resolved";
      patch.closed_at = new Date().toISOString();
    } else {
      if (c.assigned_to === guard.profileId) {
        return privateJson(errorEnvelope({ code: "SELF_APPROVAL_PROHIBITED", message: "Appeal must be reviewed by a different staff member.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
      }
      patch.appeal_status = body?.upheld === true ? "upheld" : "overturned";
      patch.appeal_reviewed_by = guard.profileId;
      patch.appeal_note = String(body?.note || "").slice(0, 500);
    }
    const { data: upd } = await admin.from("family_cases").update(patch).eq("id", c.id).select("id, status, appeal_status").single();
    return privateJson({ success: true, requestId: guard.requestId, case: upd }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "acknowledge") {
    const { data: upd, error } = await admin.from("family_cases").update({ acknowledged_at: c.acknowledged_at || new Date().toISOString(), status: c.status === "open" ? "in_progress" : c.status, version: (c.version || 1) + 1, updated_at: new Date().toISOString() }).eq("id", c.id).select("id, status, acknowledged_at").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, case: upd }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "escalate_overdue") {
    const { data: upd, error } = await admin.from("family_cases").update({ escalated_at: new Date().toISOString(), status: "escalated", version: (c.version || 1) + 1, updated_at: new Date().toISOString() }).eq("id", c.id).select("id, status, escalated_at").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, case: upd }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "request_appeal") {
    const { data: upd, error } = await admin.from("family_cases").update({ appeal_status: "requested", appeal_note: String(body?.note || "").slice(0, 500), version: (c.version || 1) + 1, updated_at: new Date().toISOString() }).eq("id", c.id).select("id, status, appeal_status").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, case: upd }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "submit_feedback") {
    const rating = Math.max(1, Math.min(5, Math.round(Number(body?.rating || 5))));
    const { data: upd, error } = await admin.from("family_cases").update({ feedback_rating: rating, version: (c.version || 1) + 1, updated_at: new Date().toISOString() }).eq("id", c.id).select("id, feedback_rating").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, case: upd }, 200, guard.requestId, guard.routeCtx);
  }

  return privateJson(errorEnvelope({ code: "INVALID_ACTION", message: "Unsupported complaint action.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
}
