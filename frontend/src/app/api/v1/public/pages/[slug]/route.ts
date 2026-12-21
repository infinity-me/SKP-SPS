import { NextRequest } from "next/server";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { asAnyClient, publicJsonResponse, safeJsonResponse } from "@/lib/phase3/server-db";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const cleanSlug = (slug || "").trim().toLowerCase();
  const locale = request.nextUrl.searchParams.get("locale") === "hi" ? "hi" : "en";

  if (!/^[a-z0-9][a-z0-9-]{0,78}[a-z0-9]?$/.test(cleanSlug)) {
    return safeJsonResponse({ success: false, message: "Page not found." }, 404, "no-store");
  }

  const supabase = createSupabasePublicClient();
  if (!supabase) {
    return safeJsonResponse({ success: false, message: "Page unavailable." }, 503, "no-store");
  }

  const db = asAnyClient(supabase);
  const { data: page, error: pErr } = await db
    .from("pages")
    .select("id, slug, locale, seo_title, seo_description, summary, published_revision_id")
    .eq("slug", cleanSlug)
    .eq("locale", locale)
    .not("published_revision_id", "is", null)
    .maybeSingle();

  if (pErr || !page || !page.published_revision_id) {
    return safeJsonResponse({ success: false, message: "Page not found." }, 404, "no-store");
  }

  const nowIso = new Date().toISOString();
  const { data: rev, error: rErr } = await db
    .from("page_revisions")
    .select("id, revision_no, title, blocks, status, publish_at, expire_at, updated_at")
    .eq("id", page.published_revision_id)
    .eq("status", "published")
    .or(`publish_at.is.null,publish_at.lte.${nowIso}`)
    .or(`expire_at.is.null,expire_at.gt.${nowIso}`)
    .maybeSingle();

  if (rErr || !rev) {
    return safeJsonResponse({ success: false, message: "Page not found." }, 404, "no-store");
  }

  // Keep cache bounded when a future expiry exists
  let maxAge = 120;
  if (rev.expire_at) {
    const secsLeft = Math.floor((new Date(rev.expire_at).getTime() - Date.now()) / 1000);
    maxAge = Math.max(5, Math.min(maxAge, secsLeft));
  }

  return publicJsonResponse(
    {
      success: true,
      page: {
        slug: page.slug,
        locale: page.locale,
        seoTitle: page.seo_title || rev.title,
        seoDescription: page.seo_description || page.summary || null,
        title: rev.title,
        blocks: Array.isArray(rev.blocks) ? rev.blocks : [],
        revisionNo: rev.revision_no,
        updatedAt: rev.updated_at,
      },
    },
    maxAge
  );
}
