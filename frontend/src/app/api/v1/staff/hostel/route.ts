import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, loadStudentLookup, mapOpsError, requireOpsStaffApi, writeAuditEvent } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

/**
 * P7-H Optional Hostel API — STRICTLY gated OFF when `hostel_enabled` is false!
 */
export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["hostel.read", "hostel.warden", "hostel.allocate"], {
    featureFlagKey: "hostel_enabled",
  });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const [bldR, roomsR, bedsR, allocR, passR, rollR, students] = await Promise.all([
    admin.from("hostel_buildings").select("id, code, name, status").eq("school_id", guard.schoolId).order("name"),
    admin.from("hostel_rooms").select("id, building_id, room_no, capacity, status").eq("school_id", guard.schoolId).order("room_no"),
    admin.from("hostel_beds").select("id, room_id, bed_code, status").eq("school_id", guard.schoolId).order("bed_code"),
    admin.from("hostel_allocations").select("id, bed_id, student_id, allocated_from, allocated_until, monthly_fee_paise, status").eq("school_id", guard.schoolId).eq("status", "active").limit(200),
    admin.from("hostel_leave_passes").select("id, student_id, allocation_id, out_planned_at, return_planned_at, out_actual_at, return_actual_at, guardian_approved, status, reason_safe").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
    admin.from("hostel_roll_calls").select("id, building_id, student_id, roll_date, session_kind, status, incident_note_safe, recorded_at").eq("school_id", guard.schoolId).order("roll_date", { ascending: false }).limit(100),
    loadStudentLookup(admin, guard.schoolId),
  ]);

  const stuMap = new Map(students.map((s) => [s.id, s.full_name]));
  const bldMap = new Map((bldR.data ?? []).map((b: { id: string; name: string }) => [b.id, b.name]));
  const roomMap = new Map((roomsR.data ?? []).map((r: { id: string; room_no: string; building_id: string }) => [r.id, r]));
  const bedMap = new Map((bedsR.data ?? []).map((b: { id: string; bed_code: string; room_id: string }) => [b.id, b]));

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      buildings: bldR.data ?? [],
      rooms: (roomsR.data ?? []).map((r: { building_id: string }) => ({ ...r, building_name: bldMap.get(r.building_id) || "Building" })),
      beds: (bedsR.data ?? []).map((b: { room_id: string }) => ({ ...b, room_no: roomMap.get(b.room_id)?.room_no || "" })),
      allocations: (allocR.data ?? []).map((a: { student_id: string; bed_id: string }) => {
        const bd = bedMap.get(a.bed_id);
        return { ...a, student_name: stuMap.get(a.student_id) || "Student", bed_code: bd?.bed_code || "", room_no: bd ? roomMap.get(bd.room_id)?.room_no || "" : "" };
      }),
      leavePasses: (passR.data ?? []).map((p: { student_id: string }) => ({ ...p, student_name: stuMap.get(p.student_id) || "Student" })),
      rollCalls: (rollR.data ?? []).map((rc: { student_id: string; building_id: string }) => ({ ...rc, student_name: stuMap.get(rc.student_id) || "Student", building_name: bldMap.get(rc.building_id) || "" })),
      students,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["hostel.warden", "hostel.allocate"], {
    featureFlagKey: "hostel_enabled",
  });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action || "");

  if (action === "create_building") {
    if (!guard.hasPerm("hostel.allocate")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Hostel setup permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("hostel_buildings").insert({ school_id: guard.schoolId, code: String(body?.code || "").trim().toUpperCase(), name: String(body?.name || "").trim(), status: "active" }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, building: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "create_room") {
    if (!guard.hasPerm("hostel.allocate")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Hostel setup permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("hostel_rooms").insert({ school_id: guard.schoolId, building_id: String(body?.buildingId || ""), room_no: String(body?.roomNo || "").trim(), capacity: Math.max(1, Math.min(20, Number(body?.capacity || 4))), status: "active" }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, room: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "create_bed") {
    if (!guard.hasPerm("hostel.allocate")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Hostel setup permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("hostel_beds").insert({ school_id: guard.schoolId, room_id: String(body?.roomId || ""), bed_code: String(body?.bedCode || "").trim().toUpperCase(), status: "available" }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, bed: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "create_leave_pass") {
    const { data: alloc } = await admin.from("hostel_allocations").select("id, student_id").eq("school_id", guard.schoolId).eq("id", String(body?.allocationId || "")).eq("status", "active").maybeSingle();
    if (!alloc) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Active hostel allocation not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("hostel_leave_passes").insert({
      school_id: guard.schoolId,
      student_id: alloc.student_id,
      allocation_id: alloc.id,
      out_planned_at: String(body?.outPlannedAt || new Date().toISOString()),
      return_planned_at: String(body?.returnPlannedAt || new Date(Date.now() + 86400_000).toISOString()),
      guardian_approved: Boolean(body?.guardianApproved),
      reason_safe: body?.reason ? String(body.reason).slice(0, 160) : null,
      status: "requested",
    }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, pass: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "decide_leave_pass") {
    const passId = String(body?.passId || "");
    const status = body?.decision === "approved" ? "approved" : "cancelled";
    const { data, error } = await admin.from("hostel_leave_passes").update({ status, approved_by: guard.profileId, updated_at: new Date().toISOString() }).eq("id", passId).eq("school_id", guard.schoolId).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, pass: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "propose_hostel_charge") {
    const allocId = String(body?.allocationId || "");
    const periodMonth = String(body?.periodMonth || new Date().toISOString().slice(0, 7));
    const { data: alloc } = await admin.from("hostel_allocations").select("*").eq("id", allocId).eq("school_id", guard.schoolId).maybeSingle();
    if (!alloc || alloc.monthly_fee_paise <= 0) return privateJson(errorEnvelope({ code: "INVALID_ALLOCATION", message: "Select an allocation with a positive monthly fee.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("finance_charge_intents").upsert({
      school_id: guard.schoolId,
      student_id: alloc.student_id,
      source_type: "hostel_stay",
      source_id: alloc.id,
      occurrence_key: periodMonth,
      fee_head: "hostel_fee",
      amount_paise: alloc.monthly_fee_paise,
      description: `Hostel fee proposal (${periodMonth})`,
      status: "proposed",
      proposed_by: guard.profileId,
    }, { onConflict: "school_id,source_type,source_id,occurrence_key" }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "hostel.charge_proposed", entityType: "finance_charge_intent", entityId: data.id });
    return privateJson({ success: true, requestId: guard.requestId, chargeIntent: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "allocate_bed") {
    if (!guard.hasPerm("hostel.allocate")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Bed allocation permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data: rpcRes, error } = await admin.rpc("p7_allocate_hostel_bed", {
      p_school_id: guard.schoolId,
      p_bed_id: String(body?.bedId || ""),
      p_student_id: String(body?.studentId || ""),
      p_from: String(body?.from || new Date().toISOString().slice(0, 10)),
      p_monthly_fee_paise: Math.max(0, Math.round(Number(body?.monthlyFeePaise || 0))),
      p_actor_id: guard.profileId,
    });
    if (error || !rpcRes?.ok) {
      const code = rpcRes?.code || "ALLOCATION_FAILED";
      return privateJson(errorEnvelope({ code, message: `Bed allocation rejected (${code}).`, requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, allocation: rpcRes }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "roll_call") {
    const { data, error } = await admin
      .from("hostel_roll_calls")
      .insert({
        school_id: guard.schoolId,
        building_id: String(body?.buildingId || ""),
        student_id: String(body?.studentId || ""),
        roll_date: String(body?.rollDate || new Date().toISOString().slice(0, 10)),
        session_kind: ["morning", "evening", "night"].includes(String(body?.sessionKind)) ? String(body?.sessionKind) : "evening",
        status: String(body?.status || "present"),
        incident_note_safe: body?.note ? String(body.note).slice(0, 160) : null,
        recorded_by: guard.profileId,
      })
      .select("*").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, rollCall: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "leave_gate") {
    const passId = String(body?.passId || "");
    const status = String(body?.status || "out");
    const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
    if (status === "out") patch.out_actual_at = new Date().toISOString();
    if (status === "returned") patch.return_actual_at = new Date().toISOString();
    const { data, error } = await admin.from("hostel_leave_passes").update(patch).eq("id", passId).eq("school_id", guard.schoolId).select("*").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, pass: data }, 200, guard.requestId, guard.routeCtx);
  }

  return privateJson(errorEnvelope({ code: "INVALID_ACTION", message: "Unsupported hostel action.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
}
