import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, loadStudentLookup, makeDeptRef, mapOpsError, requireOpsStaffApi, writeAuditEvent, writeRestrictedAccessLog } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { detectCustodyConflict } = opsDomain;

export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["front_office.read", "front_office.manage", "gate.pickup.verify"], {
    allowSetupWhenFlagOff: true,
  });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const enabled = await isDepartmentEnabled(admin, guard.schoolId, "front_office_enabled");
  const mode = request.nextUrl.searchParams.get("mode") || "all";

  const [enqR, visR, pickupAuthR, handoversR, students] = await Promise.all([
    guard.hasPerm("front_office.read")
      ? admin.from("enquiries").select("id, reference_code, name, category, status, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(50)
      : Promise.resolve({ data: [] }),
    admin.from("visitor_entries").select("id, badge_code, visitor_name, purpose, entry_kind, host_decision, status, checked_in_at, checked_out_at, badge_expires_at, host_location, version, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
    guard.hasPerm("gate.pickup.verify") || guard.hasPerm("gate.pickup.resolve")
      ? admin.from("pickup_authorisations").select("id, student_id, collector_name, relationship, valid_from, valid_until, is_restricted, restriction_instruction_safe, requires_second_review, status").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100)
      : Promise.resolve({ data: [] }),
    guard.hasPerm("gate.pickup.verify") || guard.hasPerm("gate.pickup.resolve")
      ? admin.from("pickup_handovers").select("id, student_id, collector_name, handover_date, verification_method, status, hold_reason, conflict_flags, completed_at, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100)
      : Promise.resolve({ data: [] }),
    guard.hasPerm("gate.pickup.verify") || guard.hasPerm("gate.pickup.resolve")
      ? loadStudentLookup(admin, guard.schoolId)
      : Promise.resolve([]),
  ]);

  const stuMap = new Map(students.map((s) => [s.id, s]));
  const visitors = visR.data ?? [];
  const evacuationList = visitors.filter((v: { status: string }) => v.status === "checked_in");

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      departmentEnabled: enabled,
      generatedAt: new Date().toISOString(),
      mode,
      enquiries: enqR.data ?? [],
      visitors,
      evacuationRegister: evacuationList,
      students,
      pickupAuthorisations: (pickupAuthR.data ?? []).map((p: { student_id: string }) => ({
        ...p,
        student_name: stuMap.get(p.student_id)?.full_name || "Student",
        admission_no: stuMap.get(p.student_id)?.admission_no || "",
      })),
      pickupHandovers: (handoversR.data ?? []).map((h: { student_id: string }) => ({
        ...h,
        student_name: stuMap.get(h.student_id)?.full_name || "Student",
        admission_no: stuMap.get(h.student_id)?.admission_no || "",
      })),
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["front_office.manage", "gate.pickup.verify", "gate.pickup.resolve"], {
    featureFlagKey: "front_office_enabled",
  });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action || "");

  if (action === "create_visitor" || action === "check_in") {
    if (!guard.hasPerm("front_office.manage")) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Visitor management permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const visitorName = String(body?.visitorName || "").trim();
    const purpose = String(body?.purpose || "").trim();
    if (!visitorName || !purpose) {
      return privateJson(errorEnvelope({ code: "INVALID_INPUT", message: "Visitor name and purpose are required.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    }
    const badgeCode = body?.badgeCode ? String(body.badgeCode).trim().toUpperCase() : makeDeptRef("BDG");
    const status = action === "check_in" && body?.hostApproved === true ? "checked_in" : "awaiting_host";
    const expiresAt = new Date(Date.now() + 4 * 3600_000).toISOString();

    const { data, error } = await admin
      .from("visitor_entries")
      .insert({
        school_id: guard.schoolId,
        enquiry_id: body?.enquiryId ? String(body.enquiryId) : null,
        badge_code: badgeCode,
        visitor_name: visitorName.slice(0, 120),
        purpose: purpose.slice(0, 200),
        entry_kind: ["appointment", "walk_in", "vendor", "official"].includes(String(body?.entryKind)) ? String(body?.entryKind) : "walk_in",
        host_location: body?.hostLocation ? String(body.hostLocation).slice(0, 120) : null,
        host_decision: body?.hostApproved === true ? "approved" : "pending",
        host_decided_at: body?.hostApproved === true ? new Date().toISOString() : null,
        status,
        checked_in_at: status === "checked_in" ? new Date().toISOString() : null,
        checked_in_by: status === "checked_in" ? guard.profileId : null,
        badge_expires_at: expiresAt,
      })
      .select("id, badge_code, status, host_decision, checked_in_at, badge_expires_at")
      .single();

    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code === "DUPLICATE_RECORD" ? "BADGE_IN_USE" : m.code, message: m.code === "DUPLICATE_RECORD" ? "This badge is currently active and cannot be reused." : m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "visitor.created", entityType: "visitor_entry", entityId: data.id, details: { status: data.status } });
    return privateJson({ success: true, requestId: guard.requestId, visitor: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "host_decide" || action === "checkout") {
    if (!guard.hasPerm("front_office.manage")) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const visitorId = String(body?.visitorId || "");
    const { data: v } = await admin.from("visitor_entries").select("*").eq("id", visitorId).eq("school_id", guard.schoolId).maybeSingle();
    if (!v) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Visitor not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);

    if (action === "checkout") {
      if (v.status !== "checked_in") {
        return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "Only checked-in visitors can be checked out.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
      }
      const { data: upd, error } = await admin
        .from("visitor_entries")
        .update({ status: "checked_out", checked_out_at: new Date().toISOString(), checked_out_by: guard.profileId, version: v.version + 1, updated_at: new Date().toISOString() })
        .eq("id", v.id).eq("status", "checked_in")
        .select("id, status, checked_out_at").maybeSingle();
      if (error || !upd) return privateJson(errorEnvelope({ code: "CONFLICT", message: "Already checked out.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
      await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "visitor.checked_out", entityType: "visitor_entry", entityId: v.id });
      return privateJson({ success: true, requestId: guard.requestId, visitor: upd }, 200, guard.requestId, guard.routeCtx);
    }

    const decision = body?.decision === "approved" ? "approved" : "denied";
    const { data: upd, error } = await admin
      .from("visitor_entries")
      .update({
        host_decision: decision,
        host_decided_at: new Date().toISOString(),
        status: decision === "approved" ? "checked_in" : "denied",
        checked_in_at: decision === "approved" ? new Date().toISOString() : null,
        checked_in_by: decision === "approved" ? guard.profileId : null,
        version: v.version + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("id", v.id)
      .select("id, status, host_decision").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, visitor: upd }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "pickup_authorise") {
    if (!guard.hasPerm("gate.pickup.resolve")) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "MFA-verified pickup resolution permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const { data, error } = await admin
      .from("pickup_authorisations")
      .insert({
        school_id: guard.schoolId,
        student_id: String(body?.studentId || ""),
        collector_name: String(body?.collectorName || "").trim(),
        relationship: String(body?.relationship || "authorised").trim(),
        id_evidence_type: String(body?.idEvidenceType || "photo_id").trim(),
        valid_from: String(body?.validFrom || new Date().toISOString()),
        valid_until: String(body?.validUntil || new Date(Date.now() + 86400_000).toISOString()),
        is_restricted: Boolean(body?.isRestricted),
        restriction_instruction_safe: body?.restrictionInstructionSafe ? String(body.restrictionInstructionSafe).slice(0, 160) : null,
        requires_second_review: Boolean(body?.requiresSecondReview),
        approved_by: guard.profileId,
      })
      .select("id, collector_name, status, is_restricted, valid_until").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, authorisation: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "pickup_verify") {
    if (!guard.hasPerm("gate.pickup.verify") && !guard.hasPerm("gate.pickup.resolve")) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Pickup verification permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const studentId = String(body?.studentId || "");
    const authId = String(body?.authorisationId || "");
    const today = new Date().toISOString().slice(0, 10);

    const { data: pa } = await admin
      .from("pickup_authorisations")
      .select("*")
      .eq("id", authId)
      .eq("school_id", guard.schoolId)
      .eq("student_id", studentId)
      .maybeSingle();

    const nowMs = Date.now();
    const expired = !pa || pa.status !== "active" || new Date(pa.valid_until).getTime() < nowMs || new Date(pa.valid_from).getTime() > nowMs;
    const restricted = Boolean(pa?.is_restricted || pa?.requires_second_review);

    // Check conflicts with transport boarding, hostel gate out, or duplicate completed handover (D04)
    const [hoR, tripEvR, hostelR] = await Promise.all([
      admin.from("pickup_handovers").select("id").eq("school_id", guard.schoolId).eq("student_id", studentId).eq("handover_date", today).eq("status", "completed").maybeSingle(),
      admin.from("transport_trip_events").select("event_type").eq("school_id", guard.schoolId).eq("student_id", studentId).order("recorded_at", { ascending: false }).limit(1).maybeSingle(),
      admin.from("hostel_leave_passes").select("id").eq("school_id", guard.schoolId).eq("student_id", studentId).eq("status", "out").limit(1).maybeSingle(),
    ]);

    const conflict = detectCustodyConflict({
      activeTripState: tripEvR.data?.event_type === "boarded" ? "boarded" : null,
      hostelOutActive: Boolean(hostelR.data),
      existingHandoverCompleted: Boolean(hoR.data),
    });

    const conflicts = [...conflict.conflicts];
    if (expired) conflicts.push("AUTHORISATION_EXPIRED_OR_INVALID");
    if (restricted) conflicts.push("RESTRICTED_HOLD_REVIEW_REQUIRED");

    const shouldHold = conflicts.length > 0;
    const { data: ho, error: hoErr } = await admin
      .from("pickup_handovers")
      .insert({
        school_id: guard.schoolId,
        student_id: studentId,
        authorisation_id: pa?.id ?? null,
        handover_date: today,
        collector_name: pa?.collector_name || String(body?.collectorName || "Unverified"),
        verification_method: String(body?.verificationMethod || "id_check"),
        status: shouldHold ? "held" : "completed",
        hold_reason: shouldHold ? "Verification hold routed to designated reviewer" : null,
        conflict_flags: conflicts,
        verified_by: guard.profileId,
        completed_at: shouldHold ? null : new Date().toISOString(),
        idempotency_key: body?.idempotencyKey ? String(body.idempotencyKey) : null,
      })
      .select("id, status, conflict_flags, hold_reason, completed_at")
      .single();

    if (hoErr) {
      const m = mapOpsError(hoErr);
      return privateJson(errorEnvelope({ code: m.code === "DUPLICATE_RECORD" ? "DUPLICATE_HANDOVER" : m.code, message: m.code === "DUPLICATE_RECORD" ? "This student has already been handed over today." : m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }

    await writeRestrictedAccessLog(admin, { schoolId: guard.schoolId, domain: "pickup", recordId: ho.id, actorProfileId: guard.profileId, action: "create", purpose: shouldHold ? "Pickup hold recorded" : "Authorised handover completed" });
    return privateJson({ success: true, requestId: guard.requestId, handover: ho }, shouldHold ? 200 : 201, guard.requestId, guard.routeCtx);
  }

  if (action === "resolve_pickup") {
    if (!guard.hasPerm("gate.pickup.resolve") || guard.identity.mfa.currentLevel !== "aal2") {
      return privateJson(errorEnvelope({ code: "FORBIDDEN_OR_MFA_REQUIRED", message: "MFA-verified pickup resolution permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const handoverId = String(body?.handoverId || "");
    const decision = body?.decision === "completed" ? "completed" : body?.decision === "cancelled" ? "cancelled" : "denied";
    const note = String(body?.reason || "").trim();
    if (!note) {
      return privateJson(errorEnvelope({ code: "REASON_REQUIRED", message: "Enter a resolution reason before updating a held handover.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    }
    const { data: ho } = await admin.from("pickup_handovers").select("id, status").eq("id", handoverId).eq("school_id", guard.schoolId).maybeSingle();
    if (!ho) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Handover record not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    if (ho.status !== "held") {
      return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "Only held pickup handovers can be resolved.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    }
    const { data: upd, error } = await admin
      .from("pickup_handovers")
      .update({
        status: decision,
        hold_reason: note.slice(0, 240),
        resolved_note: note.slice(0, 240),
        resolved_by: guard.profileId,
        completed_at: decision === "completed" ? new Date().toISOString() : null,
      })
      .eq("id", ho.id)
      .eq("status", "held")
      .select("id, status, hold_reason, completed_at")
      .maybeSingle();
    if (error || !upd) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), error ? m.status : 409, guard.requestId, guard.routeCtx);
    }
    await writeRestrictedAccessLog(admin, { schoolId: guard.schoolId, domain: "pickup", recordId: ho.id, actorProfileId: guard.profileId, action: "update", purpose: `Hold resolved: ${decision}` });
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "pickup.hold_resolved", entityType: "pickup_handover", entityId: ho.id, reason: note.slice(0, 120), details: { decision } });
    return privateJson({ success: true, requestId: guard.requestId, handover: upd }, 200, guard.requestId, guard.routeCtx);
  }

  return privateJson(errorEnvelope({ code: "INVALID_ACTION", message: "Unsupported front office action.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
}
