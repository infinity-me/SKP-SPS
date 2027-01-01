import { NextRequest } from "next/server";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { asAnyClient, publicJsonResponse, safeJsonResponse } from "@/lib/phase3/server-db";
import { getSchoolTodayIso } from "@/lib/school";
import { isInformationalPreviewMode, isPreviewAllowedHref } from "@/lib/preview-policy";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const kind = request.nextUrl.searchParams.get("kind") || "";
  const q = (request.nextUrl.searchParams.get("q") || "").trim().toLowerCase().slice(0, 120);
  const year = (request.nextUrl.searchParams.get("year") || "").trim().slice(0, 20);
  const category = (request.nextUrl.searchParams.get("category") || "").trim().slice(0, 40);

  const supabase = createSupabasePublicClient();
  if (!supabase) return publicJsonResponse({ success: true, items: [], available: false }, 30);

  const db = asAnyClient(supabase);
  const today = getSchoolTodayIso();

  if (kind === "achievements") {
    let query = db
      .from("achievements")
      .select("id, category, year_label, class_label, title, honoree_display_name, score_summary, caption, updated_at")
      .eq("status", "published")
      .eq("consent_verified", true)
      .order("year_label", { ascending: false })
      .limit(100);
    if (year) query = query.eq("year_label", year);
    if (category) query = query.eq("category", category);
    const { data, error } = await query;
    if (error) return safeJsonResponse({ success: false, items: [], available: false }, 500, "no-store");
    return publicJsonResponse({ success: true, items: data ?? [], available: true }, 120);
  }

  if (kind === "faculty") {
    const { data, error } = await db
      .from("faculty_profiles")
      .select("id, display_name, designation, department, qualification, bio, sort_order")
      .eq("status", "published")
      .eq("consent_verified", true)
      .order("sort_order", { ascending: true })
      .limit(100);
    if (error) return safeJsonResponse({ success: false, items: [], available: false }, 500, "no-store");
    return publicJsonResponse({ success: true, items: data ?? [], available: true }, 120);
  }

  if (kind === "media") {
    let query = db
      .from("cms_media_assets")
      .select("id, bucket_id, object_key, category, year_label, alt_en, alt_hi, caption_en, caption_hi, width, height")
      .eq("visibility", "public")
      .eq("status", "active")
      .eq("consent_verified", true)
      .order("created_at", { ascending: false })
      .limit(100);
    if (category) query = query.eq("category", category);
    if (year) query = query.eq("year_label", year);
    const { data, error } = await query;
    if (error) return safeJsonResponse({ success: false, items: [], available: false }, 500, "no-store");
    return publicJsonResponse({ success: true, items: data ?? [], available: true }, 120);
  }

  if (kind === "vacancies") {
    const { data, error } = await db
      .from("job_vacancies")
      .select("id, title, department, employment_type, description, qualifications, opens_on, closes_on, status")
      .eq("status", "open")
      .or(`closes_on.is.null,closes_on.gte.${today}`)
      .order("opens_on", { ascending: false, nullsFirst: false })
      .limit(50);
    if (error) return safeJsonResponse({ success: false, items: [], available: false }, 500, "no-store");
    return publicJsonResponse({ success: true, items: data ?? [], available: true }, 60);
  }

  if (kind === "fees") {
    const { data: plans, error: pErr } = await db
      .from("fee_plans")
      .select("id, label, locale, effective_from, effective_until, academic_year_id, class_id")
      .eq("status", "published")
      .or(`effective_from.is.null,effective_from.lte.${today}`)
      .or(`effective_until.is.null,effective_until.gte.${today}`)
      .order("label", { ascending: true })
      .limit(50);
    if (pErr) return safeJsonResponse({ success: false, items: [], available: false }, 500, "no-store");
    const ids = (plans ?? []).map((p: { id: string }) => p.id);
    let items: unknown[] = [];
    if (ids.length > 0) {
      const { data: rows } = await db
        .from("fee_plan_items")
        .select("fee_plan_id, fee_head, frequency, amount_paise, due_note, sort_order")
        .in("fee_plan_id", ids)
        .order("sort_order", { ascending: true });
      items = rows ?? [];
    }
    return publicJsonResponse({ success: true, plans: plans ?? [], items, available: true }, 120);
  }

  if (kind === "store") {
    const { data, error } = await db
      .from("store_products")
      .select("id, sku, name, category, description, unit_price_paise, stock_qty, reserved_qty")
      .eq("status", "published")
      .order("category", { ascending: true })
      .order("name", { ascending: true })
      .limit(100);
    if (error) return safeJsonResponse({ success: false, items: [], available: false }, 500, "no-store");
    const mapped = (data ?? []).map((p: { id: string; sku: string; name: string; category: string; description: string | null; unit_price_paise: number; stock_qty: number; reserved_qty: number }) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      description: p.description,
      unitPricePaise: p.unit_price_paise,
      availableQty: Math.max(0, (p.stock_qty ?? 0) - (p.reserved_qty ?? 0)),
    }));
    return publicJsonResponse({ success: true, items: mapped, available: true }, 30);
  }

  if (kind === "visit-slots") {
    const { data, error } = await db
      .from("visit_slots")
      .select("id, slot_date, starts_at, ends_at, capacity, booked_count, status")
      .eq("status", "open")
      .gte("slot_date", today)
      .order("slot_date", { ascending: true })
      .order("starts_at", { ascending: true })
      .limit(60);
    if (error) return safeJsonResponse({ success: false, items: [], available: false }, 500, "no-store");
    const mapped = (data ?? []).map((s: { id: string; slot_date: string; starts_at: string; ends_at: string; capacity: number; booked_count: number }) => ({
      id: s.id,
      slotDate: s.slot_date,
      startsAt: s.starts_at,
      endsAt: s.ends_at,
      seatsLeft: Math.max(0, s.capacity - s.booked_count),
    }));
    return publicJsonResponse({ success: true, items: mapped, available: true }, 30);
  }

  if (kind === "search") {
    if (!q || q.length < 2) return publicJsonResponse({ success: true, results: [] }, 30);
    const localeParam = request.nextUrl.searchParams.get("locale");
    const loc = localeParam === "hi" ? "hi" : localeParam === "en" ? "en" : null;
    const nowIso = new Date().toISOString();
    let notQ = db.from("notices").select("id, title, body, category, locale").eq("status", "published").or(`publish_at.is.null,publish_at.lte.${nowIso}`).or(`expire_at.is.null,expire_at.gt.${nowIso}`).limit(40);
    let pubQ = db.from("publications").select("id, title, summary, pub_type, locale").eq("status", "published").or(`effective_on.is.null,effective_on.lte.${today}`).or(`expires_on.is.null,expires_on.gte.${today}`).limit(50);
    let pageQ = db.from("pages").select("id, slug, locale, summary, published_revision_id").not("published_revision_id", "is", null).limit(40);
    if (loc) {
      notQ = notQ.eq("locale", loc);
      pubQ = pubQ.eq("locale", loc);
      pageQ = pageQ.eq("locale", loc);
    }
    const [notR, pubR, pageR] = await Promise.all([notQ, pubQ, pageQ]);
    if (notR.error || pubR.error || pageR.error) {
      return safeJsonResponse({ success: false, results: [], message: "Search temporarily unavailable." }, 500, "no-store");
    }
    const results: Array<{ title: string; snippet: string; href: string; type: string; locale?: string }> = [];
    for (const n of notR.data ?? []) {
      if (`${n.title} ${n.body}`.toLowerCase().includes(q)) {
        results.push({ title: n.title, snippet: String(n.body).slice(0, 120), href: "/notices", type: "Notice", locale: n.locale });
      }
    }
    const pubHref: Record<string, string> = {
      circular: "/circulars",
      rule: "/rules",
      disclosure: "/disclosures",
      policy: "/policies",
      prospectus: "/prospectus",
      faq: "/faq",
    };
    for (const p of pubR.data ?? []) {
      if (`${p.title} ${p.summary ?? ""}`.toLowerCase().includes(q)) {
        results.push({ title: p.title, snippet: String(p.summary ?? "").slice(0, 120), href: pubHref[p.pub_type] || "/notices", type: p.pub_type, locale: p.locale });
      }
    }
    const revIds = (pageR.data ?? []).map((pg: { published_revision_id: string }) => pg.published_revision_id).filter(Boolean);
    if (revIds.length > 0) {
      const { data: revs } = await db
        .from("page_revisions")
        .select("id, title, status, publish_at, expire_at")
        .in("id", revIds)
        .eq("status", "published")
        .or(`publish_at.is.null,publish_at.lte.${nowIso}`)
        .or(`expire_at.is.null,expire_at.gt.${nowIso}`);
      const revMap = new Map<string, { title: string }>((revs ?? []).map((r: { id: string; title: string }) => [r.id, r]));
      for (const pg of pageR.data ?? []) {
        const rev = revMap.get(pg.published_revision_id);
        if (!rev) continue;
        if (`${rev.title} ${pg.summary ?? ""} ${pg.slug}`.toLowerCase().includes(q)) {
          results.push({ title: rev.title, snippet: String(pg.summary ?? "").slice(0, 120), href: `/${pg.slug}`, type: "Page", locale: pg.locale });
        }
      }
    }
    const filtered = isInformationalPreviewMode()
      ? results.filter((r) => isPreviewAllowedHref(r.href))
      : results;
    return publicJsonResponse({ success: true, results: filtered.slice(0, 25) }, 30);
  }

  return safeJsonResponse({ success: false, message: "Unknown directory kind." }, 400, "no-store");
}
