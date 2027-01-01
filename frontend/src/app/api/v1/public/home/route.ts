import { NextRequest } from "next/server";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { fetchPublicSchool, fetchPublishedCalendar, fetchPublishedNotices } from "@/lib/public-data";
import { asAnyClient, publicJsonResponse } from "@/lib/phase3/server-db";
import { getSchoolTodayIso } from "@/lib/school";
import { isInformationalPreviewMode, isPreviewAllowedHref } from "@/lib/preview-policy";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const locale = request.nextUrl.searchParams.get("locale") === "hi" ? "hi" : "en";
  const supabase = createSupabasePublicClient();
  const db = supabase ? asAnyClient(supabase) : null;
  const nowIso = new Date().toISOString();
  const today = getSchoolTodayIso();

  const [schoolRes, noticesRes, calendarRes] = await Promise.all([
    fetchPublicSchool(supabase),
    fetchPublishedNotices(supabase, { locale, limit: 6 }),
    fetchPublishedCalendar(supabase, { from: today, limit: 5 }),
  ]);

  let campaigns: unknown[] = [];
  let achievements: unknown[] = [];
  let openIntakes: unknown[] = [];
  let gallery: unknown[] = [];

  if (db) {
    const [campR, achR, intR, galR] = await Promise.all([
      db
        .from("cms_campaigns")
        .select("id, kind, title, body, cta_label, cta_link, dismiss_key, frequency_hours, ends_at")
        .eq("status", "published")
        .eq("audience", "public")
        .or(`starts_at.is.null,starts_at.lte.${nowIso}`)
        .or(`ends_at.is.null,ends_at.gt.${nowIso}`)
        .order("updated_at", { ascending: false })
        .limit(4),
      db
        .from("achievements")
        .select("id, category, year_label, class_label, title, honoree_display_name, score_summary, caption")
        .eq("status", "published")
        .eq("consent_verified", true)
        .order("year_label", { ascending: false })
        .limit(6),
      db
        .from("admission_intakes")
        .select("id, opens_at, closes_at, eligibility, fee_summary, status, class_id, academic_year_id")
        .eq("status", "open")
        .or(`closes_at.is.null,closes_at.gt.${nowIso}`)
        .limit(12),
      db
        .from("cms_media_assets")
        .select("id, object_key, bucket_id, alt_en, alt_hi, caption_en, caption_hi, category, year_label, width, height")
        .eq("visibility", "public")
        .eq("status", "active")
        .eq("consent_verified", true)
        .order("created_at", { ascending: false })
        .limit(6),
    ]);

    if (!campR.error && campR.data) {
      const preview = isInformationalPreviewMode();
      campaigns = preview
        ? (campR.data as Array<{ cta_link?: string | null }>).map((c) =>
            c.cta_link && !isPreviewAllowedHref(c.cta_link) ? { ...c, cta_link: null } : c
          )
        : campR.data;
    }
    if (!achR.error && achR.data) achievements = achR.data;
    if (!intR.error && intR.data) openIntakes = intR.data;
    if (!galR.error && galR.data) gallery = galR.data;
  }

  return publicJsonResponse(
    {
      success: true,
      school: schoolRes.school,
      source: schoolRes.source,
      notices: noticesRes.items,
      events: calendarRes.items,
      campaigns,
      achievements,
      openIntakes,
      gallery,
      generatedAt: nowIso,
    },
    60
  );
}
