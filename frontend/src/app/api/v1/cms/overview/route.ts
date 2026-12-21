import { NextRequest } from "next/server";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { asAnyClient } from "@/lib/phase3/server-db";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["cms.edit", "cms.review", "cms.publish"], { requireAal2: false });
  if (!guard.ok) return guard.response;

  const db = asAnyClient(guard.routeCtx.supabase);
  const schoolId = guard.schoolId;
  const nowIso = new Date().toISOString();

  const [pagesR, revR, notR, campR, pubR, medR, achR] = await Promise.all([
    db.from("pages").select("id, slug, locale, published_revision_id, updated_at").eq("school_id", schoolId),
    db.from("page_revisions").select("id, page_id, title, status, publish_at, expire_at, updated_at").eq("school_id", schoolId).order("updated_at", { ascending: false }).limit(20),
    db.from("notices").select("id, title, status, publish_at, expire_at, locale, updated_at").eq("school_id", schoolId).order("updated_at", { ascending: false }).limit(20),
    db.from("cms_campaigns").select("id, title, status, starts_at, ends_at").eq("school_id", schoolId),
    db.from("publications").select("id, title, pub_type, status, expires_on, locale").eq("school_id", schoolId),
    db.from("cms_media_assets").select("id", { count: "exact", head: true }).eq("school_id", schoolId).eq("status", "active"),
    db.from("achievements").select("id", { count: "exact", head: true }).eq("school_id", schoolId).eq("status", "published"),
  ]);

  if (pagesR.error || revR.error || notR.error) {
    return privateJson(
      errorEnvelope({ code: "QUERY_FAILED", message: "Could not load website editor summary.", requestId: guard.requestId }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  const revs = (revR.data ?? []) as Array<{ status: string; publish_at: string | null; expire_at: string | null; title: string; updated_at: string }>;
  const pages = (pagesR.data ?? []) as Array<{ slug: string; locale: string }>;
  const enSlugs = new Set(pages.filter((p) => p.locale === "en").map((p) => p.slug));
  const hiSlugs = new Set(pages.filter((p) => p.locale === "hi").map((p) => p.slug));
  const missingHindiCount = Array.from(enSlugs).filter((s) => !hiSlugs.has(s)).length;

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      counts: {
        totalPages: pages.length,
        pendingReview: revs.filter((r) => r.status === "review").length + ((pubR.data ?? []) as Array<{ status: string }>).filter((p) => p.status === "review").length,
        scheduledUpcoming: revs.filter((r) => r.status === "published" && r.publish_at && r.publish_at > nowIso).length,
        expiredItems: revs.filter((r) => r.expire_at && r.expire_at <= nowIso).length,
        missingTranslations: missingHindiCount,
        activeMedia: medR.count ?? 0,
        publishedAchievements: achR.count ?? 0,
        activeCampaigns: ((campR.data ?? []) as Array<{ status: string }>).filter((c) => c.status === "published").length,
      },
      recentChanges: revs.slice(0, 8),
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
