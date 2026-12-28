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

function buildEntityFields(entity: EntityKey, body: Record<string, unknown>, isCreate: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const has = (k: string) => isCreate || Object.prototype.hasOwnProperty.call(body, k);

  if (entity === "notices") {
    if (has("title")) out.title = String(body.title || "").trim().slice(0, 180);
    if (has("body")) out.body = String(body.body || "").trim().slice(0, 4000);
    if (has("category")) out.category = String(body.category || "general");
    if (has("locale")) out.locale = body.locale === "hi" ? "hi" : "en";
    if (has("action_link")) out.action_link = body.action_link ? sanitizeHref(body.action_link) : null;
    if (has("publish_at")) out.publish_at = body.publish_at || null;
    if (has("expire_at")) out.expire_at = body.expire_at || null;
  } else if (entity === "calendar") {
    if (has("title")) out.title = String(body.title || "").trim().slice(0, 180);
    if (has("description")) out.description = body.description ? String(body.description).trim().slice(0, 1000) : null;
    if (has("event_type")) out.event_type = String(body.event_type || "event");
    if (has("starts_on")) out.starts_on = String(body.starts_on || "");
    if (has("ends_on")) out.ends_on = String(body.ends_on || body.starts_on || "");
    if (has("is_school_closed")) out.is_school_closed = Boolean(body.is_school_closed);
    if (has("locale")) out.locale = body.locale === "hi" ? "hi" : "en";
  } else if (entity === "campaigns") {
    if (has("kind")) out.kind = body.kind === "popup" ? "popup" : "banner";
    if (has("audience")) out.audience = ["public", "families", "staff"].includes(String(body.audience)) ? String(body.audience) : "public";
    if (has("locale")) out.locale = body.locale === "hi" ? "hi" : "en";
    if (has("title")) out.title = String(body.title || "").trim().slice(0, 140);
    if (has("body")) out.body = String(body.body || "").trim().slice(0, 600);
    if (has("cta_label")) out.cta_label = body.cta_label ? String(body.cta_label).trim().slice(0, 60) : null;
    if (has("cta_link")) out.cta_link = body.cta_link ? sanitizeHref(body.cta_link) : null;
    if (has("dismiss_key")) out.dismiss_key = String(body.dismiss_key || `camp-${Date.now()}`).slice(0, 60);
    if (has("frequency_hours")) out.frequency_hours = Math.min(720, Math.max(1, Number(body.frequency_hours || 24)));
    if (has("starts_at")) out.starts_at = body.starts_at || null;
    if (has("ends_at")) out.ends_at = body.ends_at || null;
  } else if (entity === "publications") {
    if (has("pub_type")) out.pub_type = String(body.pub_type || "circular");
    if (has("category")) out.category = String(body.category || "general").slice(0, 60);
    if (has("locale")) out.locale = body.locale === "hi" ? "hi" : "en";
    if (has("title")) out.title = String(body.title || "").trim().slice(0, 180);
    if (has("summary")) out.summary = body.summary ? String(body.summary).trim().slice(0, 400) : null;
    if (has("body")) out.body = String(body.body || "").trim().slice(0, 8000);
    if (has("effective_on")) out.effective_on = body.effective_on || null;
    if (has("expires_on")) out.expires_on = body.expires_on || null;
  } else if (entity === "achievements") {
    if (has("category")) out.category = String(body.category || "academic");
    if (has("year_label")) out.year_label = String(body.year_label || "").trim().slice(0, 20);
    if (has("class_label")) out.class_label = body.class_label ? String(body.class_label).trim().slice(0, 40) : null;
    if (has("title")) out.title = String(body.title || "").trim().slice(0, 160);
    if (has("honoree_display_name")) out.honoree_display_name = body.honoree_display_name ? String(body.honoree_display_name).trim().slice(0, 120) : null;
    if (has("score_summary")) out.score_summary = body.score_summary ? String(body.score_summary).trim().slice(0, 80) : null;
    if (has("caption")) out.caption = body.caption ? String(body.caption).trim().slice(0, 400) : null;
    if (has("consent_verified")) out.consent_verified = Boolean(body.consent_verified);
    if (has("consent_reference")) out.consent_reference = body.consent_reference ? String(body.consent_reference).trim().slice(0, 120) : null;
  } else if (entity === "faculty") {
    if (has("display_name")) out.display_name = String(body.display_name || "").trim().slice(0, 120);
    if (has("designation")) out.designation = String(body.designation || "").trim().slice(0, 100);
    if (has("department")) out.department = String(body.department || "General").trim().slice(0, 80);
    if (has("qualification")) out.qualification = body.qualification ? String(body.qualification).trim().slice(0, 120) : null;
    if (has("bio")) out.bio = body.bio ? String(body.bio).trim().slice(0, 600) : null;
    if (has("consent_verified")) out.consent_verified = Boolean(body.consent_verified);
  } else if (entity === "media") {
    if (isCreate) {
      out.bucket_id = "public-media";
      out.visibility = "public";
      out.mime_type = String(body.mime_type || "image/webp");
      out.byte_size = Math.max(1, Number(body.byte_size || 1));
    }
    if (has("object_key")) out.object_key = String(body.object_key || "").trim().slice(0, 240);
    if (has("alt_en")) out.alt_en = String(body.alt_en || "").trim().slice(0, 200);
    if (has("alt_hi")) out.alt_hi = body.alt_hi ? String(body.alt_hi).trim().slice(0, 200) : null;
    if (has("caption_en")) out.caption_en = body.caption_en ? String(body.caption_en).trim().slice(0, 240) : null;
    if (has("category")) out.category = String(body.category || "campus").slice(0, 40);
    if (has("year_label")) out.year_label = body.year_label ? String(body.year_label).trim().slice(0, 20) : null;
    if (has("consent_verified")) out.consent_verified = Boolean(body.consent_verified);
    if (has("consent_reference")) out.consent_reference = body.consent_reference ? String(body.consent_reference).trim().slice(0, 120) : null;
  }

  return out;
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
  let query = db.from(ENTITY_TABLE[entity]).select("*").eq("school_id", guard.schoolId);
  if (entity === "media" && request.nextUrl.searchParams.get("approved") === "1") {
    query = query.eq("visibility", "public").eq("status", "active").eq("consent_verified", true);
  }
  const { data, error } = await query.order("created_at", { ascending: false }).limit(150);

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

  // Enforce consent before publishing consented entity types!
  if (
    ["achievements", "faculty", "media"].includes(entity) &&
    (requestedStatus === "published" || requestedStatus === "active") &&
    !body?.consent_verified
  ) {
    return privateJson(
      errorEnvelope({
        code: "CONSENT_REQUIRED",
        message: "Confirm permission / consent before publishing this item publicly.",
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const fields = buildEntityFields(entity, body ?? {}, true);
  const insertPayload: Record<string, unknown> = {
    school_id: guard.schoolId,
    ...fields,
    status: entity === "media" ? (body?.consent_verified ? "active" : "draft") : requestedStatus,
    ...(entity === "media" ? { uploaded_by: guard.identity.profile?.id ?? null } : { created_by: guard.identity.profile?.id ?? null }),
  };

  const db = asAnyClient(guard.routeCtx.supabase);
  const { data, error } = await db.from(ENTITY_TABLE[entity]).insert(insertPayload).select("*").single();
  if (error) {
    return privateJson(
      errorEnvelope({ code: "CREATE_FAILED", message: "Could not save record. Please check required fields and dates.", requestId: guard.requestId }),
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

  const allowedStatus = ["draft", "review", "published", "archived", "active", "withdrawn"];
  const nextStatus = typeof body?.status === "string" && allowedStatus.includes(body.status) ? body.status : null;
  const isStatusChangeToLive = nextStatus === "published" || nextStatus === "active" || nextStatus === "archived" || nextStatus === "withdrawn";
  const guard = await requireAdminApi(request, isStatusChangeToLive ? ["cms.publish"] : ["cms.edit", "cms.publish"], { requireAal2: false });
  if (!guard.ok) return guard.response;

  const db = asAnyClient(guard.routeCtx.supabase);
  const { data: current } = await db
    .from(ENTITY_TABLE[entity])
    .select("*")
    .eq("id", id)
    .eq("school_id", guard.schoolId)
    .maybeSingle();

  if (!current) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Record not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
  }

  if (body?.expected_version !== undefined && current.version !== Number(body.expected_version)) {
    return privateJson(
      errorEnvelope({ code: "VERSION_CONFLICT", message: "Someone else updated this item. Please refresh and try again.", requestId: guard.requestId }),
      409,
      guard.requestId,
      guard.routeCtx
    );
  }

  if (entity === "media" && (nextStatus === "archived" || nextStatus === "withdrawn") && (current.usage_count ?? 0) > 0) {
    return privateJson(
      errorEnvelope({ code: "MEDIA_IN_USE", message: "This image is still used on a published page. Replace it or unpublish the page before removing it.", requestId: guard.requestId }),
      409,
      guard.requestId,
      guard.routeCtx
    );
  }

  const fields = buildEntityFields(entity, body ?? {}, false);
  const effectiveStatus = nextStatus ?? current.status;
  const effectiveConsent = fields.consent_verified !== undefined ? Boolean(fields.consent_verified) : Boolean(current.consent_verified);

  if (
    ["achievements", "faculty", "media"].includes(entity) &&
    (effectiveStatus === "published" || effectiveStatus === "active") &&
    !effectiveConsent
  ) {
    return privateJson(
      errorEnvelope({ code: "CONSENT_REQUIRED", message: "Cannot publish or keep live without confirmed consent.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const patchPayload: Record<string, unknown> = {
    ...fields,
    ...(nextStatus ? { status: nextStatus } : {}),
    ...(entity !== "media" && entity !== "faculty" && isStatusChangeToLive
      ? { reviewed_by: guard.identity.profile?.id ?? null }
      : {}),
  };

  let upd = db.from(ENTITY_TABLE[entity]).update(patchPayload).eq("id", id).eq("school_id", guard.schoolId);
  if (body?.expected_version !== undefined) upd = upd.eq("version", Number(body.expected_version));
  const { data, error } = await upd.select("*").maybeSingle();

  if (error || !data) {
    return privateJson(
      errorEnvelope({ code: "UPDATE_FAILED", message: "Could not save changes. Please verify fields and dates.", requestId: guard.requestId }),
      400,
      guard.requestId,
      guard.routeCtx
    );
  }
  return privateJson({ success: true, requestId: guard.requestId, item: data }, 200, guard.requestId, guard.routeCtx);
}
