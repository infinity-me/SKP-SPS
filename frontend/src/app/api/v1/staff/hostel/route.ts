import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, mapOpsError, requireOpsStaffApi } from "@/server/operations/db";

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

  const [bldR, roomsR, bedsR, allocR, passR] = await Promise.all([
    admin.from("hostel_buildings").select("id, code, name, status").eq("school_id", guard.schoolId).order("name"),
    admin.from("hostel_rooms").select("id, building_id, room_no, capacity, status").eq("school_id", guard.schoolId).order("room_no"),
    admin.from("hostel_beds").select("id, room_id, bed_code, status").eq("school_id", guard.schoolId).order("bed_code"),
    admin.from("hostel_allocations").select("id, bed_id, student_id, allocated_from, allocated_until, monthly_fee_paise, status").eq("school_id", guard.schoolId).eq("status", "active").limit(200),
    admin.from("hostel_leave_passes").select("id, student_id, out_planned_at, return_planned_at, out_actual_at, return_actual_at, status").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
  ]);

  return privateJson(
    { success: true, requestId: guard.requestId, buildings: bldR.data ?? [], rooms: roomsR.data ?? [], beds: bedsR.data ?? [], allocations: allocR.data ?? [], leavePasses: passR.data ?? [] },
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
