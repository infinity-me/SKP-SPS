import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, loadStudentLookup, makeDeptRef, mapOpsError, requireOpsStaffApi } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["activities.manage", "alumni.manage"], { allowSetupWhenFlagOff: true });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const enabled = await isDepartmentEnabled(admin, guard.schoolId, "activities_enabled");
  const [clubsR, memR, eventsR, attR, alumniR, students] = await Promise.all([
    guard.hasPerm("activities.manage") ? admin.from("clubs").select("id, code, name, capacity, requires_guardian_consent, status").eq("school_id", guard.schoolId).order("name") : Promise.resolve({ data: [] }),
    guard.hasPerm("activities.manage") ? admin.from("club_memberships").select("id, club_id, student_id, status, participation_consent, publicity_consent, photo_consent_withdrawn_at").eq("school_id", guard.schoolId).limit(300) : Promise.resolve({ data: [] }),
    guard.hasPerm("activities.manage") ? admin.from("club_events").select("id, club_id, title, event_date, status").eq("school_id", guard.schoolId).order("event_date", { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
    guard.hasPerm("activities.manage") ? admin.from("club_event_attendance").select("id, event_id, student_id, status").eq("school_id", guard.schoolId).limit(500) : Promise.resolve({ data: [] }),
    guard.hasPerm("alumni.manage") ? admin.from("alumni_registrations").select("id, full_name, graduation_year, current_city, occupation, consent_public_listing, status").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
    loadStudentLookup(admin, guard.schoolId),
  ]);

  const stuMap = new Map(students.map((s) => [s.id, s.full_name]));
  const clubMap = new Map((clubsR.data ?? []).map((c: { id: string; name: string }) => [c.id, c.name]));
  const seenAlumni = new Map<string, number>();
  for (const al of alumniR.data ?? []) {
    const key = `${String((al as { full_name: string }).full_name).toLowerCase().trim()}|${(al as { graduation_year?: number }).graduation_year ?? ""}`;
    seenAlumni.set(key, (seenAlumni.get(key) ?? 0) + 1);
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      departmentEnabled: enabled,
      clubs: clubsR.data ?? [],
      memberships: (memR.data ?? []).map((m: { club_id: string; student_id: string }) => ({ ...m, club_name: clubMap.get(m.club_id) || "Club", student_name: stuMap.get(m.student_id) || "Student" })),
      events: (eventsR.data ?? []).map((e: { club_id: string }) => ({ ...e, club_name: clubMap.get(e.club_id) || "Club" })),
      attendance: (attR.data ?? []).map((a: { student_id: string }) => ({ ...a, student_name: stuMap.get(a.student_id) || "Student" })),
      alumni: (alumniR.data ?? []).map((al: { full_name: string; graduation_year?: number }) => {
        const key = `${al.full_name.toLowerCase().trim()}|${al.graduation_year ?? ""}`;
        return { ...al, possible_duplicate: (seenAlumni.get(key) ?? 0) > 1 };
      }),
      students,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["activities.manage", "alumni.manage"], { featureFlagKey: "activities_enabled" });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action || "");

  if (action === "create_club") {
    if (!guard.hasPerm("activities.manage")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Activities permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const name = String(body?.name || "").trim();
    if (!name) return privateJson(errorEnvelope({ code: "INVALID_INPUT", message: "Club name is required.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("clubs").insert({
      school_id: guard.schoolId,
      code: String(body?.code || makeDeptRef("CLB")).trim().toUpperCase(),
      name: name.slice(0, 100),
      capacity: Math.max(1, Math.min(500, Number(body?.capacity || 30))),
      requires_guardian_consent: body?.requiresGuardianConsent !== false,
      status: "active",
    }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, club: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "promote_waitlist") {
    if (!guard.hasPerm("activities.manage")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Activities permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const membershipId = String(body?.membershipId || "");
    const { data: mem } = await admin.from("club_memberships").select("*").eq("id", membershipId).eq("school_id", guard.schoolId).maybeSingle();
    if (!mem || mem.status !== "waitlisted") return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "Only waitlisted memberships can be promoted.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    const { data: club } = await admin.from("clubs").select("capacity").eq("id", mem.club_id).maybeSingle();
    const { count } = await admin.from("club_memberships").select("id", { count: "exact", head: true }).eq("club_id", mem.club_id).eq("status", "active");
    if ((count ?? 0) >= (club?.capacity ?? 0)) {
      return privateJson(errorEnvelope({ code: "CLUB_FULL", message: "No open seat in this club yet.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    }
    const { data, error } = await admin.from("club_memberships").update({ status: "active", updated_at: new Date().toISOString() }).eq("id", mem.id).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, membership: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "create_event") {
    if (!guard.hasPerm("activities.manage")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Activities permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("club_events").insert({
      school_id: guard.schoolId,
      club_id: String(body?.clubId || ""),
      title: String(body?.title || "").trim().slice(0, 120),
      event_date: String(body?.eventDate || new Date().toISOString().slice(0, 10)),
      status: "planned",
    }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, event: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "record_attendance") {
    if (!guard.hasPerm("activities.manage")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Activities permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const st = ["present", "absent", "excused"].includes(String(body?.status)) ? String(body?.status) : "present";
    const { data, error } = await admin.from("club_event_attendance").upsert({
      school_id: guard.schoolId,
      event_id: String(body?.eventId || ""),
      student_id: String(body?.studentId || ""),
      status: st,
      recorded_by: guard.profileId,
      recorded_at: new Date().toISOString(),
    }, { onConflict: "event_id,student_id" }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, attendance: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "enrol_club") {
    const clubId = String(body?.clubId || "");
    const studentId = String(body?.studentId || "");
    const { data: club } = await admin.from("clubs").select("capacity").eq("id", clubId).eq("school_id", guard.schoolId).maybeSingle();
    if (!club) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Club not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    const { count } = await admin.from("club_memberships").select("id", { count: "exact", head: true }).eq("club_id", clubId).eq("status", "active");
    const status = (count ?? 0) < club.capacity ? "active" : "waitlisted";
    const { data, error } = await admin
      .from("club_memberships")
      .upsert(
        {
          school_id: guard.schoolId,
          club_id: clubId,
          student_id: studentId,
          status,
          participation_consent: Boolean(body?.participationConsent),
          publicity_consent: Boolean(body?.publicityConsent),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "club_id,student_id" }
      )
      .select("*").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, membership: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "withdraw_photo_consent") {
    const membershipId = String(body?.membershipId || "");
    const { data, error } = await admin
      .from("club_memberships")
      .update({ publicity_consent: false, photo_consent_withdrawn_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", membershipId)
      .eq("school_id", guard.schoolId)
      .select("id, publicity_consent, photo_consent_withdrawn_at").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, membership: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "review_alumni") {
    if (!guard.hasPerm("alumni.manage")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Alumni review permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const id = String(body?.alumniId || "");
    const status = ["pending", "approved", "rejected", "withdrawn"].includes(String(body?.status)) ? String(body?.status) : "pending";
    const allowListing = status === "approved" && Boolean(body?.consentPublicListing);
    const { data, error } = await admin
      .from("alumni_registrations")
      .update({ status, consent_public_listing: allowListing, reviewed_by: guard.profileId, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("school_id", guard.schoolId)
      .select("id, status, consent_public_listing").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, alumni: data }, 200, guard.requestId, guard.routeCtx);
  }

  return privateJson(errorEnvelope({ code: "INVALID_ACTION", message: "Unsupported activities action.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
}
