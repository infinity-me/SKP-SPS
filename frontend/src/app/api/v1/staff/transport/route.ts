import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getSchoolTodayIso } from "@/lib/school";
import { getOpsAdminClient, isDepartmentEnabled, loadStaffLookup, loadStudentLookup, mapOpsError, requireOpsStaffApi } from "@/server/operations/db";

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
  const [vehiclesR, stopsR, routesR, assignsR, tripsR, students, staff] = await Promise.all([
    isDriverOnly ? Promise.resolve({ data: [] }) : admin.from("transport_vehicles").select("id, vehicle_no, label, capacity, insurance_expires_on, fitness_expires_on, permit_expires_on, status").eq("school_id", guard.schoolId).order("vehicle_no"),
    admin.from("transport_stops").select("id, code, name, landmark, status").eq("school_id", guard.schoolId).order("name"),
    isDriverOnly
      ? admin.from("transport_routes").select("id, route_code, name, direction, effective_capacity, effective_from, status").eq("school_id", guard.schoolId).eq("driver_profile_id", guard.profileId)
      : admin.from("transport_routes").select("id, route_code, version_no, name, direction, vehicle_id, driver_profile_id, effective_capacity, monthly_fee_paise, effective_from, status").eq("school_id", guard.schoolId).order("route_code"),
    isDriverOnly
      ? Promise.resolve({ data: [] })
      : admin.from("transport_assignments").select("id, student_id, route_id, stop_id, direction, effective_from, status").eq("school_id", guard.schoolId).eq("status", "active").limit(500),
    isDriverOnly
      ? admin.from("transport_trips").select("id, route_id, vehicle_id, trip_date, direction, status, roster_snapshot, roster_expires_at, exception_note").eq("school_id", guard.schoolId).eq("driver_profile_id", guard.profileId).order("trip_date", { ascending: false }).limit(20)
      : admin.from("transport_trips").select("id, route_id, vehicle_id, replacement_vehicle_id, trip_date, direction, status, roster_snapshot, roster_expires_at, exception_note").eq("school_id", guard.schoolId).order("trip_date", { ascending: false }).limit(50),
    isDriverOnly ? Promise.resolve([]) : loadStudentLookup(admin, guard.schoolId),
    isDriverOnly ? Promise.resolve([]) : loadStaffLookup(admin, guard.schoolId),
  ]);

  const stuMap = new Map(students.map((s) => [s.id, s.full_name]));
  const rtMap = new Map((routesR.data ?? []).map((r: { id: string; name: string }) => [r.id, r.name]));
  const stopMap = new Map((stopsR.data ?? []).map((s: { id: string; name: string }) => [s.id, s.name]));
  const vehMap = new Map((vehiclesR.data ?? []).map((v: { id: string; vehicle_no: string }) => [v.id, v.vehicle_no]));

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      departmentEnabled: enabled,
      locationEnabled,
      vehicles: vehiclesR.data ?? [],
      stops: stopsR.data ?? [],
      routes: (routesR.data ?? []).map((r) => {
        const vid = "vehicle_id" in r && typeof r.vehicle_id === "string" ? r.vehicle_id : null;
        return { ...r, vehicle_no: vid ? vehMap.get(vid) || "" : "" };
      }),
      assignments: (assignsR.data ?? []).map((a: { student_id: string; route_id: string; stop_id: string }) => ({
        ...a,
        student_name: stuMap.get(a.student_id) || "Student",
        route_name: rtMap.get(a.route_id) || "Route",
        stop_name: stopMap.get(a.stop_id) || "Stop",
      })),
      trips: (tripsR.data ?? []).map((tr: { route_id: string; vehicle_id: string | null }) => ({
        ...tr,
        route_name: rtMap.get(tr.route_id) || "Route",
        vehicle_no: tr.vehicle_id ? vehMap.get(tr.vehicle_id) || "" : "",
      })),
      students,
      drivers: staff,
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

  if (action === "create_vehicle") {
    if (!guard.hasPerm("transport.manage") && !guard.hasPerm("transport.assign")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Transport setup permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("transport_vehicles").insert({
      school_id: guard.schoolId,
      vehicle_no: String(body?.vehicleNo || "").trim().toUpperCase(),
      label: String(body?.label || "").trim(),
      capacity: Math.max(1, Math.min(100, Number(body?.capacity || 30))),
      insurance_expires_on: body?.insuranceExpiresOn ? String(body.insuranceExpiresOn) : null,
      fitness_expires_on: body?.fitnessExpiresOn ? String(body.fitnessExpiresOn) : null,
      permit_expires_on: body?.permitExpiresOn ? String(body.permitExpiresOn) : null,
      status: "active",
    }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, vehicle: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "create_stop") {
    if (!guard.hasPerm("transport.manage") && !guard.hasPerm("transport.assign")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Transport setup permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("transport_stops").insert({
      school_id: guard.schoolId,
      code: String(body?.code || "").trim().toUpperCase(),
      name: String(body?.name || "").trim(),
      landmark: body?.landmark ? String(body.landmark).trim().slice(0, 120) : null,
      status: "active",
    }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, stop: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "create_route") {
    if (!guard.hasPerm("transport.manage") && !guard.hasPerm("transport.assign")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Transport setup permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const effectiveFromRaw = typeof body?.effectiveFrom === "string" ? body.effectiveFrom.trim() : "";
    const effectiveFrom = /^\d{4}-\d{2}-\d{2}$/.test(effectiveFromRaw) ? effectiveFromRaw : getSchoolTodayIso();
    const { data, error } = await admin.from("transport_routes").insert({
      school_id: guard.schoolId,
      route_code: String(body?.routeCode || "").trim().toUpperCase(),
      name: String(body?.name || "").trim(),
      direction: body?.direction === "return" ? "return" : "morning",
      vehicle_id: body?.vehicleId ? String(body.vehicleId) : null,
      driver_profile_id: body?.driverProfileId ? String(body.driverProfileId) : null,
      effective_capacity: Math.max(1, Number(body?.effectiveCapacity || 30)),
      monthly_fee_paise: Math.max(0, Math.round(Number(body?.monthlyFeePaise || 0))),
      effective_from: effectiveFrom,
      status: "active",
    }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, route: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "create_trip") {
    if (!guard.hasPerm("transport.manage") && !guard.hasPerm("transport.assign")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Trip creation permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const routeId = String(body?.routeId || "");
    const { data: rt } = await admin.from("transport_routes").select("*").eq("id", routeId).eq("school_id", guard.schoolId).maybeSingle();
    if (!rt) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Route not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    const { data: riders } = await admin.from("transport_assignments").select("student_id, stop_id, students(full_name), transport_stops(name)").eq("school_id", guard.schoolId).eq("route_id", routeId).eq("status", "active");
    const snapshot = (riders ?? []).map((r: { student_id: string; stop_id: string; students?: { full_name?: string } | Array<{ full_name?: string }>; transport_stops?: { name?: string } | Array<{ name?: string }> }) => ({
      studentId: r.student_id,
      stopId: r.stop_id,
      name: (Array.isArray(r.students) ? r.students[0] : r.students)?.full_name || "Student",
      stop: (Array.isArray(r.transport_stops) ? r.transport_stops[0] : r.transport_stops)?.name || "Stop",
    }));
    const { data, error } = await admin.from("transport_trips").insert({
      school_id: guard.schoolId,
      route_id: routeId,
      vehicle_id: body?.vehicleId ? String(body.vehicleId) : rt.vehicle_id,
      driver_profile_id: body?.driverProfileId ? String(body.driverProfileId) : rt.driver_profile_id,
      trip_date: String(body?.tripDate || new Date().toISOString().slice(0, 10)),
      direction: rt.direction,
      status: "active",
      roster_snapshot: snapshot,
      roster_expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
    }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, trip: data }, 201, guard.requestId, guard.routeCtx);
  }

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
