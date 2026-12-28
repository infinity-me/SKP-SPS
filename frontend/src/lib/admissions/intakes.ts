import { asAnyClient } from "@/lib/phase3/server-db";

export type IntakeCapacityState = "open" | "full" | "waitlist" | "closed" | "upcoming";

export interface PublicIntakeDTO {
  id: string;
  academicYearId: string;
  academicYearCode: string;
  classId: string;
  className: string;
  opensAt: string | null;
  closesAt: string | null;
  eligibility: string | null;
  requiredDocs: string[];
  feeSummary: string | null;
  payableOnApply: boolean;
  applicationFeePaise: number;
  waitlistEnabled: boolean;
  capacityState: IntakeCapacityState;
}

/**
 * Single authoritative reader for open admission intakes used by Home,
 * `/api/v1/admissions/intakes`, and server components.
 * Uses the read-only `get_open_admission_intakes()` DB function so public pages
 * do NOT require `service_role` or direct access to `seat_quotas`.
 */
export async function fetchOpenAdmissionIntakes(
  supabase: unknown
): Promise<{ intakes: PublicIntakeDTO[]; available: boolean; openCount: number }> {
  if (!supabase) return { intakes: [], available: false, openCount: 0 };
  const db = asAnyClient(supabase);
  try {
    const { data, error } = await db.rpc("get_open_admission_intakes");
    if (error || !Array.isArray(data)) {
      return { intakes: [], available: false, openCount: 0 };
    }
    const intakes: PublicIntakeDTO[] = data.map((row: Record<string, unknown>) => ({
      id: String(row.id),
      academicYearId: String(row.academic_year_id),
      academicYearCode: String(row.academic_year_code ?? ""),
      classId: String(row.class_id),
      className: String(row.class_name ?? "Class"),
      opensAt: row.opens_at ? String(row.opens_at) : null,
      closesAt: row.closes_at ? String(row.closes_at) : null,
      eligibility: row.eligibility ? String(row.eligibility) : null,
      requiredDocs: Array.isArray(row.required_docs) ? row.required_docs.map((d) => String(d)) : [],
      feeSummary: row.fee_summary ? String(row.fee_summary) : null,
      payableOnApply: Boolean(row.payable_on_apply),
      applicationFeePaise: Number(row.application_fee_paise ?? 0),
      waitlistEnabled: Boolean(row.waitlist_enabled),
      capacityState: (["open", "full", "waitlist", "closed", "upcoming"].includes(String(row.capacity_state))
        ? String(row.capacity_state)
        : "closed") as IntakeCapacityState,
    }));
    const openCount = intakes.filter(
      (i) => i.capacityState === "open" || i.capacityState === "waitlist"
    ).length;
    return { intakes, available: true, openCount };
  } catch {
    return { intakes: [], available: false, openCount: 0 };
  }
}
