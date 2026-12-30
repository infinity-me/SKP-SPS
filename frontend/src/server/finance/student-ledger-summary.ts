import opsDomain from "../../../../packages/domain/src/operations.js";
import type { SupabaseClient } from "@supabase/supabase-js";

const { computeAuthoritativeInvoiceLedger } = opsDomain;

const PAGE_SIZE = 200;

async function fetchPaged<T>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>
): Promise<{ rows: T[]; error: { message: string; code?: string } | null }> {
  const rows: T[] = [];
  for (let page = 0; page < 40; page++) {
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    const { data, error } = await buildQuery(from, to);
    if (error) return { rows: [], error };
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return { rows, error: null };
}

async function fetchByIdsPaged<T>(
  ids: string[],
  fetchChunk: (chunkIds: string[], from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>
): Promise<{ rows: T[]; error: { message: string; code?: string } | null }> {
  const all: T[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const res = await fetchPaged<T>((from, to) => fetchChunk(chunk, from, to));
    if (res.error) return res;
    all.push(...res.rows);
  }
  return { rows: all, error: null };
}

export interface ReconciledStudentFeeSummary {
  status: "ok" | "no_account" | "unavailable";
  pendingFeePaise: number | null;
  confirmedPaidPaise: number | null;
  creditAvailablePaise: number | null;
  awaitingVerificationPaise: number | null;
}

/**
 * Single authoritative student fee balance calculator shared by:
 *   - GET /api/v1/me/student/overview
 *   - GET /api/v1/me/children/[id]/overview
 *   - (matches GET /api/v1/me/invoices exact ledger math: charges - concessions - allocations - credits + posted reversals!)
 *
 * Never turns an unavailable query into ₹0 or "Paid".
 */
export async function computeStudentFeeSummary(
  admin: SupabaseClient,
  schoolId: string,
  studentId: string
): Promise<ReconciledStudentFeeSummary> {
  const { data: debtor, error: debtorErr } = await admin
    .from("debtor_accounts")
    .select("id")
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .maybeSingle();

  if (debtorErr) {
    return { status: "unavailable", pendingFeePaise: null, confirmedPaidPaise: null, creditAvailablePaise: null, awaitingVerificationPaise: null };
  }
  if (!debtor?.id) {
    return { status: "no_account", pendingFeePaise: 0, confirmedPaidPaise: 0, creditAvailablePaise: 0, awaitingVerificationPaise: 0 };
  }

  const [invRes, payRes, creditRes, instrRes] = await Promise.all([
    fetchPaged<{ id: string; total_paise: number; concession_paise: number; state: string }>((from, to) =>
      admin.from("invoices").select("id, total_paise, concession_paise, state").eq("school_id", schoolId).eq("debtor_id", debtor.id).order("id", { ascending: true }).range(from, to)
    ),
    fetchPaged<{ id: string; amount_paise: number; unapplied_credit_paise: number; settled_at: string | null; posted_at: string | null }>((from, to) =>
      admin.from("payments").select("id, amount_paise, unapplied_credit_paise, settled_at, posted_at").eq("school_id", schoolId).eq("debtor_id", debtor.id).order("id", { ascending: true }).range(from, to)
    ),
    fetchPaged<{ usage_type: string; invoice_id: string | null; amount_paise: number }>((from, to) =>
      admin.from("debtor_credit_usages").select("usage_type, invoice_id, amount_paise").eq("school_id", schoolId).eq("debtor_id", debtor.id).order("id", { ascending: true }).range(from, to)
    ),
    fetchPaged<{ id: string }>((from, to) =>
      admin.from("payment_instructions").select("id").eq("school_id", schoolId).eq("debtor_id", debtor.id).order("id", { ascending: true }).range(from, to)
    ),
  ]);

  if (invRes.error || payRes.error || creditRes.error || instrRes.error) {
    return { status: "unavailable", pendingFeePaise: null, confirmedPaidPaise: null, creditAvailablePaise: null, awaitingVerificationPaise: null };
  }

  const invIds = invRes.rows.map((i) => i.id);
  const instrIds = instrRes.rows.map((i) => i.id);

  const [allocRes, revRes, claimRes] = await Promise.all([
    invIds.length > 0
      ? fetchByIdsPaged<{ invoice_id: string; amount_paise: number; payment_id: string }>(invIds, (chunk, from, to) =>
          admin.from("payment_allocations").select("invoice_id, amount_paise, payment_id").eq("school_id", schoolId).in("invoice_id", chunk).order("id", { ascending: true }).range(from, to)
        )
      : Promise.resolve({ rows: [] as Array<{ invoice_id: string; amount_paise: number; payment_id: string }>, error: null }),
    invIds.length > 0
      ? fetchByIdsPaged<{ invoice_id: string; amount_paise: number; reversals?: { posted_at: string | null } | Array<{ posted_at: string | null }> }>(invIds, (chunk, from, to) =>
          admin.from("reversal_allocations").select("invoice_id, amount_paise, reversals!inner(posted_at)").eq("school_id", schoolId).in("invoice_id", chunk).order("id", { ascending: true }).range(from, to)
        )
      : Promise.resolve({ rows: [] as Array<{ invoice_id: string; amount_paise: number; reversals?: { posted_at: string | null } | Array<{ posted_at: string | null }> }>, error: null }),
    instrIds.length > 0
      ? fetchByIdsPaged<{ status: string; amount_paise: number }>(instrIds, (chunk, from, to) =>
          admin.from("payment_claims").select("status, amount_paise").eq("school_id", schoolId).in("instruction_id", chunk).order("id", { ascending: true }).range(from, to)
        )
      : Promise.resolve({ rows: [] as Array<{ status: string; amount_paise: number }>, error: null }),
  ]);

  if (allocRes.error || revRes.error || claimRes.error) {
    return { status: "unavailable", pendingFeePaise: null, confirmedPaidPaise: null, creditAvailablePaise: null, awaitingVerificationPaise: null };
  }

  const normalizedRevs = revRes.rows.map((ra) => ({
    invoice_id: ra.invoice_id,
    amount_paise: ra.amount_paise,
    reversal_posted_at: Array.isArray(ra.reversals) ? ra.reversals[0]?.posted_at ?? null : ra.reversals?.posted_at ?? null,
  }));

  const ledger = computeAuthoritativeInvoiceLedger({
    invoices: invRes.rows,
    allocations: allocRes.rows,
    creditUsages: creditRes.rows,
    reversalAllocations: normalizedRevs,
    payments: payRes.rows,
    pendingClaims: claimRes.rows,
  });

  return {
    status: "ok",
    pendingFeePaise: ledger.positiveDuesPaise ?? 0,
    confirmedPaidPaise: payRes.rows.reduce((acc, p) => acc + Number(p.amount_paise ?? 0), 0),
    creditAvailablePaise: ledger.unappliedCreditsPaise ?? 0,
    awaitingVerificationPaise: ledger.pendingClaimsExcludedPaise ?? 0,
  };
}
