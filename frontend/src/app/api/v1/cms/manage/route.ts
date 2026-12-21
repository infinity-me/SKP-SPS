import { NextRequest } from "next/server";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { sanitizeHref } from "@/lib/cms/blocks";
import { asAnyClient } from "@/lib/phase3/server-db";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const ENTITY_TABLE = {
  notices: "notices",
  calendar: "calendar_events",
  campaigns: "cms_campaigns",
  publications: "publications",
  achievements: "achievements",
  faculty: "faculty_profiles",
  media: "cms_media_assets",
} as const;

type EntityKey = keyof typeof ENTITY_TABLE;

function isEntityKey(v: string | null): v is EntityKey {
  return Boolean(v && v in ENTITY_TABLE);
}

export async function GET(request: NextRequest) {
  const entity = request.nextUrl.searchParams.get("entity");
  if (!isEntityKey(entity)) {
    const auth = await requireAdminApi(request, ["cms.edit", "cms.publish"], { requireAal2: false });
    if (!auth.ok) return auth.response;
    return privateJson(errorEnvelope({ code: "INVALID_ENTITY", message: "Unknown content section.", requestId: auth.requestId }), 400, auth.requestId, auth.routeCtx);
  }

  const guard = await requireAdminApi(request, ["cms.edit", "cms.review", "cms.publish"], { requireAal2: false });
  if (!guard.ok) return guard.response;

  const db = asAnyClient(guard.routeCtx.supabase);
  const { data, error } = await db
    .from(ENTITY_TABLE[entity])
    .select("*")
    .eq("school_id", guard.schoolId)
    .order("created_at", { ascending: false })
    .limit(150);

  if (error) {
    return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not load records.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
  }

  return privateJson({ success: true, requestId: guard.requestId, items: data ?? [] }, 200, guard.requestId, guard.routeCtx);
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const entity = typeof body?.entity === "string" ? body.entity : null;
  if (!isEntityKey(entity)) {
    const auth = await requireAdminApi(request, ["cms.edit", "cms.publish"], { requireAal2: false });
    if (!auth.ok) return auth.response;
    return privateJson(errorEnvelope({ code: "INVALID_ENTITY", message: "Unknown content section.", requestId: auth.requestId }), 400, auth.requestId, auth.routeCtx);
  }

  const requestedStatus = typeof body?.status === "string" ? body.status : "draft";
  const perms = requestedStatus === "published" ? ["cms.publish"] : ["cms.edit", "cms.publish"];
  const guard = await requireAdminApi(request, perms, { requireAal2: false });
  if (!guard.ok) return guard.response;

  const db = asAnyClient(guard.routeCtx.supabase);
  const schoolId = guard.schoolId;
  const actorId = guard.identity.profile?.id ?? null;

  let insertPayload: Record<string, unknown> | null = null;
  if (entity === "notices") {
    insertPayload = {
      school_id: schoolId,
      title: String(body?.title || "").trim().slice(0, 180),
      body: String(body?.body || "").trim().slice(0, 4000),
      category: String(body?.category || "general"),
      locale: body?.locale === "hi" ? "hi" : "en",
      action_link: body?.action_link ? sanitizeHref(body.action_link) : null,
      publish_at: body?.publish_at || null,
      expire_at: body?.expire_at || null,
      status: requestedStatus,
      created_by: actorId,
    };
  } else if (entity === "calendar") {
    insertPayload = {
      school_id: schoolId,
      title: String(body?.title || "").trim().slice(0, 180),
      description: body?.description ? String(body.description).trim().slice(0, 1000) : null,
      event_type: String(body?.event_type || "event"),
      starts_on: String(body?.starts_on || ""),
      ends_on: String(body?.ends_on || body?.starts_on || ""),
      is_school_closed: Boolean(body?.is_school_closed),
      locale: body?.locale === "hi" ? "hi" : "en",
      status: requestedStatus,
      created_by: actorId,
    };
  } else if (entity === "campaigns") {
    insertPayload = {
      school_id: schoolId,
      kind: body?.kind === "popup" ? "popup" : "banner",
      audience: ["public", "families", "staff"].includes(String(body?.audience)) ? String(body?.audience) : "public",
      locale: body?.locale === "hi" ? "hi" : "en",
      title: String(body?.title || "").trim().slice(0, 140),
      body: String(body?.body || "").trim().slice(0, 600),
      cta_label: body?.cta_label ? String(body.cta_label).trim().slice(0, 60) : null,
      cta_link: body?.cta_link ? sanitizeHref(body.cta_link) : null,
      dismiss_key: String(body?.dismiss_key || `camp-${Date.now()}`).slice(0, 60),
      frequency_hours: Math.min(720, Math.max(1, Number(body?.frequency_hours || 24))),
      starts_at: body?.starts_at || null,
      ends_at: body?.ends_at || null,
      status: requestedStatus,
      created_by: actorId,
    };
  } else if (entity === "publications") {
    insertPayload = {
      school_id: schoolId,
      pub_type: String(body?.pub_type || "circular"),
      category: String(body?.category || "general").slice(0, 60),
      locale: body?.locale === "hi" ? "hi" : "en",
      title: String(body?.title || "").trim().slice(0, 180),
      summary: body?.summary ? String(body.summary).trim().slice(0, 400) : null,
      body: String(body?.body || "").trim().slice(0, 8000),
      effective_on: body?.effective_on || null,
      expires_on: body?.expires_on || null,
      status: requestedStatus,
      created_by: actorId,
    };
  } else if (entity === "achievements") {
    insertPayload = {
      school_id: schoolId,
      category: String(body?.category || "academic"),
      year_label: String(body?.year_label || "").trim().slice(0, 20),
      class_label: body?.class_label ? String(body.class_label).trim().slice(0, 40) : null,
      title: String(body?.title || "").trim().slice(0, 160),
      honoree_display_name: body?.honoree_display_name ? String(body.honoree_display_name).trim().slice(0, 120) : null,
      score_summary: body?.score_summary ? String(body.score_summary).trim().slice(0, 80) : null,
      caption: body?.caption ? String(body.caption).trim().slice(0, 400) : null,
      consent_verified: Boolean(body?.consent_verified),
      consent_reference: body?.consent_reference ? String(body.consent_reference).trim().slice(0, 120) : null,
      status: requestedStatus === "published" && !body?.consent_verified ? "draft" : requestedStatus,
      created_by: actorId,
    };
  } else if (entity === "faculty") {
    insertPayload = {
      school_id: schoolId,
      display_name: String(body?.display_name || "").trim().slice(0, 120),
      designation: String(body?.designation || "").trim().slice(0, 100),
      department: String(body?.department || "General").trim().slice(0, 80),
      qualification: body?.qualification ? String(body.qualification).trim().slice(0, 120) : null,
      bio: body?.bio ? String(body.bio).trim().slice(0, 600) : null,
      consent_verified: Boolean(body?.consent_verified),
      status: requestedStatus === "published" && !body?.consent_verified ? "draft" : requestedStatus,
      created_by: actorId,
    };
  } else if (entity === "media") {
    insertPayload = {
      school_id: schoolId,
      bucket_id: "public-media",
      object_key: String(body?.object_key || "").trim().slice(0, 240),
      visibility: "public",
      mime_type: String(body?.mime_type || "image/webp"),
      byte_size: Math.max(1, Number(body?.byte_size || 1)),
      alt_en: String(body?.alt_en || "").trim().slice(0, 200),
      alt_hi: body?.alt_hi ? String(body.alt_hi).trim().slice(0, 200) : null,
      caption_en: body?.caption_en ? String(body.caption_en).trim().slice(0, 240) : null,
      category: String(body?.category || "campus").slice(0, 40),
      year_label: body?.year_label ? String(body.year_label).trim().slice(0, 20) : null,
      consent_verified: Boolean(body?.consent_verified),
      consent_reference: body?.consent_reference ? String(body.consent_reference).trim().slice(0, 120) : null,
      status: "active",
      uploaded_by: actorId,
    };
  }

  if (!insertPayload) {
    return privateJson(errorEnvelope({ code: "INVALID_PAYLOAD", message: "Missing content fields.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
  }
  const { data, error } = await db.from(ENTITY_TABLE[entity]).insert(insertPayload).select("*").single();
  if (error) {
    return privateJson(
      errorEnvelope({ code: "CREATE_FAILED", message: "Could not save record. Please check required fields.", requestId: guard.requestId }),
      400,
      guard.requestId,
      guard.routeCtx
    );
  }
  return privateJson({ success: true, requestId: guard.requestId, item: data }, 201, guard.requestId, guard.routeCtx);
}

export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const entity = typeof body?.entity === "string" ? body.entity : null;
  const id = typeof body?.id === "string" ? body.id : null;
  if (!isEntityKey(entity) || !id) {
    const auth = await requireAdminApi(request, ["cms.edit", "cms.publish"], { requireAal2: false });
    if (!auth.ok) return auth.response;
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Record identifier is required.", requestId: auth.requestId }), 422, auth.requestId, auth.routeCtx);
  }

  const guard = await requireAdminApi(request, ["cms.publish"], { requireAal2: false });
  if (!guard.ok) return guard.response;

  const db = asAnyClient(guard.routeCtx.supabase);
  if (entity === "media" && body?.status === "archived") {
    const { data: asset } = await db
      .from("cms_media_assets")
      .select("usage_count")
      .eq("id", id)
      .eq("school_id", guard.schoolId)
      .maybeSingle();
    if (asset && asset.usage_count > 0) {
      return privateJson(
        errorEnvelope({ code: "MEDIA_IN_USE", message: "This image is still used on a published page. Replace it or unpublish the page before archiving.", requestId: guard.requestId }),
        409,
        guard.requestId,
        guard.routeCtx
      );
    }
  }

  const allowedStatus = ["draft", "review", "published", "archived", "active"];
  const nextStatus = typeof body?.status === "string" && allowedStatus.includes(body.status) ? body.status : null;
  if (!nextStatus) {
    return privateJson(errorEnvelope({ code: "INVALID_STATUS", message: "Invalid status value.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }

  const { data, error } = await db
    .from(ENTITY_TABLE[entity])
    .update({ status: nextStatus, ...(entity !== "media" && entity !== "faculty" ? { reviewed_by: guard.identity.profile?.id ?? null } : {}) })
    .eq("id", id)
    .eq("school_id", guard.schoolId)
    .select("*")
    .maybeSingle();

  if (error || !data) {
    return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not update status.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
  }
  return privateJson({ success: true, requestId: guard.requestId, item: data }, 200, guard.requestId, guard.routeCtx);
}
