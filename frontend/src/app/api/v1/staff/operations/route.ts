import { NextRequest } from "next/server";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { hasSchoolCapability } from "@/lib/auth/identity";
import { asAnyClient } from "@/lib/phase3/server-db";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const ENQUIRY_STATUSES = new Set(["new", "in_progress", "closed"]);
const VACANCY_STATUSES = new Set(["draft", "open", "closed"]);
const JOB_APP_STATUSES = new Set(["received", "under_review", "interview", "offered", "declined", "withdrawn"]);
const ALUMNI_STATUSES = new Set(["pending", "approved", "rejected", "withdrawn"]);
const SLOT_STATUSES = new Set(["open", "closed"]);

export async function GET(request: NextRequest) {
  const queue = request.nextUrl.searchParams.get("queue") || "enquiries";

  if (queue === "hr") {
    const guard = await requireAdminApi(request, ["hr.read", "hr.manage"], { requireAal2: false });
    if (!guard.ok) return guard.response;
    const db = asAnyClient(guard.routeCtx.supabase);
    const [vacR, appR] = await Promise.all([
      db.from("job_vacancies").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false }),
      db.from("job_applications").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false }),
    ]);
    if (vacR.error || appR.error) {
      return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not load recruitment queue.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }
    return privateJson(
      {
        success: true,
        requestId: guard.requestId,
        vacancies: vacR.data ?? [],
        applications: appR.data ?? [],
        canManageHr: hasSchoolCapability(guard.identity, guard.schoolId, "hr.manage"),
      },
      200,
      guard.requestId,
      guard.routeCtx
    );
  }

  if (queue === "alumni") {
    const guard = await requireAdminApi(request, ["cms.publish", "settings.manage"], { requireAal2: false });
    if (!guard.ok) return guard.response;
    const db = asAnyClient(guard.routeCtx.supabase);
    const { data, error } = await db
      .from("alumni_registrations")
      .select("*")
      .eq("school_id", guard.schoolId)
      .order("created_at", { ascending: false });
    if (error) {
      return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not load alumni list.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, items: data ?? [] }, 200, guard.requestId, guard.routeCtx);
  }

  const guard = await requireAdminApi(request, ["admission.review"], { requireAal2: false });
  if (!guard.ok) return guard.response;
  const db = asAnyClient(guard.routeCtx.supabase);
  const [enqR, slotR, bookR] = await Promise.all([
    db.from("enquiries").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(150),
    db.from("visit_slots").select("*").eq("school_id", guard.schoolId).order("slot_date", { ascending: true }).limit(60),
    db
      .from("visit_bookings")
      .select("id, slot_id, reference_code, visitor_name, contact_phone, contact_email, purpose, status, created_at")
      .eq("school_id", guard.schoolId)
      .order("created_at", { ascending: false })
      .limit(150),
  ]);
  if (enqR.error || slotR.error || bookR.error) {
    return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not load enquiries queue.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
  }
  return privateJson(
    { success: true, requestId: guard.requestId, enquiries: enqR.data ?? [], slots: slotR.data ?? [], bookings: bookR.data ?? [] },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const kind = String(body?.kind || "");

  if (kind === "vacancy") {
    const guard = await requireAdminApi(request, ["hr.manage"], { requireAal2: true });
    if (!guard.ok) return guard.response;
    const title = String(body?.title || "").trim().slice(0, 140);
    const desc = String(body?.description || "").trim().slice(0, 3000);
    if (title.length < 2 || desc.length < 5) {
      return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Title and role summary are required.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    }
    const db = asAnyClient(guard.routeCtx.supabase);
    const { data, error } = await db
      .from("job_vacancies")
      .insert({
        school_id: guard.schoolId,
        title,
        department: String(body?.department || "Academics").trim().slice(0, 80),
        employment_type: ["full_time", "part_time", "contract"].includes(String(body?.employment_type)) ? String(body?.employment_type) : "full_time",
        description: desc,
        qualifications: body?.qualifications ? String(body.qualifications).trim().slice(0, 600) : null,
        closes_on: body?.closes_on || null,
        status: VACANCY_STATUSES.has(String(body?.status)) ? String(body?.status) : "draft",
        created_by: guard.identity.profile?.id ?? null,
      })
      .select("*")
      .single();
    if (error) return privateJson(errorEnvelope({ code: "CREATE_FAILED", message: "Could not create vacancy.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, item: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (kind === "visit_slot") {
    const guard = await requireAdminApi(request, ["admission.review", "settings.manage"], { requireAal2: false });
    if (!guard.ok) return guard.response;
    const cap = Math.max(1, Math.min(50, Math.floor(Number(body?.capacity || 1))));
    const db = asAnyClient(guard.routeCtx.supabase);
    const { data, error } = await db
      .from("visit_slots")
      .insert({
        school_id: guard.schoolId,
        slot_date: String(body?.slot_date || ""),
        starts_at: String(body?.starts_at || "10:00"),
        ends_at: String(body?.ends_at || "10:30"),
        capacity: cap,
        status: "open",
        created_by: guard.identity.profile?.id ?? null,
      })
      .select("*")
      .single();
    if (error) return privateJson(errorEnvelope({ code: "CREATE_FAILED", message: "Could not create visit slot (check date/time uniqueness).", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, item: data }, 201, guard.requestId, guard.routeCtx);
  }

  const auth = await requireAdminApi(request, ["admission.review"], { requireAal2: false });
  if (!auth.ok) return auth.response;
  return privateJson(errorEnvelope({ code: "INVALID_KIND", message: "Unknown operation.", requestId: auth.requestId }), 400, auth.requestId, auth.routeCtx);
}

export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const kind = String(body?.kind || "");
  const id = String(body?.id || "");
  if (!id) {
    const auth = await requireAdminApi(request, ["admission.review"], { requireAal2: false });
    if (!auth.ok) return auth.response;
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Missing record id.", requestId: auth.requestId }), 422, auth.requestId, auth.routeCtx);
  }

  if (kind === "enquiry") {
    const guard = await requireAdminApi(request, ["admission.review"], { requireAal2: false });
    if (!guard.ok) return guard.response;
    const status = String(body?.status || "in_progress");
    if (!ENQUIRY_STATUSES.has(status)) {
      return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Invalid enquiry status.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    }
    const db = asAnyClient(guard.routeCtx.supabase);
    const { data, error } = await db
      .from("enquiries")
      .update({ status, resolution_note: body?.note ? String(body.note).trim().slice(0, 500) : null })
      .eq("id", id)
      .eq("school_id", guard.schoolId)
      .select("*")
      .single();
    if (error) return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not update enquiry.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, item: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (kind === "visit_slot") {
    const guard = await requireAdminApi(request, ["admission.review", "settings.manage"], { requireAal2: false });
    if (!guard.ok) return guard.response;
    const db = asAnyClient(guard.routeCtx.supabase);
    const { data: curr } = await db.from("visit_slots").select("booked_count").eq("id", id).eq("school_id", guard.schoolId).maybeSingle();
    if (!curr) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Visit slot not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    const patch: Record<string, unknown> = {};
    if (body?.status !== undefined) {
      const st = String(body.status);
      if (!SLOT_STATUSES.has(st)) {
        return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Invalid slot status.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
      }
      patch.status = st;
    }
    if (body?.capacity !== undefined) {
      const cap = Math.floor(Number(body.capacity));
      if (!Number.isFinite(cap) || cap < Number(curr.booked_count ?? 0) || cap > 50) {
        return privateJson(
          errorEnvelope({ code: "INVALID_CAPACITY", message: `Capacity must be between ${curr.booked_count} and 50.`, requestId: guard.requestId }),
          409,
          guard.requestId,
          guard.routeCtx
        );
      }
      patch.capacity = cap;
    }
    const { data, error } = await db.from("visit_slots").update(patch).eq("id", id).eq("school_id", guard.schoolId).select("*").single();
    if (error) return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not update visit slot.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, item: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (kind === "job_application" || kind === "vacancy") {
    const guard = await requireAdminApi(request, ["hr.manage"], { requireAal2: true });
    if (!guard.ok) return guard.response;
    const status = String(body?.status || (kind === "vacancy" ? "closed" : "under_review"));
    if (kind === "vacancy" && !VACANCY_STATUSES.has(status)) {
      return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Invalid vacancy status.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    }
    if (kind === "job_application" && !JOB_APP_STATUSES.has(status)) {
      return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Invalid job application status.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    }
    const db = asAnyClient(guard.routeCtx.supabase);
    const table = kind === "vacancy" ? "job_vacancies" : "job_applications";
    const patch: Record<string, unknown> = { status };
    if (kind === "job_application") {
      patch.reviewed_by = guard.identity.profile?.id ?? null;
      if (body?.note !== undefined) patch.internal_note = String(body.note).trim().slice(0, 600) || null;
    }
    const { data, error } = await db.from(table).update(patch).eq("id", id).eq("school_id", guard.schoolId).select("*").single();
    if (error) return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not update recruitment record.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, item: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (kind === "alumni") {
    const guard = await requireAdminApi(request, ["cms.publish", "settings.manage"], { requireAal2: false });
    if (!guard.ok) return guard.response;
    const patch: Record<string, unknown> = { reviewed_by: guard.identity.profile?.id ?? null };
    if (body?.status !== undefined) {
      const st = String(body.status);
      if (!ALUMNI_STATUSES.has(st)) {
        return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Invalid alumni status.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
      }
      patch.status = st;
      if (st === "withdrawn" || st === "rejected") {
        patch.consent_public_listing = false;
      }
    }
    if (body?.consent_public_listing !== undefined) {
      patch.consent_public_listing = Boolean(body.consent_public_listing);
    }
    const db = asAnyClient(guard.routeCtx.supabase);
    const { data, error } = await db
      .from("alumni_registrations")
      .update(patch)
      .eq("id", id)
      .eq("school_id", guard.schoolId)
      .select("*")
      .single();
    if (error) return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not update alumni record.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, item: data }, 200, guard.requestId, guard.routeCtx);
  }

  const auth = await requireAdminApi(request, ["admission.review"], { requireAal2: false });
  if (!auth.ok) return auth.response;
  return privateJson(errorEnvelope({ code: "INVALID_KIND", message: "Unknown operation.", requestId: auth.requestId }), 400, auth.requestId, auth.routeCtx);
}
