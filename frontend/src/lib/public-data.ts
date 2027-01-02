import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../../packages/database-types/src/index";
import {
  buildFormattedAddress,
  getSchoolTodayIso,
  getUnpublishedSchoolFallback,
  sanitizePublishedAffiliationCode,
  sanitizePublishedDirectorName,
  sanitizePublishedEmail,
  sanitizePublishedPhone,
  sanitizePublishedUdiseCode,
  type PublicSchoolProjection,
} from "./school";

export async function fetchPublicSchool(
  supabase: SupabaseClient<Database> | null
): Promise<{
  school: PublicSchoolProjection;
  source: "supabase" | "confirmed_identity_fallback";
  reachable: boolean;
}> {
  if (!supabase) {
    return {
      school: getUnpublishedSchoolFallback(),
      source: "confirmed_identity_fallback",
      reachable: false,
    };
  }

  try {
    const { data, error } = await supabase
      .from("school_settings_public")
      .select(
        "school_name, village, road, block_city, district, state, pin_code, country, phone, email, office_hours, director_name, principal_name, affiliation_code, udise_code, academic_session, social_links, updated_at"
      )
      .eq("status", "published")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      return {
        school: getUnpublishedSchoolFallback(),
        source: "confirmed_identity_fallback",
        reachable: false,
      };
    }

    if (!data) {
      return {
        school: getUnpublishedSchoolFallback(),
        source: "confirmed_identity_fallback",
        reachable: true,
      };
    }

    const socialLinks: Record<string, string> = {};
    if (data.social_links && typeof data.social_links === "object" && !Array.isArray(data.social_links)) {
      for (const [k, v] of Object.entries(data.social_links)) {
        if (typeof v === "string" && (v.startsWith("https://") || v.startsWith("http://"))) {
          socialLinks[k] = v;
        }
      }
    }

    return {
      school: {
        schoolName: data.school_name,
        village: data.village,
        road: data.road,
        blockCity: data.block_city,
        district: data.district,
        state: data.state,
        pinCode: data.pin_code,
        country: data.country,
        formattedAddress: buildFormattedAddress({
          village: data.village,
          road: data.road,
          blockCity: data.block_city,
          district: data.district,
          state: data.state,
          pinCode: data.pin_code,
          country: data.country,
        }),
        phone: sanitizePublishedPhone(data.phone),
        email: sanitizePublishedEmail(data.email),
        officeHours: data.office_hours,
        directorName: sanitizePublishedDirectorName(data.director_name),
        principalName: data.principal_name,
        affiliationCode: sanitizePublishedAffiliationCode(data.affiliation_code),
        udiseCode: sanitizePublishedUdiseCode(data.udise_code),
        academicSession: data.academic_session,
        socialLinks,
        publishedRowPresent: true,
        updatedAt: data.updated_at,
      },
      source: "supabase",
      reachable: true,
    };
  } catch {
    return {
      school: getUnpublishedSchoolFallback(),
      source: "confirmed_identity_fallback",
      reachable: false,
    };
  }
}

export async function fetchPublishedNotices(
  supabase: SupabaseClient<Database> | null,
  params: { locale?: "en" | "hi"; category?: string; limit?: number; offset?: number } = {}
) {
  const limit = Math.min(Math.max(params.limit ?? 20, 1), 50);
  const offset = Math.max(params.offset ?? 0, 0);

  if (!supabase) {
    return { items: [], total: 0, available: false, nextCursor: null as string | null };
  }

  try {
    const nowIso = new Date().toISOString();
    let query = supabase
      .from("notices")
      .select("id, title, body, category, locale, action_link, publish_at, expire_at, updated_at", {
        count: "exact",
      })
      .eq("status", "published")
      .or(`publish_at.is.null,publish_at.lte.${nowIso}`)
      .or(`expire_at.is.null,expire_at.gt.${nowIso}`)
      .order("publish_at", { ascending: false, nullsFirst: false })
      .order("updated_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (params.locale) {
      query = query.eq("locale", params.locale);
    }
    if (params.category) {
      query = query.eq("category", params.category);
    }

    const { data, error, count } = await query;
    if (error) {
      return { items: [], total: 0, available: false, nextCursor: null as string | null };
    }

    const items = (data ?? []).map((n) => ({
      id: n.id,
      title: n.title,
      body: n.body,
      category: n.category,
      locale: n.locale,
      actionLink: n.action_link,
      publishedAt: n.publish_at ?? n.updated_at,
      expiresAt: n.expire_at,
    }));

    const total = count ?? items.length;
    const nextCursor = offset + items.length < total ? String(offset + items.length) : null;
    return { items, total, available: true, nextCursor };
  } catch {
    return { items: [], total: 0, available: false, nextCursor: null as string | null };
  }
}

export async function fetchPublishedCalendar(
  supabase: SupabaseClient<Database> | null,
  params: { from?: string; to?: string; type?: string; locale?: "en" | "hi"; limit?: number } = {}
) {
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 100);
  if (!supabase) {
    return { items: [], available: false };
  }

  try {
    let query = supabase
      .from("calendar_events")
      .select("id, title, description, event_type, starts_on, ends_on, is_school_closed, locale, updated_at")
      .eq("status", "published")
      .order("starts_on", { ascending: true })
      .limit(limit);

    if (params.from) query = query.gte("ends_on", params.from);
    if (params.to) query = query.lte("starts_on", params.to);
    if (params.type) query = query.eq("event_type", params.type);
    if (params.locale) query = query.eq("locale", params.locale);

    const { data, error } = await query;
    if (error) {
      return { items: [], available: false };
    }

    return {
      items: (data ?? []).map((e) => ({
        id: e.id,
        title: e.title,
        description: e.description,
        type: e.event_type,
        startsOn: e.starts_on,
        endsOn: e.ends_on,
        isSchoolClosed: e.is_school_closed,
        locale: e.locale,
      })),
      available: true,
    };
  } catch {
    return { items: [], available: false };
  }
}

export async function fetchPublishedFeeStructuresForBot(
  supabase: SupabaseClient<Database> | null
): Promise<Array<{ className: string; feeType: string; amountPaise: number; amount: number; frequency: string; sessionLabel: string | null; isOptional: boolean }>> {
  if (!supabase) return [];

  try {
    const today = getSchoolTodayIso();
    const { data: plans, error: planErr } = await supabase
      .from("fee_plans")
      .select("id, label, academic_year_id, effective_from, effective_until, academic_years(code)")
      .eq("status", "published")
      .or(`effective_from.is.null,effective_from.lte.${today}`)
      .or(`effective_until.is.null,effective_until.gte.${today}`)
      .limit(50);

    if (planErr || !plans || plans.length === 0) return [];

    const planIds = plans.map((p) => p.id);
    const metaById = new Map(
      (plans as Array<{ id: string; label: string; academic_years?: { code?: string } | Array<{ code?: string }> | null }>).map((p) => {
        const ay = Array.isArray(p.academic_years) ? p.academic_years[0] : p.academic_years;
        return [p.id, { label: p.label, sessionLabel: ay?.code ?? null }];
      })
    );

    const { data: items, error: itemErr } = await supabase
      .from("fee_plan_items")
      .select("fee_plan_id, fee_head, frequency, amount_paise")
      .in("fee_plan_id", planIds)
      .order("sort_order", { ascending: true })
      .limit(200);

    if (itemErr || !items) return [];

    return items.map((item) => {
      const meta = metaById.get(item.fee_plan_id);
      return {
        className: meta?.label ?? "General",
        feeType: item.fee_head,
        frequency: item.frequency,
        sessionLabel: meta?.sessionLabel ?? null,
        isOptional: false,
        amountPaise: item.amount_paise,
        amount: item.amount_paise / 100,
      };
    });
  } catch {
    return [];
  }
}

export async function fetchApprovedBotRules(supabase: SupabaseClient<Database> | null) {
  if (!supabase) return [];

  try {
    const today = getSchoolTodayIso();
    const { data, error } = await supabase
      .from("bot_answers")
      .select("id, intent_key, locale, trigger_phrases, answer_text, action_link, priority, effective_from, effective_until, updated_at")
      .eq("status", "approved")
      .or(`effective_from.is.null,effective_from.lte.${today}`)
      .or(`effective_until.is.null,effective_until.gte.${today}`)
      .order("priority", { ascending: false })
      .limit(100);

    if (error || !data) return [];

    const rules: Array<{
      id: string;
      intentKey: string | null;
      locale: string;
      trigger: string;
      response: string;
      actionLink: string | null;
      priority: number;
      isActive: boolean;
      status: "approved";
      effectiveFrom: string | null;
      effectiveUntil: string | null;
      revision: string;
    }> = [];

    for (const row of data) {
      for (const phrase of row.trigger_phrases ?? []) {
        if (!phrase || !phrase.trim()) continue;
        rules.push({
          id: row.id,
          intentKey: row.intent_key ?? null,
          locale: row.locale || "all",
          trigger: phrase,
          response: row.answer_text,
          actionLink: row.action_link,
          priority: row.priority,
          isActive: true,
          status: "approved",
          effectiveFrom: row.effective_from,
          effectiveUntil: row.effective_until,
          revision: row.updated_at,
        });
      }
    }
    return rules;
  } catch {
    return [];
  }
}
