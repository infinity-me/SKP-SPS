import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { asAnyClient } from "@/lib/phase3/server-db";
import { CmsBlockRenderer } from "@/components/cms/CmsBlockRenderer";
import { CmsBlocksArraySchema } from "@/lib/cms/blocks";

export const dynamic = "force-dynamic";

async function loadPublishedPage(slug: string) {
  const clean = slug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,78}[a-z0-9]?$/.test(clean)) return null;
  const supabase = createSupabasePublicClient();
  if (!supabase) return null;
  const db = asAnyClient(supabase);
  const { data: page } = await db
    .from("pages")
    .select("id, slug, locale, seo_title, seo_description, summary, published_revision_id")
    .eq("slug", clean)
    .eq("locale", "en")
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
    slug: page.slug,
    title: rev.title as string,
    seoTitle: (page.seo_title || rev.title) as string,
    seoDescription: (page.seo_description || page.summary || "") as string,
    blocks: parsedBlocks.success ? parsedBlocks.data : [],
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const page = await loadPublishedPage(slug);
  if (!page) return { title: "Page Not Found", robots: { index: false, follow: false } };
  return {
    title: page.seoTitle,
    description: page.seoDescription || undefined,
    alternates: { canonical: `/${page.slug}` },
  };
}

export default async function DynamicCmsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await loadPublishedPage(slug);
  if (!page) notFound();

  return (
    <article className="min-h-[60vh]">
      {page.blocks.length > 0 ? (
        <CmsBlockRenderer blocks={page.blocks} />
      ) : (
        <section className="mx-auto max-w-3xl px-6 py-20 text-center">
          <h1 className="font-heading text-3xl font-bold text-[#183451]">{page.title}</h1>
          <p className="mt-3 text-slate-600">No published sections are available on this page yet.</p>
        </section>
      )}
    </article>
  );
}
