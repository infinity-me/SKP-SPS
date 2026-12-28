import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { asAnyClient } from "@/lib/phase3/server-db";
import { CmsBlockRenderer } from "@/components/cms/CmsBlockRenderer";
import { CmsBlocksArraySchema } from "@/lib/cms/blocks";
import { getServerPublicLocale } from "@/lib/i18n/public-locale-server";
import { PUBLIC_COPY, type PublicLocale } from "@/lib/i18n/public-locale";

export const dynamic = "force-dynamic";

async function queryPublishedPage(slug: string, locale: PublicLocale) {
  const supabase = createSupabasePublicClient();
  if (!supabase) return null;
  const db = asAnyClient(supabase);
  const { data: page } = await db
    .from("pages")
    .select("id, slug, locale, seo_title, seo_description, summary, published_revision_id")
    .eq("slug", slug)
    .eq("locale", locale)
    .not("published_revision_id", "is", null)
    .maybeSingle();

  if (!page?.published_revision_id) return null;

  const nowIso = new Date().toISOString();
  const { data: rev } = await db
    .from("page_revisions")
    .select("id, title, blocks, status, publish_at, expire_at")
    .eq("id", page.published_revision_id)
    .eq("status", "published")
    .or(`publish_at.is.null,publish_at.lte.${nowIso}`)
    .or(`expire_at.is.null,expire_at.gt.${nowIso}`)
    .maybeSingle();

  if (!rev) return null;
  const parsedBlocks = CmsBlocksArraySchema.safeParse(rev.blocks);
  return {
    slug: page.slug as string,
    locale: page.locale as PublicLocale,
    title: rev.title as string,
    seoTitle: (page.seo_title || rev.title) as string,
    seoDescription: (page.seo_description || page.summary || "") as string,
    blocks: parsedBlocks.success ? parsedBlocks.data : [],
  };
}

async function loadPublishedPage(slug: string, requestedLocale: PublicLocale) {
  const clean = slug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,78}[a-z0-9]?$/.test(clean)) return null;

  const exact = await queryPublishedPage(clean, requestedLocale);
  if (exact) return { ...exact, fallbackFromEnglish: false };

  if (requestedLocale === "hi") {
    const enFallback = await queryPublishedPage(clean, "en");
    if (enFallback) return { ...enFallback, fallbackFromEnglish: true };
  }
  return null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const locale = await getServerPublicLocale();
  const page = await loadPublishedPage(slug, locale);
  if (!page) return { title: "Page Not Found", robots: { index: false, follow: false } };
  return {
    title: page.seoTitle,
    description: page.seoDescription || undefined,
    alternates: { canonical: `/${page.slug}` },
  };
}

export default async function DynamicCmsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const locale = await getServerPublicLocale();
  const page = await loadPublishedPage(slug, locale);
  if (!page) notFound();

  return (
    <article lang={page.locale} className="min-h-[60vh]">
      {page.fallbackFromEnglish && (
        <div role="note" className="border-b border-amber-200 bg-amber-50 px-6 py-3 text-center text-sm text-amber-950">
          {PUBLIC_COPY.englishFallbackBanner.hi}
        </div>
      )}
      {page.blocks.length > 0 ? (
        <CmsBlockRenderer blocks={page.blocks} />
      ) : (
        <section className="mx-auto max-w-3xl px-6 py-20 text-center">
          <h1 className="font-heading text-3xl font-bold text-[#183451]">{page.title}</h1>
          <p className="mt-3 text-slate-600">
            {locale === "hi"
              ? "इस पृष्ठ पर अभी कोई प्रकाशित अनुभाग उपलब्ध नहीं है।"
              : "No published sections are available on this page yet."}
          </p>
        </section>
      )}
    </article>
  );
}
