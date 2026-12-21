import { NextRequest } from "next/server";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { asAnyClient } from "@/lib/phase3/server-db";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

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
    return privateJson({ success: true, requestId: guard.requestId, vacancies: vacR.data ?? [], applications: appR.data ?? [] }, 200, guard.requestId, guard.routeCtx);
  }

  if (queue === "alumni") {
    const guard = await requireAdminApi(request, ["cms.publish", "settings.manage"], { requireAal2: false });
    if (!guard.ok) return guard.response;
    const db = asAnyClient(guard.routeCtx.supabase);
    const { data, error } = await db.from("alumni_registrations").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false });
    if (error) return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not load alumni list.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, items: data ?? [] }, 200, guard.requestId, guard.routeCtx);
  }

  // enquiries + visit slots/bookings
  const guard = await requireAdminApi(request, ["admission.review"], { requireAal2: false });
  if (!guard.ok) return guard.response;
  const db = asAnyClient(guard.routeCtx.supabase);
  const [enqR, slotR, bookR] = await Promise.all([
    db.from("enquiries").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(150),
    db.from("visit_slots").select("*").eq("school_id", guard.schoolId).order("slot_date", { ascending: true }).limit(60),
    db.from("visit_bookings").select("id, slot_id, reference_code, visitor_name, contact_phone, contact_email, purpose, status, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(150),
  ]);
  if (enqR.error || slotR.error || bookR.error) {
    return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not load enquiries queue.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
  }
  return privateJson({ success: true, requestId: guard.requestId, enquiries: enqR.data ?? [], slots: slotR.data ?? [], bookings: bookR.data ?? [] }, 200, guard.requestId, guard.routeCtx);
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const kind = String(body?.kind || "");

  if (kind === "vacancy") {
    const guard = await requireAdminApi(request, ["hr.manage"], { requireAal2: true });
    if (!guard.ok) return guard.response;
    const db = asAnyClient(guard.routeCtx.supabase);
    const { data, error } = await db
      .from("job_vacancies")
      .insert({
        school_id: guard.schoolId,
        title: String(body?.title || "").trim().slice(0, 140),
        department: String(body?.department || "Academics").trim().slice(0, 80),
        employment_type: ["full_time", "part_time", "contract"].includes(String(body?.employment_type)) ? String(body?.employment_type) : "full_time",
        description: String(body?.description || "").trim().slice(0, 3000),
        qualifications: body?.qualifications ? String(body.qualifications).trim().slice(0, 600) : null,
        closes_on: body?.closes_on || null,
        status: ["draft", "open", "closed"].includes(String(body?.status)) ? String(body?.status) : "draft",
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
    const db = asAnyClient(guard.routeCtx.supabase);
    const { data, error } = await db
      .from("visit_slots")
      .insert({
        school_id: guard.schoolId,
        slot_date: String(body?.slot_date || ""),
        starts_at: String(body?.starts_at || "10:00"),
        ends_at: String(body?.ends_at || "10:30"),
        capacity: Math.max(1, Math.min(20, Number(body?.capacity || 1))),
        status: "open",
        created_by: guard.identity.profile?.id ?? null,
      })
      .select("*")
      .single();
    if (error) return privateJson(errorEnvelope({ code: "CREATE_FAILED", message: "Could not create visit slot.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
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
    const db = asAnyClient(guard.routeCtx.supabase);
    const { data, error } = await db
      .from("enquiries")
      .update({ status: String(body?.status || "in_progress"), resolution_note: body?.note ? String(body.note).trim().slice(0, 500) : null })
      .eq("id", id)
      .eq("school_id", guard.schoolId)
      .select("*")
      .single();
    if (error) return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not update enquiry.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, item: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (kind === "job_application" || kind === "vacancy") {
    const guard = await requireAdminApi(request, ["hr.manage"], { requireAal2: true });
    if (!guard.ok) return guard.response;
    const db = asAnyClient(guard.routeCtx.supabase);
    const table = kind === "vacancy" ? "job_vacancies" : "job_applications";
    const { data, error } = await db
      .from(table)
      .update({ status: String(body?.status || "under_review"), ...(kind === "job_application" && body?.note ? { internal_note: String(body.note).slice(0, 600), reviewed_by: guard.identity.profile?.id ?? null } : {}) })
      .eq("id", id)
      .eq("school_id", guard.schoolId)
      .select("*")
      .single();
    if (error) return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not update recruitment record.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, item: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (kind === "alumni") {
    const guard = await requireAdminApi(request, ["cms.publish", "settings.manage"], { requireAal2: false });
    if (!guard.ok) return guard.response;
    const db = asAnyClient(guard.routeCtx.supabase);
    const { data, error } = await db
      .from("alumni_registrations")
      .update({ status: String(body?.status || "approved"), reviewed_by: guard.identity.profile?.id ?? null })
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
