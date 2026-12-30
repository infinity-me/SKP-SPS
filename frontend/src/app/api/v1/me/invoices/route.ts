import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import mobileContracts from "../../../../../../../packages/contracts/src/mobile.js";
import financeDomain from "../../../../../../../packages/domain/src/finance.js";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { resolveAuthorizedChildren, resolveServerIdentity } from "@/lib/auth/identity";
import { asFinanceClient, isLiveFinanceEnabled } from "@/server/finance/db";
import { getSchoolTodayIso } from "@/lib/school";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;
const { parseChildSelectionFromSearchParams, resolveSubjectSelection } = mobileContracts;
const { computeAgeingBucket } = financeDomain;
const { computeAuthoritativeInvoiceLedger } = opsDomain;

const PAGE_SIZE = 200;

async function fetchPagedRows<T>(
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
    const res = await fetchPagedRows<T>((from, to) => fetchChunk(chunk, from, to));
    if (res.error) return res;
    all.push(...res.rows);
  }
  return { rows: all, error: null };
}

/**
 * Authenticated Family / Student fee summary (`GET /api/v1/me/invoices?studentId=<uuid>`).
 * Strictly enforces own-student profile OR active, verified, non-revoked guardian `finance` scope.
 * Never returns ₹0 / "Paid" on an error path!
 */
export async function GET(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) {
    return privateJson(
      errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Service unavailable.", requestId }),
      503,
      requestId
    );
  }

  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok) {
    return privateJson(
      errorEnvelope({ code: identity.code, message: identity.message, requestId }),
      identity.status,
      requestId,
      routeCtx
    );
  }

  if (!identity.profile) {
    return privateJson(
      { success: true, requestId, liveFinanceEnabled: isLiveFinanceEnabled(), children: [], selectedStudentId: null, invoices: [], claims: [], receipts: [], summary: null },
      200,
      requestId,
      routeCtx
    );
  }

  const allowGuardianChildren =
    identity.authEntryMode === "guardian_email" || identity.authEntryMode === null;
  const allowOwnStudent =
    identity.authEntryMode === "student_id" || identity.authEntryMode === null;
  const db = asFinanceClient(routeCtx.supabase);
  const guardianChildren = allowGuardianChildren
    ? await resolveAuthorizedChildren(routeCtx.supabase, identity.profile.id)
    : [];
  const financeChildren = guardianChildren.filter((c) => Array.isArray(c.scopes) && c.scopes.includes("finance"));

  // Check if user also holds an own-student record (strictly gated by student_id entry mode!)
  const { data: ownStudent } = allowOwnStudent
    ? await db
        .from("students")
        .select("id, school_id, full_name, admission_no, status")
        .eq("profile_id", identity.profile.id)
        .maybeSingle()
    : { data: null };

  const eligibleStudents: Array<{ studentId: string; schoolId: string; fullName: string; admissionNo: string; relationship: string }> = [];
  if (ownStudent) {
    eligibleStudents.push({
      studentId: ownStudent.id,
      schoolId: ownStudent.school_id,
      fullName: ownStudent.full_name,
      admissionNo: ownStudent.admission_no,
      relationship: "self",
    });
  }
  for (const child of financeChildren) {
    if (!eligibleStudents.some((s) => s.studentId === child.studentId)) {
      eligibleStudents.push({
        studentId: child.studentId,
        schoolId: child.schoolId,
        fullName: child.fullName,
        admissionNo: child.admissionNo,
        relationship: child.relationship,
      });
    }
  }

  const parsedParam = parseChildSelectionFromSearchParams(request.nextUrl.searchParams, { allowWebAlias: true });
  if (!parsedParam.ok) {
    return privateJson(
      errorEnvelope({ code: parsedParam.code, message: parsedParam.message, requestId }),
      parsedParam.status,
      requestId,
      routeCtx
    );
  }
  const requestedId = parsedParam.studentId;

  const sel = resolveSubjectSelection({
    eligibleStudents,
    requestedStudentId: requestedId,
    allowAutoSingle: true,
  });

  if (!sel.ok) {
    return privateJson(
      errorEnvelope({
        code: "FORBIDDEN",
        message: "You do not have active fee-viewing access for the requested student.",
        requestId,
      }),
      403,
      requestId,
      routeCtx
    );
  }

  if (sel.status === "none") {
    return privateJson(
      {
        success: true,
        requestId,
        liveFinanceEnabled: isLiveFinanceEnabled(),
        requiresChildSelection: false,
        students: [],
        selectedStudentId: null,
        summary: null,
        invoices: [],
        claims: [],
        receipts: [],
      },
      200,
      requestId,
      routeCtx
    );
  }

  // P8-00.1: Multiple eligible children without explicit selection MUST require explicit choice!
  if (sel.status === "requires_selection") {
    return privateJson(
      {
        success: true,
        requestId,
        liveFinanceEnabled: isLiveFinanceEnabled(),
        requiresChildSelection: true,
        students: eligibleStudents.map((s) => ({
          studentId: s.studentId,
          fullName: s.fullName,
          admissionNo: s.admissionNo,
          relationship: s.relationship,
        })),
        selectedStudentId: null,
        summary: null,
        invoices: [],
        claims: [],
        receipts: [],
      },
      200,
      requestId,
      routeCtx
    );
  }

  const selected = sel.student!;

  // Look up debtor account scoped strictly to selected student & school (fail-closed post-check!)
  const { data: debtor, error: debtorErr } = await db
    .from("debtor_accounts")
    .select("id, school_id, student_id")
    .eq("school_id", selected.schoolId)
    .eq("student_id", selected.studentId)
    .maybeSingle();

  if (debtorErr) {
    return privateJson(
      errorEnvelope({ code: "QUERY_FAILED", message: "Unable to load fee balances right now. Please try again.", requestId }),
      503,
      requestId,
      routeCtx
    );
  }

  if (debtor && (debtor.school_id !== selected.schoolId || debtor.student_id !== selected.studentId)) {
    return privateJson(
      errorEnvelope({ code: "FORBIDDEN", message: "Fee account scope mismatch.", requestId }),
      403,
      requestId,
      routeCtx
    );
  }

  if (!debtor) {
    return privateJson(
      {
        success: true,
        requestId,
        liveFinanceEnabled: isLiveFinanceEnabled(),
        students: eligibleStudents,
        selectedStudentId: selected.studentId,
        summary: {
          dueNowPaise: 0,
          awaitingVerificationPaise: 0,
          confirmedPaidPaise: 0,
          creditAvailablePaise: 0,
        },
        invoices: [],
        claims: [],
        receipts: [],
      },
      200,
      requestId,
      routeCtx
    );
  }

  // Strictly verified single-student scope above; read ledger adjustment rows (credit usages & posted reversal
  // allocations — timestamps/amounts ONLY, never internal staff notes or IDs) server-side so guardian/student RLS
  // on `reversals` / `reversal_allocations` can never silently understate a pupil's balance after a bounce/reversal!
  const ledgerAdmin = createPhase3AdminClient();
  if (!ledgerAdmin) {
    return privateJson(
      errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Unable to reconcile fee ledger right now. Please try again.", requestId }),
      503,
      requestId,
      routeCtx
    );
  }
  const ledgerDb = asFinanceClient(ledgerAdmin);

  // P8-00.5: Stable paged fetches scoped strictly to authorised debtor & invoice IDs (no 1,000-row silent truncation!).
  const todayIso = getSchoolTodayIso();
  const [invRes, payRes, creditUsageRes, instrRes] = await Promise.all([
    fetchPagedRows<{
      id: string;
      school_id: string;
      debtor_id: string;
      billing_key: string;
      academic_year_id: string;
      due_date: string;
      total_paise: number;
      concession_paise: number;
      state: string;
      source_type: string;
      period_label: string | null;
      description: string | null;
    }>((from, to) =>
      ledgerDb
        .from("invoices")
        .select("id, school_id, debtor_id, billing_key, academic_year_id, due_date, total_paise, concession_paise, state, source_type, period_label, description")
        .eq("school_id", selected.schoolId)
        .eq("debtor_id", debtor.id)
        .order("due_date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchPagedRows<{
      id: string;
      school_id: string;
      debtor_id: string;
      mode: string;
      amount_paise: number;
      unapplied_credit_paise: number;
      settled_at: string | null;
      posted_at: string | null;
      reference_masked: string | null;
    }>((from, to) =>
      ledgerDb
        .from("payments")
        .select("id, school_id, debtor_id, mode, amount_paise, unapplied_credit_paise, settled_at, posted_at, reference_masked")
        .eq("school_id", selected.schoolId)
        .eq("debtor_id", debtor.id)
        .order("posted_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchPagedRows<{ usage_type: string; invoice_id: string | null; amount_paise: number }>((from, to) =>
      ledgerDb
        .from("debtor_credit_usages")
        .select("usage_type, invoice_id, amount_paise")
        .eq("school_id", selected.schoolId)
        .eq("debtor_id", debtor.id)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchPagedRows<{ id: string; instruction_ref: string; status: string; expires_at: string; amount_paise: number }>((from, to) =>
      ledgerDb
        .from("payment_instructions")
        .select("id, instruction_ref, status, expires_at, amount_paise")
        .eq("school_id", selected.schoolId)
        .eq("debtor_id", debtor.id)
        .order("id", { ascending: true })
        .range(from, to)
    ),
  ]);

  if (invRes.error || payRes.error || creditUsageRes.error || instrRes.error) {
    console.error("[me/invoices] base query failed", {
      requestId,
      invoices: invRes.error?.code ?? (invRes.error ? "ERR" : null),
      payments: payRes.error?.code ?? (payRes.error ? "ERR" : null),
      credits: creditUsageRes.error?.code ?? (creditUsageRes.error ? "ERR" : null),
      instructions: instrRes.error?.code ?? (instrRes.error ? "ERR" : null),
    });
    return privateJson(
      errorEnvelope({ code: "QUERY_FAILED", message: "Unable to load fee records right now. Please try again.", requestId }),
      503,
      requestId,
      routeCtx
    );
  }

  const invoicesRaw = invRes.rows;
  // Post-read invariant: verify every invoice & payment row strictly belongs to the verified school & debtor
  if (
    invoicesRaw.some((i) => i.school_id !== selected.schoolId || i.debtor_id !== debtor.id) ||
    payRes.rows.some((p) => p.school_id !== selected.schoolId || p.debtor_id !== debtor.id)
  ) {
    return privateJson(
      errorEnvelope({ code: "FORBIDDEN", message: "Ledger boundary validation failed.", requestId }),
      403,
      requestId,
      routeCtx
    );
  }
  const invoiceIds = invoicesRaw.map((i) => i.id);
  const paymentsRaw = payRes.rows;
  const paymentIds = paymentsRaw.map((p) => p.id);
  const instrIds = instrRes.rows.map((i) => i.id);

  const [linesRes, allocRes, revAllocRes, claimsRes, receiptsRes] = await Promise.all([
    invoiceIds.length > 0
      ? fetchByIdsPaged<{ id: string; invoice_id: string; fee_head: string; description: string | null; amount_paise: number }>(
          invoiceIds,
          (chunk, from, to) =>
            ledgerDb
              .from("invoice_lines")
              .select("id, invoice_id, fee_head, description, amount_paise")
              .eq("school_id", selected.schoolId)
              .in("invoice_id", chunk)
              .order("id", { ascending: true })
              .range(from, to)
        )
      : Promise.resolve({ rows: [] as Array<{ id: string; invoice_id: string; fee_head: string; description: string | null; amount_paise: number }>, error: null }),
    invoiceIds.length > 0
      ? fetchByIdsPaged<{ invoice_id: string; amount_paise: number; payment_id: string }>(invoiceIds, (chunk, from, to) =>
          ledgerDb
            .from("payment_allocations")
            .select("invoice_id, amount_paise, payment_id")
            .eq("school_id", selected.schoolId)
            .in("invoice_id", chunk)
            .order("id", { ascending: true })
            .range(from, to)
        )
      : Promise.resolve({ rows: [] as Array<{ invoice_id: string; amount_paise: number; payment_id: string }>, error: null }),
    invoiceIds.length > 0
      ? fetchByIdsPaged<{ invoice_id: string; amount_paise: number; reversals?: { posted_at: string | null } | Array<{ posted_at: string | null }> }>(
          invoiceIds,
          (chunk, from, to) =>
            ledgerDb
              .from("reversal_allocations")
              .select("invoice_id, amount_paise, reversals!inner(posted_at)")
              .eq("school_id", selected.schoolId)
              .in("invoice_id", chunk)
              .order("id", { ascending: true })
              .range(from, to)
        )
      : Promise.resolve({ rows: [] as Array<{ invoice_id: string; amount_paise: number; reversals?: { posted_at: string | null } | Array<{ posted_at: string | null }> }>, error: null }),
    instrIds.length > 0
      ? fetchByIdsPaged<Record<string, unknown>>(instrIds, (chunk, from, to) =>
          ledgerDb
            .from("payment_claims")
            .select("id, instruction_id, tracking_code, amount_paise, transfer_date, method, status, review_reason, clarification_note, created_at, version")
            .eq("school_id", selected.schoolId)
            .in("instruction_id", chunk)
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to)
        )
      : Promise.resolve({ rows: [] as Array<Record<string, unknown>>, error: null }),
    paymentIds.length > 0
      ? fetchByIdsPaged<Record<string, unknown>>(paymentIds, (chunk, from, to) =>
          ledgerDb
            .from("receipts")
            .select("id, payment_id, series, serial, issued_at, snapshot")
            .eq("school_id", selected.schoolId)
            .in("payment_id", chunk)
            .order("issued_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to)
        )
      : Promise.resolve({ rows: [] as Array<Record<string, unknown>>, error: null }),
  ]);

  if (linesRes.error || allocRes.error || revAllocRes.error || claimsRes.error || receiptsRes.error) {
    console.error("[me/invoices] detail query failed", {
      requestId,
      lines: linesRes.error?.code ?? (linesRes.error ? "ERR" : null),
      allocations: allocRes.error?.code ?? (allocRes.error ? "ERR" : null),
      reversals: revAllocRes.error?.code ?? (revAllocRes.error ? "ERR" : null),
      claims: claimsRes.error?.code ?? (claimsRes.error ? "ERR" : null),
      receipts: receiptsRes.error?.code ?? (receiptsRes.error ? "ERR" : null),
    });
    return privateJson(
      errorEnvelope({ code: "QUERY_FAILED", message: "Unable to load claims or receipts right now. Please try again.", requestId }),
      503,
      requestId,
      routeCtx
    );
  }

  const linesByInvoice = new Map<string, Array<{ id: string; fee_head: string; description: string | null; amount_paise: number }>>();
  for (const line of linesRes.rows) {
    const bucket = linesByInvoice.get(line.invoice_id) ?? [];
    bucket.push({ id: line.id, fee_head: line.fee_head, description: line.description, amount_paise: line.amount_paise });
    linesByInvoice.set(line.invoice_id, bucket);
  }

  const normalizedRevAllocs = revAllocRes.rows.map((ra) => ({
    invoice_id: ra.invoice_id,
    amount_paise: ra.amount_paise,
    reversal_posted_at: Array.isArray(ra.reversals) ? ra.reversals[0]?.posted_at ?? null : ra.reversals?.posted_at ?? null,
  }));

  const ledger = computeAuthoritativeInvoiceLedger({
    invoices: invoicesRaw,
    allocations: allocRes.rows,
    creditUsages: creditUsageRes.rows,
    reversalAllocations: normalizedRevAllocs,
    payments: paymentsRaw,
    pendingClaims: claimsRes.rows as Array<{ status: string; amount_paise: number }>,
  });

  const ledgerByInv = new Map(ledger.invoices.map((li) => [li.id, li]));

  const invoices = invoicesRaw.map((inv: {
    id: string;
    billing_key: string;
    due_date: string;
    total_paise: number;
    concession_paise: number;
    state: string;
    source_type: string;
    period_label: string | null;
    description: string | null;
  }) => {
    const li = ledgerByInv.get(inv.id);
    const netCharge = li?.effectiveChargePaise ?? Math.max(0, Number(inv.total_paise) - Number(inv.concession_paise ?? 0));
    const netPaid = li?.netPaidPaise ?? 0;
    const balance = li?.balancePaise ?? 0;
    return {
      id: inv.id,
      billingKey: inv.billing_key,
      periodLabel: inv.period_label,
      description: inv.description,
      sourceType: inv.source_type,
      dueDate: inv.due_date,
      totalPaise: Number(inv.total_paise),
      concessionPaise: Number(inv.concession_paise ?? 0),
      netChargePaise: netCharge,
      netPaidPaise: netPaid,
      balancePaise: balance,
      state: inv.state,
      overdue: inv.state !== "void" && balance > 0 && inv.due_date < todayIso,
      ageingBucket: inv.state !== "void" && balance > 0 ? computeAgeingBucket(inv.due_date, todayIso) : "current",
      lines: linesByInvoice.get(inv.id) ?? [],
    };
  });

  const dueNowPaise = ledger.positiveDuesPaise ?? 0;
  const awaitingVerificationPaise = ledger.pendingClaimsExcludedPaise ?? 0;
  const confirmedPaidPaise = paymentsRaw.reduce((acc: number, p: { amount_paise: number }) => acc + Number(p.amount_paise ?? 0), 0);
  const creditAvailablePaise = ledger.unappliedCreditsPaise ?? 0;

  return privateJson(
    {
      success: true,
      requestId,
      liveFinanceEnabled: isLiveFinanceEnabled(),
      asOfDateIst: todayIso,
      students: eligibleStudents,
      selectedStudentId: selected.studentId,
      debtorId: debtor.id,
      summary: {
        dueNowPaise,
        awaitingVerificationPaise,
        confirmedPaidPaise,
        creditAvailablePaise,
      },
      invoices,
      claims: claimsRes.rows,
      receipts: receiptsRes.rows.map((r: unknown) => {
        const rr = r as { id: string; series: string; serial: number; issued_at: string; snapshot: Record<string, unknown> };
        return {
          id: rr.id,
          series: rr.series,
          serial: rr.serial,
          receiptNumber: (rr.snapshot?.receiptNumber as string) || `${rr.series}-${String(rr.serial).padStart(6, "0")}`,
          issuedAt: rr.issued_at,
          amountPaise: Number(rr.snapshot?.amountPaise ?? 0),
          mode: String(rr.snapshot?.mode ?? "bank_transfer"),
          maskedRef: String(rr.snapshot?.maskedRef ?? ""),
        };
      }),
    },
    200,
    requestId,
    routeCtx
  );
}
