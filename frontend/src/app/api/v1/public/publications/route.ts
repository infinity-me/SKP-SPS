import { NextRequest } from "next/server";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { asAnyClient, publicJsonResponse, safeJsonResponse } from "@/lib/phase3/server-db";
import { getSchoolTodayIso } from "@/lib/school";

export const dynamic = "force-dynamic";

const ALLOWED_TYPES = new Set(["circular", "rule", "disclosure", "policy", "prospectus", "faq"]);

export async function GET(request: NextRequest) {
  const pubType = request.nextUrl.searchParams.get("type") || "";
  const locale = request.nextUrl.searchParams.get("locale");
  const q = (request.nextUrl.searchParams.get("q") || "").trim().toLowerCase().slice(0, 120);

  if (pubType && !ALLOWED_TYPES.has(pubType)) {
    return safeJsonResponse({ success: false, message: "Invalid publication type." }, 400, "no-store");
  }

  const supabase = createSupabasePublicClient();
  if (!supabase) return publicJsonResponse({ success: true, items: [], available: false }, 30);

  const db = asAnyClient(supabase);
  const today = getSchoolTodayIso();

  let query = db
    .from("publications")
    .select("id, pub_type, category, locale, title, summary, body, effective_on, expires_on, file_object_key, file_mime, file_bytes, revision_no, updated_at")
    .eq("status", "published")
    .or(`effective_on.is.null,effective_on.lte.${today}`)
    .or(`expires_on.is.null,expires_on.gte.${today}`)
    .order("sort_order", { ascending: true })
    .order("effective_on", { ascending: false, nullsFirst: false })
    .limit(100);

  if (pubType) query = query.eq("pub_type", pubType);
  if (locale === "en" || locale === "hi") query = query.eq("locale", locale);

  const { data, error } = await query;
  if (error) {
    return safeJsonResponse({ success: false, items: [], available: false, message: "Could not load publications right now." }, 500, "no-store");
  }

  const items = (data ?? []).filter((row: { title?: string; summary?: string; body?: string }) => {
    if (!q) return true;
    return `${row.title ?? ""} ${row.summary ?? ""} ${row.body ?? ""}`.toLowerCase().includes(q);
  });

  return publicJsonResponse({ success: true, items, available: true }, 60);
}
