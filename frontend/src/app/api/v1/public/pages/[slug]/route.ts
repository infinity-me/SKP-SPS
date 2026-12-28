import { NextRequest } from "next/server";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { asAnyClient, safeJsonResponse } from "@/lib/phase3/server-db";

export const dynamic = "force-dynamic";

function localeCachedResponse(body: unknown, maxAgeSec: number, locale: string) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, s-maxage=${maxAgeSec}, stale-while-revalidate=${maxAgeSec * 2}`,
      Vary: "Accept-Language, Cookie",
      "X-Content-Locale": locale,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function fetchByLocale(db: ReturnType<typeof asAnyClient>, cleanSlug: string, locale: "en" | "hi") {
  const { data: page, error: pErr } = await db
    .from("pages")
    .select("id, slug, locale, seo_title, seo_description, summary, published_revision_id")
    .eq("slug", cleanSlug)
    .eq("locale", locale)
    .not("published_revision_id", "is", null)
    .maybeSingle();

  if (pErr || !page || !page.published_revision_id) return null;

  const nowIso = new Date().toISOString();
  const { data: rev, error: rErr } = await db
    .from("page_revisions")
    .select("id, revision_no, title, blocks, status, publish_at, expire_at, updated_at")
    .eq("id", page.published_revision_id)
    .eq("status", "published")
    .or(`publish_at.is.null,publish_at.lte.${nowIso}`)
    .or(`expire_at.is.null,expire_at.gt.${nowIso}`)
    .maybeSingle();

  if (rErr || !rev) return null;
  return { page, rev };
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const cleanSlug = (slug || "").trim().toLowerCase();
  const requestedLocale = request.nextUrl.searchParams.get("locale") === "hi" ? "hi" : "en";

  if (!/^[a-z0-9][a-z0-9-]{0,78}[a-z0-9]?$/.test(cleanSlug)) {
    return safeJsonResponse({ success: false, message: "Page not found." }, 404, "no-store");
  }

  const supabase = createSupabasePublicClient();
  if (!supabase) {
    return safeJsonResponse({ success: false, message: "Page unavailable." }, 503, "no-store");
  }

  const db = asAnyClient(supabase);
  let found = await fetchByLocale(db, cleanSlug, requestedLocale);
  let fallbackFromEnglish = false;
  if (!found && requestedLocale === "hi") {
    found = await fetchByLocale(db, cleanSlug, "en");
    if (found) fallbackFromEnglish = true;
  }

  if (!found) {
    return safeJsonResponse({ success: false, message: "Page not found." }, 404, "no-store");
  }

  let maxAge = 120;
  if (found.rev.expire_at) {
    const secsLeft = Math.floor((new Date(found.rev.expire_at).getTime() - Date.now()) / 1000);
    maxAge = Math.max(5, Math.min(maxAge, secsLeft));
  }

  return localeCachedResponse(
    {
      success: true,
      page: {
        slug: found.page.slug,
        locale: found.page.locale,
        requestedLocale,
        fallbackFromEnglish,
        seoTitle: found.page.seo_title || found.rev.title,
        seoDescription: found.page.seo_description || found.page.summary || null,
        title: found.rev.title,
        blocks: Array.isArray(found.rev.blocks) ? found.rev.blocks : [],
        revisionNo: found.rev.revision_no,
        updatedAt: found.rev.updated_at,
      },
    },
    maxAge,
    requestedLocale
  );
}
