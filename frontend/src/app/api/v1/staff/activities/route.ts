import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, mapOpsError, requireOpsStaffApi } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["activities.manage", "alumni.manage"], { allowSetupWhenFlagOff: true });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const enabled = await isDepartmentEnabled(admin, guard.schoolId, "activities_enabled");
  const [clubsR, memR, eventsR, alumniR] = await Promise.all([
    guard.hasPerm("activities.manage") ? admin.from("clubs").select("id, code, name, capacity, requires_guardian_consent, status").eq("school_id", guard.schoolId).order("name") : Promise.resolve({ data: [] }),
    guard.hasPerm("activities.manage") ? admin.from("club_memberships").select("id, club_id, student_id, status, participation_consent, publicity_consent, photo_consent_withdrawn_at").eq("school_id", guard.schoolId).limit(300) : Promise.resolve({ data: [] }),
    guard.hasPerm("activities.manage") ? admin.from("club_events").select("id, club_id, title, event_date, status").eq("school_id", guard.schoolId).order("event_date", { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
    guard.hasPerm("alumni.manage") ? admin.from("alumni_registrations").select("id, full_name, graduation_year, current_city, occupation, consent_public_listing, status").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
  ]);

  return privateJson(
    { success: true, requestId: guard.requestId, departmentEnabled: enabled, clubs: clubsR.data ?? [], memberships: memR.data ?? [], events: eventsR.data ?? [], alumni: alumniR.data ?? [] },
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
    const status = String(body?.status || "under_review");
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
