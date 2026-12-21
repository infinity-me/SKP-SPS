import { createSupabasePublicClient } from "@/lib/supabase/server";
import { asAnyClient, createPhase3AdminClient, publicJsonResponse } from "@/lib/phase3/server-db";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = createPhase3AdminClient() ?? createSupabasePublicClient();
  if (!supabase) return publicJsonResponse({ success: true, intakes: [], available: false }, 30);

  const db = asAnyClient(supabase);
  const nowIso = new Date().toISOString();

  const { data: intakes, error } = await db
    .from("admission_intakes")
    .select("id, school_id, academic_year_id, class_id, opens_at, closes_at, eligibility, required_docs, fee_summary, payable_on_apply, application_fee_paise, waitlist_enabled, status")
    .eq("status", "open")
    .order("opens_at", { ascending: true, nullsFirst: false });

  if (error || !intakes || intakes.length === 0) {
    return publicJsonResponse({ success: true, intakes: [], available: !error }, 60);
  }

  const schoolId = intakes[0].school_id;
  const [yrR, clsR, quotaR] = await Promise.all([
    db.from("academic_years").select("id, code").eq("school_id", schoolId),
    db.from("classes").select("id, name, code, sort_order").eq("school_id", schoolId).order("sort_order", { ascending: true }),
    db.from("seat_quotas").select("academic_year_id, class_id, total_seats, held_seats, enrolled_seats").eq("school_id", schoolId),
  ]);

  const yrMap = new Map<string, string>((yrR.data ?? []).map((y: { id: string; code: string }) => [y.id, y.code]));
  const clsMap = new Map<string, string>((clsR.data ?? []).map((c: { id: string; name: string }) => [c.id, c.name]));
  const quotaMap = new Map<string, { total_seats: number; held_seats: number; enrolled_seats: number }>();
  for (const q of quotaR.data ?? []) {
    quotaMap.set(`${q.academic_year_id}:${q.class_id}`, q);
  }

  const mapped = intakes.map((i: {
    id: string; academic_year_id: string; class_id: string; opens_at: string | null; closes_at: string | null;
    eligibility: string | null; required_docs: unknown; fee_summary: string | null;
    payable_on_apply: boolean; application_fee_paise: number; waitlist_enabled: boolean; status: string;
  }) => {
    const expired = Boolean(i.closes_at && new Date(i.closes_at).getTime() <= Date.now());
    const notOpened = Boolean(i.opens_at && new Date(i.opens_at).getTime() > Date.now());
    const q = quotaMap.get(`${i.academic_year_id}:${i.class_id}`);
    const availableSeats = q ? Math.max(0, q.total_seats - q.held_seats - q.enrolled_seats) : null;
    let capacityState: "open" | "full" | "waitlist" | "closed" | "upcoming" = "open";
    if (expired) capacityState = "closed";
    else if (notOpened) capacityState = "upcoming";
    else if (q && availableSeats === 0) capacityState = i.waitlist_enabled ? "waitlist" : "full";
    return {
      id: i.id,
      academicYearId: i.academic_year_id,
      academicYearCode: yrMap.get(i.academic_year_id) ?? "",
      classId: i.class_id,
      className: clsMap.get(i.class_id) ?? "Class",
      opensAt: i.opens_at,
      closesAt: i.closes_at,
      eligibility: i.eligibility,
      requiredDocs: Array.isArray(i.required_docs) ? i.required_docs : [],
      feeSummary: i.fee_summary,
      payableOnApply: i.payable_on_apply,
      applicationFeePaise: i.application_fee_paise,
      waitlistEnabled: i.waitlist_enabled,
      capacityState,
    };
  });

  return publicJsonResponse({ success: true, intakes: mapped, checkedAt: nowIso, available: true }, 30);
}
