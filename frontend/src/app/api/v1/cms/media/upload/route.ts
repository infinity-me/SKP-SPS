import { NextRequest } from "next/server";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import {
  asAnyClient,
  createPhase3AdminClient,
  detectAllowedFileMime,
  sha256Hex,
} from "@/lib/phase3/server-db";
import { inspectImageDimensions } from "@/lib/cms/media-inspect";
import contracts from "../../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

async function findMediaUsageReferences(
  db: ReturnType<typeof asAnyClient>,
  schoolId: string,
  assetId: string,
  objectKey: string
): Promise<string[]> {
  const refs: string[] = [];
  const [achR, facR, prodR, pageR] = await Promise.all([
    db.from("achievements").select("id, title").eq("school_id", schoolId).eq("media_asset_id", assetId).neq("status", "archived").limit(3),
    db.from("faculty_profiles").select("id, display_name").eq("school_id", schoolId).eq("media_asset_id", assetId).neq("status", "archived").limit(3),
    db.from("store_products").select("id, name").eq("school_id", schoolId).eq("media_asset_id", assetId).neq("status", "archived").limit(3),
    db.from("pages").select("id, slug, published_revision_id").eq("school_id", schoolId).not("published_revision_id", "is", null).limit(100),
  ]);
  for (const a of achR.data ?? []) refs.push(`Achievement: ${a.title}`);
  for (const f of facR.data ?? []) refs.push(`Faculty profile: ${f.display_name}`);
  for (const p of prodR.data ?? []) refs.push(`Store item: ${p.name}`);

  const revIds = (pageR.data ?? []).map((p: { published_revision_id: string }) => p.published_revision_id).filter(Boolean);
  if (revIds.length > 0 && objectKey) {
    const { data: revs } = await db.from("page_revisions").select("id, page_id, blocks").in("id", revIds);
    const pageByRev = new Map<string, string>((pageR.data ?? []).map((p: { published_revision_id: string; slug: string }) => [p.published_revision_id, p.slug]));
    for (const r of revs ?? []) {
      const serialized = JSON.stringify(r.blocks ?? []);
      if (serialized.includes(objectKey)) {
        refs.push(`Published page: /${pageByRev.get(r.id) ?? "page"}`);
      }
    }
  }
  return refs;
}

/**
 * Real file upload into PRIVATE `staff-records` bucket (never directly public until approved!).
 * Validates actual file magic bytes, pixel dimensions, and byte size.
 * Cleans up the uploaded object if metadata creation fails.
 */
export async function POST(request: NextRequest) {
  const guard = await requireAdminApi(request, ["cms.edit", "cms.publish"], { requireAal2: false });
  if (!guard.ok) return guard.response;

  const form = await request.formData().catch(() => null);
  if (!form) {
    return privateJson(
      errorEnvelope({ code: "INVALID_UPLOAD", message: "Choose an image file to upload.", requestId: guard.requestId }),
      400,
      guard.requestId,
      guard.routeCtx
    );
  }

  const file = form.get("file");
  const altEn = String(form.get("alt_en") || "").trim().slice(0, 200);
  const altHi = String(form.get("alt_hi") || "").trim().slice(0, 200);
  const captionEn = String(form.get("caption_en") || "").trim().slice(0, 240);
  const category = String(form.get("category") || "campus").trim().slice(0, 40) || "campus";
  const yearLabel = String(form.get("year_label") || "").trim().slice(0, 20);
  const consentRef = String(form.get("consent_reference") || "").trim().slice(0, 120);
  const consentVerified = form.get("consent_verified") === "true";

  if (!(file instanceof File) || file.size <= 0) {
    return privateJson(
      errorEnvelope({ code: "FILE_REQUIRED", message: "Select a JPEG, PNG, or WebP image.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }
  if (file.size > MAX_BYTES) {
    return privateJson(
      errorEnvelope({ code: "FILE_TOO_LARGE", message: "Image must be 5 MB or smaller.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }
  if (!altEn) {
    return privateJson(
      errorEnvelope({ code: "ALT_REQUIRED", message: "Add a short English description (alt text) for accessibility.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = detectAllowedFileMime(bytes);
  if (!mime || !(mime in ALLOWED_EXT)) {
    return privateJson(
      errorEnvelope({ code: "UNSUPPORTED_TYPE", message: "Only real JPEG, PNG, or WebP images are accepted.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const dims = inspectImageDimensions(bytes, mime);
  if (!dims.width || !dims.height || dims.width > 8000 || dims.height > 8000) {
    return privateJson(
      errorEnvelope({ code: "INVALID_DIMENSIONS", message: "Could not read valid image dimensions (max 8000×8000 px).", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) {
    return privateJson(
      errorEnvelope({ code: "STORAGE_UNAVAILABLE", message: "Server storage configuration is not available right now.", requestId: guard.requestId }),
      503,
      guard.requestId,
      guard.routeCtx
    );
  }

  const ext = ALLOWED_EXT[mime];
  const privateKey = `cms-drafts/${guard.schoolId}/${crypto.randomUUID()}.${ext}`;
  const digest = await sha256Hex(bytes);

  const { error: upErr } = await admin.storage
    .from("staff-records")
    .upload(privateKey, bytes, { contentType: mime, upsert: false });

  if (upErr) {
    return privateJson(
      errorEnvelope({ code: "UPLOAD_FAILED", message: "Could not store the image file right now.", requestId: guard.requestId }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  const db = asAnyClient(admin);
  const { data: created, error: dbErr } = await db
    .from("cms_media_assets")
    .insert({
      school_id: guard.schoolId,
      bucket_id: "staff-records",
      object_key: privateKey,
      original_bucket_id: "staff-records",
      original_object_key: privateKey,
      visibility: "private",
      mime_type: mime,
      byte_size: file.size,
      width: dims.width,
      height: dims.height,
      sha256: digest,
      category,
      year_label: yearLabel || null,
      alt_en: altEn,
      alt_hi: altHi || null,
      caption_en: captionEn || null,
      consent_verified: consentVerified,
      consent_reference: consentRef || null,
      status: "draft",
      uploaded_by: guard.identity.profile?.id ?? null,
    })
    .select("*")
    .single();

  if (dbErr || !created) {
    // Clean up orphaned Storage object immediately on DB metadata failure!
    await admin.storage.from("staff-records").remove([privateKey]).catch(() => {});
    return privateJson(
      errorEnvelope({ code: "METADATA_FAILED", message: "Image upload was rolled back because its details could not be saved.", requestId: guard.requestId }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    { success: true, requestId: guard.requestId, item: created },
    201,
    guard.requestId,
    guard.routeCtx
  );
}

/**
 * Approve/publish, update metadata, withdraw, or archive a media asset.
 * Requires `cms.publish` to make an image public, and enforces consent + alt text!
 */
export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const id = typeof body?.id === "string" ? body.id : "";
  const action = typeof body?.action === "string" ? body.action : "update";
  const needPublish = ["approve", "withdraw", "archive"].includes(action);
  const guard = await requireAdminApi(
    request,
    needPublish ? ["cms.publish"] : ["cms.edit", "cms.publish"],
    { requireAal2: false }
  );
  if (!guard.ok) return guard.response;
  if (!id) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Choose an image first.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const admin = createPhase3AdminClient();
  const db = asAnyClient(admin ?? guard.routeCtx.supabase);
  const { data: asset } = await db
    .from("cms_media_assets")
    .select("*")
    .eq("id", id)
    .eq("school_id", guard.schoolId)
    .maybeSingle();

  if (!asset) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Image not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
  }

  if (body?.expected_version !== undefined && asset.version !== Number(body.expected_version)) {
    return privateJson(
      errorEnvelope({ code: "VERSION_CONFLICT", message: "Someone else updated this image. Please refresh before saving.", requestId: guard.requestId }),
      409,
      guard.requestId,
      guard.routeCtx
    );
  }

  const nextAltEn = body?.alt_en !== undefined ? String(body.alt_en).trim().slice(0, 200) : String(asset.alt_en || "");
  const nextConsent = body?.consent_verified !== undefined ? Boolean(body.consent_verified) : Boolean(asset.consent_verified);
  const nextConsentRef = body?.consent_reference !== undefined ? String(body.consent_reference).trim().slice(0, 120) : (asset.consent_reference ?? null);

  if (action === "approve") {
    if (!nextConsent || !nextAltEn) {
      return privateJson(
        errorEnvelope({ code: "CONSENT_REQUIRED", message: "Confirm public display consent and English description before publishing.", requestId: guard.requestId }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }
    if (!admin) {
      return privateJson(
        errorEnvelope({ code: "STORAGE_UNAVAILABLE", message: "Server storage configuration is unavailable.", requestId: guard.requestId }),
        503,
        guard.requestId,
        guard.routeCtx
      );
    }

    let publicBucket = asset.bucket_id as string;
    let publicKey = asset.object_key as string;
    if (asset.bucket_id === "staff-records") {
      const dl = await admin.storage.from("staff-records").download(asset.object_key);
      if (dl.error || !dl.data) {
        return privateJson(errorEnvelope({ code: "SOURCE_MISSING", message: "Private draft image could not be read.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
      }
      const buf = new Uint8Array(await dl.data.arrayBuffer());
      const ext = ALLOWED_EXT[asset.mime_type] || "webp";
      publicKey = `${guard.schoolId}/${crypto.randomUUID()}.${ext}`;
      const up = await admin.storage.from("public-media").upload(publicKey, buf, { contentType: asset.mime_type, upsert: false });
      if (up.error) {
        return privateJson(errorEnvelope({ code: "PUBLISH_COPY_FAILED", message: "Could not publish image copy.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
      }
      publicBucket = "public-media";
    }

    const { data: updated, error: uErr } = await db
      .from("cms_media_assets")
      .update({
        bucket_id: publicBucket,
        object_key: publicKey,
        visibility: "public",
        status: "active",
        alt_en: nextAltEn,
        alt_hi: body?.alt_hi !== undefined ? String(body.alt_hi).trim().slice(0, 200) || null : asset.alt_hi,
        caption_en: body?.caption_en !== undefined ? String(body.caption_en).trim().slice(0, 240) || null : asset.caption_en,
        consent_verified: true,
        consent_reference: nextConsentRef || null,
        approved_by: guard.identity.profile?.id ?? null,
        approved_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("school_id", guard.schoolId)
      .select("*")
      .single();

    if (uErr) {
      if (asset.bucket_id === "staff-records" && publicBucket === "public-media") {
        await admin.storage.from("public-media").remove([publicKey]).catch(() => {});
      }
      return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not publish image.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, item: updated }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "withdraw" || action === "archive") {
    const refs = await findMediaUsageReferences(db, guard.schoolId, asset.id, asset.object_key);
    if (refs.length > 0 || (asset.usage_count ?? 0) > 0) {
      return privateJson(
        errorEnvelope({
          code: "MEDIA_IN_USE",
          message: `This image is still used by: ${refs.join(", ") || "a published item"}. Replace or unpublish it first.`,
          requestId: guard.requestId,
        }),
        409,
        guard.requestId,
        guard.routeCtx
      );
    }
    if (asset.bucket_id === "public-media" && admin && !asset.object_key.startsWith("/")) {
      await admin.storage.from("public-media").remove([asset.object_key]).catch(() => {});
    }
    const { data: updated, error: uErr } = await db
      .from("cms_media_assets")
      .update({
        status: action === "withdraw" ? "withdrawn" : "archived",
        visibility: "private",
      })
      .eq("id", id)
      .eq("school_id", guard.schoolId)
      .select("*")
      .single();
    if (uErr) {
      return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not update image status.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, item: updated }, 200, guard.requestId, guard.routeCtx);
  }

  // Metadata edit (never lets an edit silently turn consent_verified=false on an already-public image!)
  if (asset.status === "active" && asset.visibility === "public" && !nextConsent) {
    return privateJson(
      errorEnvelope({
        code: "CONSENT_REQUIRED",
        message: "Published images require verified consent. Withdraw the image first if consent was revoked.",
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }
  const { data: updated, error: uErr } = await db
    .from("cms_media_assets")
    .update({
      alt_en: nextAltEn,
      alt_hi: body?.alt_hi !== undefined ? String(body.alt_hi).trim().slice(0, 200) || null : asset.alt_hi,
      caption_en: body?.caption_en !== undefined ? String(body.caption_en).trim().slice(0, 240) || null : asset.caption_en,
      category: body?.category !== undefined ? String(body.category).trim().slice(0, 40) || "campus" : asset.category,
      year_label: body?.year_label !== undefined ? String(body.year_label).trim().slice(0, 20) || null : asset.year_label,
      consent_verified: nextConsent,
      consent_reference: nextConsentRef || null,
    })
    .eq("id", id)
    .eq("school_id", guard.schoolId)
    .select("*")
    .single();
  if (uErr) {
    return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not save image details.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
  }
  return privateJson({ success: true, requestId: guard.requestId, item: updated }, 200, guard.requestId, guard.routeCtx);
}
