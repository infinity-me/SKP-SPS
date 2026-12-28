import { NextRequest } from "next/server";
import { z } from "zod";
import { flattenFieldErrors, privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { CmsBlocksArraySchema, validateSlug } from "@/lib/cms/blocks";
import { findStarterPlaceholders } from "@/lib/cms/media-inspect";
import { asAnyClient, createPhase3AdminClient } from "@/lib/phase3/server-db";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const CreatePageSchema = z.object({
  slug: z.string().trim().min(1).max(80),
  locale: z.enum(["en", "hi"]).default("en"),
  title: z.string().trim().min(2).max(160),
  summary: z.string().trim().max(300).optional(),
  seoTitle: z.string().trim().max(120).optional(),
  seoDescription: z.string().trim().max(240).optional(),
  blocks: CmsBlocksArraySchema.default([]),
});

const PatchRevisionSchema = z.object({
  action: z.enum(["save_draft", "submit_review", "request_changes", "publish", "unpublish", "archive", "rollback"]),
  pageId: z.string().uuid(),
  revisionId: z.string().uuid().optional(),
  expectedVersion: z.number().int().positive().optional(),
  expectedPageVersion: z.number().int().positive().optional(),
  title: z.string().trim().min(2).max(160).optional(),
  summary: z.string().trim().max(300).nullable().optional(),
  seoTitle: z.string().trim().max(120).nullable().optional(),
  seoDescription: z.string().trim().max(240).nullable().optional(),
  blocks: CmsBlocksArraySchema.optional(),
  publishAt: z.string().datetime().nullable().optional(),
  expireAt: z.string().datetime().nullable().optional(),
  reviewNote: z.string().trim().max(400).optional(),
});

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["cms.edit", "cms.review", "cms.publish"], { requireAal2: false });
  if (!guard.ok) return guard.response;

  const db = asAnyClient(guard.routeCtx.supabase);
  const [pagesR, revsR] = await Promise.all([
    db
      .from("pages")
      .select("id, slug, locale, seo_title, seo_description, summary, published_revision_id, updated_at, version")
      .eq("school_id", guard.schoolId)
      .order("slug", { ascending: true }),
    db
      .from("page_revisions")
      .select("id, page_id, revision_no, title, blocks, status, publish_at, expire_at, previous_revision_id, review_note, author_id, reviewed_by, created_at, updated_at, version")
      .eq("school_id", guard.schoolId)
      .order("revision_no", { ascending: false }),
  ]);

  if (pagesR.error || revsR.error) {
    return privateJson(
      errorEnvelope({ code: "QUERY_FAILED", message: "Could not load website pages.", requestId: guard.requestId }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    { success: true, requestId: guard.requestId, pages: pagesR.data ?? [], revisions: revsR.data ?? [] },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi(request, ["cms.edit", "cms.publish"], { requireAal2: false });
  if (!guard.ok) return guard.response;

  const raw = await request.json().catch(() => null);
  const parsed = CreatePageSchema.safeParse(raw);
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Please review the page details and content sections.",
        fieldErrors: flattenFieldErrors(parsed.error.flatten().fieldErrors),
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const slugCheck = validateSlug(parsed.data.slug);
  if (!slugCheck.ok) {
    return privateJson(
      errorEnvelope({ code: "RESERVED_OR_INVALID_SLUG", message: slugCheck.message, requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const db = asAnyClient(guard.routeCtx.supabase);
  const { data: page, error: pErr } = await db
    .from("pages")
    .insert({
      school_id: guard.schoolId,
      slug: slugCheck.slug,
      locale: parsed.data.locale,
      summary: parsed.data.summary ?? null,
      seo_title: parsed.data.seoTitle ?? null,
      seo_description: parsed.data.seoDescription ?? null,
    })
    .select("id, slug, locale, version")
    .single();

  if (pErr) {
    return privateJson(
      errorEnvelope({
        code: pErr.code === "23505" ? "SLUG_EXISTS" : "CREATE_FAILED",
        message: pErr.code === "23505" ? "A page already exists at that web address in this language." : "Could not create page.",
        requestId: guard.requestId,
      }),
      pErr.code === "23505" ? 409 : 400,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { data: rev, error: rErr } = await db
    .from("page_revisions")
    .insert({
      school_id: guard.schoolId,
      page_id: page.id,
      revision_no: 1,
      title: parsed.data.title,
      blocks: parsed.data.blocks,
      status: "draft",
      author_id: guard.identity.profile?.id,
    })
    .select("id, page_id, revision_no, title, blocks, status, version")
    .single();

  if (rErr) {
    return privateJson(
      errorEnvelope({ code: "REVISION_CREATE_FAILED", message: "Page created, but initial draft could not be saved.", requestId: guard.requestId }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson({ success: true, requestId: guard.requestId, page, revision: rev }, 201, guard.requestId, guard.routeCtx);
}

export async function PATCH(request: NextRequest) {
  const raw = await request.json().catch(() => null);
  const parsed = PatchRevisionSchema.safeParse(raw);
  if (!parsed.success) {
    const authOnly = await requireAdminApi(request, ["cms.edit", "cms.review", "cms.publish"], { requireAal2: false });
    if (!authOnly.ok) return authOnly.response;
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Please fix invalid page or section entries (check links and required alt text).",
        fieldErrors: flattenFieldErrors(parsed.error.flatten().fieldErrors),
        requestId: authOnly.requestId,
      }),
      422,
      authOnly.requestId,
      authOnly.routeCtx
    );
  }

  const needPublish = ["publish", "unpublish", "archive", "rollback"].includes(parsed.data.action);
  const needReview = parsed.data.action === "request_changes";
  const perms = needPublish ? ["cms.publish"] : needReview ? ["cms.review", "cms.publish"] : ["cms.edit", "cms.publish"];
  const guard = await requireAdminApi(request, perms, { requireAal2: false });
  if (!guard.ok) return guard.response;

  const db = asAnyClient(guard.routeCtx.supabase);
  const { data: page } = await db
    .from("pages")
    .select("id, slug, published_revision_id, version")
    .eq("id", parsed.data.pageId)
    .eq("school_id", guard.schoolId)
    .maybeSingle();

  if (!page) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Page not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
  }

  if (parsed.data.action === "unpublish") {
    const { data, error } = await db
      .from("pages")
      .update({ published_revision_id: null })
      .eq("id", page.id)
      .select("id, published_revision_id, version")
      .single();
    if (error) return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not unpublish page.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, page: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (parsed.data.action === "save_draft") {
    const { data: latest } = await db
      .from("page_revisions")
      .select("id, revision_no, version, title, blocks, publish_at, expire_at")
      .eq("page_id", page.id)
      .eq("school_id", guard.schoolId)
      .order("revision_no", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (parsed.data.expectedVersion && latest && latest.version !== parsed.data.expectedVersion) {
      return privateJson(
        errorEnvelope({ code: "VERSION_CONFLICT", message: "Someone else saved a newer draft. Please refresh before saving.", requestId: guard.requestId }),
        409,
        guard.requestId,
        guard.routeCtx
      );
    }

    if (
      parsed.data.publishAt &&
      parsed.data.expireAt &&
      new Date(parsed.data.expireAt).getTime() <= new Date(parsed.data.publishAt).getTime()
    ) {
      return privateJson(
        errorEnvelope({ code: "INVALID_SCHEDULE", message: "Expiry time must be after the scheduled publish time.", requestId: guard.requestId }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }

    if (parsed.data.summary !== undefined || parsed.data.seoTitle !== undefined || parsed.data.seoDescription !== undefined) {
      await db
        .from("pages")
        .update({
          ...(parsed.data.summary !== undefined ? { summary: parsed.data.summary } : {}),
          ...(parsed.data.seoTitle !== undefined ? { seo_title: parsed.data.seoTitle } : {}),
          ...(parsed.data.seoDescription !== undefined ? { seo_description: parsed.data.seoDescription } : {}),
        })
        .eq("id", page.id)
        .eq("school_id", guard.schoolId);
    }

    const nextNo = (latest?.revision_no ?? 0) + 1;
    const { data: newRev, error: insErr } = await db
      .from("page_revisions")
      .insert({
        school_id: guard.schoolId,
        page_id: page.id,
        revision_no: nextNo,
        title: parsed.data.title ?? latest?.title ?? "Untitled Page",
        blocks: parsed.data.blocks ?? latest?.blocks ?? [],
        status: "draft",
        previous_revision_id: latest?.id ?? null,
        publish_at: parsed.data.publishAt !== undefined ? parsed.data.publishAt : (latest?.publish_at ?? null),
        expire_at: parsed.data.expireAt !== undefined ? parsed.data.expireAt : (latest?.expire_at ?? null),
        author_id: guard.identity.profile?.id,
      })
      .select("id, page_id, revision_no, title, blocks, status, publish_at, expire_at, version")
      .single();

    if (insErr) {
      return privateJson(errorEnvelope({ code: "SAVE_FAILED", message: "Could not save draft revision.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, revision: newRev }, 200, guard.requestId, guard.routeCtx);
  }

  if (!parsed.data.revisionId) {
    return privateJson(errorEnvelope({ code: "MISSING_REVISION", message: "Choose a revision first.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }

  const { data: targetRev } = await db
    .from("page_revisions")
    .select("id, title, blocks, status, publish_at, expire_at, version")
    .eq("id", parsed.data.revisionId)
    .eq("page_id", page.id)
    .eq("school_id", guard.schoolId)
    .maybeSingle();

  if (!targetRev) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Revision not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
  }

  if (parsed.data.action === "submit_review") {
    const { data, error } = await db
      .from("page_revisions")
      .update({ status: "review", review_note: parsed.data.reviewNote ?? null })
      .eq("id", targetRev.id)
      .select("id, status, version")
      .single();
    if (error) return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not send for review.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, revision: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (parsed.data.action === "request_changes") {
    const { data, error } = await db
      .from("page_revisions")
      .update({ status: "draft", review_note: parsed.data.reviewNote ?? null, reviewed_by: guard.identity.profile?.id ?? null })
      .eq("id", targetRev.id)
      .select("id, status, version")
      .single();
    if (error) return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not return draft for edits.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, revision: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (parsed.data.action === "archive") {
    const { data, error } = await db
      .from("page_revisions")
      .update({ status: "archived" })
      .eq("id", targetRev.id)
      .select("id, status, version")
      .single();
    if (error) return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not archive revision.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, revision: data }, 200, guard.requestId, guard.routeCtx);
  }

  // Prevent starter/placeholder copy from being published accidentally!
  if (parsed.data.action === "publish") {
    const starters = findStarterPlaceholders(Array.isArray(targetRev.blocks) ? targetRev.blocks : []);
    if (starters.length > 0) {
      return privateJson(
        errorEnvelope({
          code: "STARTER_CONTENT_BLOCKED",
          message: `Replace starter text before publishing (${starters[0]}).`,
          requestId: guard.requestId,
        }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }
  }

  const effectivePublishAt = parsed.data.publishAt !== undefined ? parsed.data.publishAt : targetRev.publish_at;
  const effectiveExpireAt = parsed.data.expireAt !== undefined ? parsed.data.expireAt : targetRev.expire_at;
  if (
    effectivePublishAt &&
    effectiveExpireAt &&
    new Date(effectiveExpireAt).getTime() <= new Date(effectivePublishAt).getTime()
  ) {
    return privateJson(
      errorEnvelope({ code: "INVALID_SCHEDULE", message: "Expiry time must be after the scheduled publish time.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  // Prefer atomic service-role RPC (updates revision + swings pointer only if active now, rejects stale page version!)
  const admin = createPhase3AdminClient();
  if (admin) {
    const { data: pubRes, error: rpcErr } = await admin.rpc("publish_page_revision", {
      p_school_id: guard.schoolId,
      p_page_id: page.id,
      p_revision_id: targetRev.id,
      p_expected_page_version: parsed.data.expectedPageVersion ?? null,
      p_publish_at: parsed.data.publishAt ?? null,
      p_expire_at: parsed.data.expireAt ?? null,
      p_review_note: parsed.data.reviewNote ?? (parsed.data.action === "rollback" ? "Rolled back to this approved revision." : null),
      p_actor_profile_id: guard.identity.profile?.id ?? null,
    });
    if (rpcErr) {
      const conflict = rpcErr.message?.includes("VERSION_CONFLICT");
      return privateJson(
        errorEnvelope({
          code: conflict ? "VERSION_CONFLICT" : "PUBLISH_FAILED",
          message: conflict ? "Someone else updated this page. Please refresh and try again." : "Could not publish this revision.",
          requestId: guard.requestId,
        }),
        conflict ? 409 : 400,
        guard.requestId,
        guard.routeCtx
      );
    }
    return privateJson({ success: true, requestId: guard.requestId, page: pubRes }, 200, guard.requestId, guard.routeCtx);
  }

  // Fallback user-scoped publish (keeps previous live pointer if scheduled strictly in the future!)
  if (parsed.data.expectedPageVersion && page.version !== parsed.data.expectedPageVersion) {
    return privateJson(
      errorEnvelope({ code: "VERSION_CONFLICT", message: "Someone else updated this page. Please refresh and try again.", requestId: guard.requestId }),
      409,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { error: revUpErr } = await db
    .from("page_revisions")
    .update({
      status: "published",
      reviewed_by: guard.identity.profile?.id ?? null,
      review_note: parsed.data.reviewNote ?? (parsed.data.action === "rollback" ? "Rolled back to this approved revision." : null),
      ...(parsed.data.publishAt !== undefined ? { publish_at: parsed.data.publishAt } : {}),
      ...(parsed.data.expireAt !== undefined ? { expire_at: parsed.data.expireAt } : {}),
    })
    .eq("id", targetRev.id);

  if (revUpErr) {
    return privateJson(errorEnvelope({ code: "PUBLISH_FAILED", message: "Could not update revision status.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
  }

  const isFuture = Boolean(effectivePublishAt && new Date(effectivePublishAt).getTime() > Date.now());
  if (isFuture && page.published_revision_id) {
    return privateJson(
      { success: true, requestId: guard.requestId, scheduled: true, page },
      200,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { data: updatedPage, error: pageUpErr } = await db
    .from("pages")
    .update({ published_revision_id: targetRev.id })
    .eq("id", page.id)
    .select("id, slug, published_revision_id, version")
    .single();

  if (pageUpErr) {
    return privateJson(errorEnvelope({ code: "PUBLISH_FAILED", message: "Could not update live page pointer.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
  }

  return privateJson({ success: true, requestId: guard.requestId, page: updatedPage }, 200, guard.requestId, guard.routeCtx);
}
