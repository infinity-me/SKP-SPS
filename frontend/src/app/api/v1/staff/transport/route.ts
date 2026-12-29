import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, mapOpsError, requireOpsStaffApi } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["transport.read", "transport.read_assigned", "transport.operate", "transport.assign"], {
    allowSetupWhenFlagOff: true,
  });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const [enabled, locationEnabled] = await Promise.all([
    isDepartmentEnabled(admin, guard.schoolId, "transport_enabled"),
    isDepartmentEnabled(admin, guard.schoolId, "transport_location_enabled"),
  ]);

  const isDriverOnly = !guard.hasPerm("transport.read") && !guard.hasPerm("transport.assign");
  const [vehiclesR, stopsR, routesR, assignsR, tripsR] = await Promise.all([
    isDriverOnly ? Promise.resolve({ data: [] }) : admin.from("transport_vehicles").select("id, vehicle_no, label, capacity, insurance_expires_on, fitness_expires_on, permit_expires_on, status").eq("school_id", guard.schoolId).order("vehicle_no"),
    admin.from("transport_stops").select("id, code, name, landmark, status").eq("school_id", guard.schoolId).order("name"),
    isDriverOnly
      ? admin.from("transport_routes").select("id, route_code, name, direction, effective_capacity, status").eq("school_id", guard.schoolId).eq("driver_profile_id", guard.profileId)
      : admin.from("transport_routes").select("id, route_code, version_no, name, direction, vehicle_id, driver_profile_id, effective_capacity, monthly_fee_paise, status").eq("school_id", guard.schoolId).order("route_code"),
    isDriverOnly
      ? Promise.resolve({ data: [] })
      : admin.from("transport_assignments").select("id, student_id, route_id, stop_id, direction, effective_from, status").eq("school_id", guard.schoolId).eq("status", "active").limit(500),
    isDriverOnly
      ? admin.from("transport_trips").select("id, route_id, vehicle_id, trip_date, direction, status, roster_snapshot, roster_expires_at, exception_note").eq("school_id", guard.schoolId).eq("driver_profile_id", guard.profileId).order("trip_date", { ascending: false }).limit(20)
      : admin.from("transport_trips").select("id, route_id, vehicle_id, replacement_vehicle_id, trip_date, direction, status, roster_snapshot, roster_expires_at, exception_note").eq("school_id", guard.schoolId).order("trip_date", { ascending: false }).limit(50),
  ]);

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      departmentEnabled: enabled,
      locationEnabled,
      vehicles: vehiclesR.data ?? [],
      stops: stopsR.data ?? [],
      routes: routesR.data ?? [],
      assignments: assignsR.data ?? [],
      trips: tripsR.data ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["transport.assign", "transport.operate", "transport.manage"], {
    featureFlagKey: "transport_enabled",
  });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action || "");

  if (action === "assign_seat") {
    if (!guard.hasPerm("transport.assign")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Seat assignment permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data: rpcRes, error: rpcErr } = await admin.rpc("p7_assign_transport_seat", {
      p_school_id: guard.schoolId,
      p_student_id: String(body?.studentId || ""),
      p_route_id: String(body?.routeId || ""),
      p_stop_id: String(body?.stopId || ""),
      p_direction: body?.direction === "return" ? "return" : "morning",
      p_effective_from: String(body?.effectiveFrom || new Date().toISOString().slice(0, 10)),
      p_actor_id: guard.profileId,
    });
    if (rpcErr || !rpcRes?.ok) {
      const code = rpcRes?.code || "ASSIGN_FAILED";
      return privateJson(errorEnvelope({ code, message: `Seat assignment rejected (${code}).`, requestId: guard.requestId }), code === "CAPACITY_FULL" || code === "DUPLICATE_ASSIGNMENT" ? 409 : 422, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, assignment: rpcRes }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "trip_event") {
    const tripId = String(body?.tripId || "");
    const eventType = String(body?.eventType || "");
    const { data: trip } = await admin.from("transport_trips").select("*").eq("id", tripId).eq("school_id", guard.schoolId).maybeSingle();
    if (!trip) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Trip not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    if (!guard.hasPerm("transport.manage") && trip.driver_profile_id !== guard.profileId) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "You are not assigned to this trip.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }

    const { error: evErr } = await admin.from("transport_trip_events").insert({
      school_id: guard.schoolId,
      trip_id: trip.id,
      student_id: body?.studentId ? String(body.studentId) : null,
      stop_id: body?.stopId ? String(body.stopId) : null,
      event_type: eventType,
      note_safe: body?.note ? String(body.note).slice(0, 160) : null,
      recorded_by: guard.profileId,
    });
    if (evErr?.code === "23505") {
      // Duplicate boarding/drop is harmless & idempotent (D12)!
      return privateJson({ success: true, idempotent: true, requestId: guard.requestId }, 200, guard.requestId, guard.routeCtx);
    }
    if (evErr) {
      const m = mapOpsError(evErr);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    if (eventType === "breakdown") {
      await admin.from("transport_trips").update({ status: "breakdown", exception_note: String(body?.note || "Breakdown reported").slice(0, 200), version: trip.version + 1 }).eq("id", trip.id);
    } else if (eventType === "reassigned" && body?.replacementVehicleId) {
      await admin.from("transport_trips").update({ status: "active", replacement_vehicle_id: String(body.replacementVehicleId), version: trip.version + 1 }).eq("id", trip.id);
    }
    return privateJson({ success: true, requestId: guard.requestId, eventType }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "close_trip") {
    const tripId = String(body?.tripId || "");
    const { data: trip } = await admin.from("transport_trips").select("*").eq("id", tripId).eq("school_id", guard.schoolId).maybeSingle();
    if (!trip) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Trip not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    const { data: evs } = await admin.from("transport_trip_events").select("student_id, event_type").eq("trip_id", trip.id);
    const boarded = new Set((evs ?? []).filter((e: { event_type: string }) => e.event_type === "boarded").map((e: { student_id: string }) => e.student_id));
    const dropped = new Set((evs ?? []).filter((e: { event_type: string }) => e.event_type === "dropped" || e.event_type === "resolved").map((e: { student_id: string }) => e.student_id));
    const unresolved = [...boarded].filter((sid) => !dropped.has(sid));
    if (unresolved.length > 0) {
      return privateJson(errorEnvelope({ code: "UNRESOLVED_RIDERS", message: `${unresolved.length} boarded rider(s) do not have a verified drop or resolution.`, requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    }
    await admin.from("transport_trips").update({ status: "closed", closed_at: new Date().toISOString(), version: trip.version + 1 }).eq("id", trip.id);
    return privateJson({ success: true, requestId: guard.requestId, closed: true }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "location_ping") {
    const locOn = await isDepartmentEnabled(admin, guard.schoolId, "transport_location_enabled");
    if (!locOn) {
      return privateJson(errorEnvelope({ code: "LOCATION_DISABLED", message: "Optional vehicle location is turned off.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const { data, error } = await admin
      .from("transport_location_pings")
      .insert({ school_id: guard.schoolId, trip_id: String(body?.tripId || ""), lat: Number(body?.lat), lng: Number(body?.lng) })
      .select("id, recorded_at").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, ping: data }, 201, guard.requestId, guard.routeCtx);
  }

  return privateJson(errorEnvelope({ code: "INVALID_ACTION", message: "Unsupported transport action.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
}
