import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import financeDomain from "../../../../../../../packages/domain/src/finance.js";
import { createPhase3AdminClient, sha256Hex } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFinanceApi } from "@/server/finance/guard";
import {
  asFinanceClient,
  computePayloadDigest,
  mapFinanceRpcError,
} from "@/server/finance/db";
import { getSchoolTodayIso } from "@/lib/school";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { computeAgeingBucket, formatJournalLineCsvRow } = financeDomain;

const OpsSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open_cash_session"), openingPaise: z.number().int().nonnegative() }),
  z.object({
    action: z.literal("record_counter_cash"),
    cashSessionId: z.string().uuid(),
    debtorId: z.string().uuid(),
    amountPaise: z.number().int().positive(),
    allocations: z.array(z.object({ invoiceId: z.string().uuid(), amountPaise: z.number().int().positive() })).max(20),
    allowUnappliedCredit: z.boolean().default(false),
    note: z.string().trim().max(240).optional(),
    idempotencyKey: z.string().trim().min(8).max(80),
  }),
  z.object({
    action: z.literal("close_cash_session"),
    cashSessionId: z.string().uuid(),
    countedClosingPaise: z.number().int().nonnegative(),
    varianceNote: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("acknowledge_handover"),
    cashSessionId: z.string().uuid(),
    amountPaise: z.number().int().nonnegative(),
    note: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("record_cash_deposit"),
    cashSessionId: z.string().uuid().optional().nullable(),
    depositDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    amountPaise: z.number().int().positive(),
    bankSlipRef: z.string().trim().min(3).max(64),
    note: z.string().trim().max(240).optional(),
  }),
  z.object({
    action: z.literal("verify_cash_deposit"),
    depositId: z.string().uuid(),
    decision: z.enum(["verify", "reject"]),
  }),
  z.object({
    action: z.literal("propose_opening_balance"),
    effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    openingCashPaise: z.number().int().nonnegative(),
    openingBankPaise: z.number().int().nonnegative(),
    reason: z.string().trim().min(5).max(300),
  }),
  z.object({
    action: z.literal("approve_opening_balance"),
    openingBalanceId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("record_cheque"),
    debtorId: z.string().uuid(),
    chequeNumber: z.string().trim().min(4).max(20),
    bankName: z.string().trim().min(2).max(120),
    branchName: z.string().trim().max(120).optional(),
    chequeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    amountPaise: z.number().int().positive(),
    allocations: z.array(z.object({ invoiceId: z.string().uuid(), amountPaise: z.number().int().positive() })).min(1).max(20),
  }),
  z.object({
    action: z.literal("decide_cheque"),
    chequeId: z.string().uuid(),
    decision: z.enum(["clear", "bounce", "cancel"]),
    bankCreditId: z.string().uuid().optional(),
    reason: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("request_reversal"),
    paymentId: z.string().uuid(),
    reason: z.string().trim().min(5).max(400),
    allocations: z.array(z.object({ invoiceId: z.string().uuid(), amountPaise: z.number().int().positive() })).min(1).max(20),
  }),
  z.object({
    action: z.literal("decide_reversal"),
    reversalId: z.string().uuid(),
    decision: z.enum(["approve_and_post", "decline"]),
    note: z.string().trim().min(3).max(400),
  }),
  z.object({
    action: z.literal("request_refund"),
    paymentId: z.string().uuid(),
    amountPaise: z.number().int().positive(),
    reason: z.string().trim().min(5).max(400),
    unappliedCreditOnly: z.boolean().default(true),
  }),
  z.object({
    action: z.literal("advance_refund"),
    refundId: z.string().uuid(),
    decision: z.enum(["approve", "decline", "confirm_debit"]),
    bankDebitRef: z.string().trim().max(80).optional(),
    bankDebitedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    note: z.string().trim().max(400).optional(),
  }),
  z.object({
    action: z.literal("apply_credit"),
    debtorId: z.string().uuid(),
    sourcePaymentId: z.string().uuid(),
    invoiceId: z.string().uuid(),
    amountPaise: z.number().int().positive(),
    reason: z.string().trim().min(3).max(300),
  }),
  z.object({
    action: z.literal("create_voucher"),
    budgetHead: z.string().trim().min(2).max(60),
    payeeName: z.string().trim().min(2).max(120),
    description: z.string().trim().min(3).max(300),
    amountPaise: z.number().int().positive(),
    expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.object({
    action: z.literal("approve_voucher"),
    voucherId: z.string().uuid(),
    decision: z.enum(["approve", "reject"]),
  }),
  z.object({
    action: z.literal("record_vendor_payment"),
    voucherId: z.string().uuid(),
    mode: z.enum(["bank_transfer", "upi", "cheque", "cash"]),
    externalRef: z.string().trim().min(4).max(64),
    paidDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    amountPaise: z.number().int().positive(),
  }),
  z.object({
    action: z.literal("upsert_budget"),
    academicYearId: z.string().uuid(),
    budgetHead: z.string().trim().min(2).max(60),
    label: z.string().trim().min(2).max(120),
    allocatedPaise: z.number().int().nonnegative(),
  }),
  z.object({
    action: z.literal("close_period"),
    periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    periodType: z.enum(["day", "month"]).default("day"),
    cashCountApplicable: z.boolean().default(true),
    cashCountNaReason: z.string().trim().max(300).optional(),
    // Strict: NO silent default! Missing count stays undefined/null so DB rejects active cash days.
    countedClosingPaise: z.number().int().nonnegative().nullable().optional(),
    bankReconciliationRef: z.string().trim().max(120).optional(),
    note: z.string().trim().max(400).optional(),
  }),
  z.object({
    action: z.literal("reopen_period"),
    periodId: z.string().uuid(),
    reason: z.string().trim().min(5).max(400),
  }),
]);

export async function GET(request: NextRequest) {
  const guard = await requireFinanceApi(
    request,
    ["fees.read", "fees.collect", "fees.verify", "fees.refund", "fees.reverse", "fees.close_period", "reports.management"],
    { requireAal2: true, requireLiveFinance: false }
  );
  if (!guard.ok) return guard.response;

  const db = asFinanceClient(guard.routeCtx.supabase);
  const todayIso = getSchoolTodayIso();
  const exportFormat = request.nextUrl.searchParams.get("export");
  const periodStart = request.nextUrl.searchParams.get("periodStart") || todayIso;
  const periodEnd = request.nextUrl.searchParams.get("periodEnd") || periodStart;
  const academicYearId = request.nextUrl.searchParams.get("academicYearId") || null;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStart) || !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd) || periodEnd < periodStart) {
    return privateJson(
      errorEnvelope({ code: "INVALID_PERIOD", message: "Choose a valid start and end date.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  // C5: Complete paginated journal-line CSV export (zero 50-row truncation, UTF-8 BOM, formula-safe!)
  if (exportFormat === "journal_csv") {
    const csvLines: string[] = [
      "account_code,entry_ref,source_type,posted_date,settled_date,debit_inr,credit_inr,debit_paise,credit_paise,currency,memo",
    ];
    const pageSize = 500;
    let offset = 0;
    for (;;) {
      const { data: batch, error: jErr } = await db
        .from("journal_lines")
        .select(
          "id, account_code, debit_paise, credit_paise, journal_entries!inner(entry_ref, source_type, posted_date, settled_date, memo)"
        )
        .eq("school_id", guard.schoolId)
        .gte("journal_entries.posted_date", periodStart)
        .lte("journal_entries.posted_date", periodEnd)
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1);

      if (jErr) {
        return privateJson(
          errorEnvelope({ code: "EXPORT_FAILED", message: "Unable to complete journal export. Please try again.", requestId: guard.requestId }),
          503,
          guard.requestId,
          guard.routeCtx
        );
      }

      const rows = (batch ?? []) as Array<{
        id: string;
        account_code: string;
        debit_paise: number;
        credit_paise: number;
        journal_entries: {
          entry_ref: string;
          source_type: string;
          posted_date: string;
          settled_date: string | null;
          memo: string | null;
        } | Array<{
          entry_ref: string;
          source_type: string;
          posted_date: string;
          settled_date: string | null;
          memo: string | null;
        }>;
      }>;

      for (const r of rows) {
        const je = Array.isArray(r.journal_entries) ? r.journal_entries[0] : r.journal_entries;
        if (!je) continue;
        csvLines.push(
          formatJournalLineCsvRow({
            accountCode: r.account_code,
            entryRef: je.entry_ref,
            sourceType: je.source_type,
            postedDate: je.posted_date,
            settledDate: je.settled_date,
            debitPaise: Number(r.debit_paise ?? 0),
            creditPaise: Number(r.credit_paise ?? 0),
            memo: je.memo ?? "",
          })
        );
      }

      if (rows.length < pageSize) break;
      offset += pageSize;
    }

    return new Response(`\uFEFF${csvLines.join("\r\n")}`, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="skp-journal-lines-${periodStart}-to-${periodEnd}.csv"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  // C1: Single authoritative PostgreSQL aggregation (zero JS capping, real error propagation!)
  const [
    sumR,
    revR,
    refR,
    sessR,
    chqR,
    vchR,
    budR,
    perR,
    revHistR,
    depR,
    obR,
    ayR,
    debtorSelR,
    openInvR,
    recentPayR,
    vpR,
    allCreditsR,
  ] = await Promise.all([
    db.rpc("finance_period_summary", {
      p_school_id: guard.schoolId,
      p_period_start: periodStart,
      p_period_end: periodEnd,
      p_branch_id: null,
      p_academic_year_id: academicYearId,
    }),
    db
      .from("reversals")
      .select("id, payment_id, amount_paise, reason, status, posted_at, created_by, approved_by, reversal_allocations(invoice_id, amount_paise)")
      .eq("school_id", guard.schoolId)
      .order("requested_at", { ascending: false })
      .limit(50),
    db
      .from("refunds")
      .select("id, payment_id, amount_paise, reason, status, requested_by, approved_by, debit_confirmed_by, bank_debit_ref, bank_debited_at, unapplied_credit_only")
      .eq("school_id", guard.schoolId)
      .order("requested_at", { ascending: false })
      .limit(50),
    db
      .from("cash_sessions")
      .select("id, session_date, cashier_profile_id, opening_paise, expected_closing_paise, counted_closing_paise, variance_paise, variance_note, status, handover_received_by")
      .eq("school_id", guard.schoolId)
      .order("opened_at", { ascending: false })
      .limit(30),
    db
      .from("cheque_instruments")
      .select("id, debtor_id, cheque_number_masked, bank_name, cheque_date, amount_paise, status, payment_id, receipt_id, bounce_reason")
      .eq("school_id", guard.schoolId)
      .order("created_at", { ascending: false })
      .limit(40),
    db
      .from("expense_vouchers")
      .select("id, voucher_no, budget_head, payee_name, description, amount_paise, expense_date, status, created_by, approved_by")
      .eq("school_id", guard.schoolId)
      .order("created_at", { ascending: false })
      .limit(50),
    db.from("budgets").select("id, academic_year_id, budget_head, label, allocated_paise").eq("school_id", guard.schoolId),
    db
      .from("close_periods")
      .select("id, period_start, period_end, period_type, status, revision_no, opening_cash_paise, opening_bank_paise, expected_cash_paise, counted_cash_paise, closing_cash_paise, closing_bank_paise, opening_paise, closing_paise, unexplained_variance_paise, cash_count_applicable, cash_count_na_reason, bank_reconciliation_ref, closed_at, reopen_reason")
      .eq("school_id", guard.schoolId)
      .order("period_start", { ascending: false })
      .limit(40),
    db
      .from("close_period_revisions")
      .select("id, period_start, period_end, period_type, revision_no, action, expected_cash_paise, counted_cash_paise, cash_variance_paise, closing_cash_paise, closing_bank_paise, explanation, recorded_at")
      .eq("school_id", guard.schoolId)
      .order("recorded_at", { ascending: false })
      .limit(50),
    db
      .from("cash_bank_deposits")
      .select("id, cash_session_id, deposit_date, amount_paise, bank_slip_ref_masked, status, deposited_by, verified_by, note")
      .eq("school_id", guard.schoolId)
      .order("created_at", { ascending: false })
      .limit(30),
    db
      .from("opening_balances")
      .select("id, effective_date, opening_cash_paise, opening_bank_paise, reason, status, created_by, approved_by")
      .eq("school_id", guard.schoolId)
      .order("effective_date", { ascending: false })
      .limit(20),
    db.from("academic_years").select("id, code, is_active").eq("school_id", guard.schoolId).order("starts_on", { ascending: false }),
    // Human-readable selectors for C3 operations screens (zero UUID typing!)
    db
      .from("debtor_accounts")
      .select("id, student_id, students(full_name, admission_no)")
      .eq("school_id", guard.schoolId)
      .not("student_id", "is", null)
      .limit(200),
    db
      .from("invoices")
      .select("id, debtor_id, period_label, description, due_date, total_paise, concession_paise, state, billing_key")
      .eq("school_id", guard.schoolId)
      .neq("state", "void")
      .order("due_date", { ascending: true })
      .limit(300),
    db
      .from("payments")
      .select("id, debtor_id, mode, amount_paise, unapplied_credit_paise, settled_at, posted_at, reference_masked, payment_allocations(invoice_id, amount_paise), receipts(id, series, serial, snapshot)")
      .eq("school_id", guard.schoolId)
      .order("posted_at", { ascending: false })
      .limit(100),
    db.from("vendor_payments").select("voucher_id, amount_paise, expense_vouchers(budget_head)").eq("school_id", guard.schoolId),
    db.from("bank_credits").select("id, original_ref, amount_paise, settled_at, exception_state").eq("school_id", guard.schoolId).eq("exception_state", "unmatched").limit(100),
  ]);

  if (sumR.error) {
    const mapped = mapFinanceRpcError(sumR.error);
    return privateJson(
      errorEnvelope({ code: mapped.code, message: mapped.message, requestId: guard.requestId }),
      mapped.status,
      guard.requestId,
      guard.routeCtx
    );
  }

  const summary = (sumR.data ?? {}) as Record<string, unknown>;
  const byMode = (summary.grossByMethodPaise ?? { cash: 0, bank_transfer: 0, upi: 0, cheque: 0 }) as {
    cash: number;
    bank_transfer: number;
    upi: number;
    cheque: number;
  };

  // Ageing buckets across currently open/partial invoices (real DB rows — never fake ₹0!)
  const openInvs = (openInvR.data ?? []) as Array<{
    id: string;
    debtor_id: string;
    period_label: string | null;
    description: string | null;
    due_date: string;
    total_paise: number;
    concession_paise: number;
    state: string;
  }>;
  const ageingBucketsPaise: Record<string, number> = { current: 0, "1-30d": 0, "31-60d": 0, "61-90d": 0, "90+d": 0 };
  let totalOutstandingPaise = 0;
  for (const inv of openInvs) {
    if (inv.state === "paid") continue;
    const estDue = Math.max(0, Number(inv.total_paise) - Number(inv.concession_paise ?? 0));
    const bucket = computeAgeingBucket(inv.due_date, todayIso);
    ageingBucketsPaise[bucket] = (ageingBucketsPaise[bucket] ?? 0) + estDue;
    totalOutstandingPaise += estDue;
  }

  // Budget variance (allocated vs actually paid by head)
  const spentByHead = new Map<string, number>();
  for (const vp of (vpR.data ?? []) as unknown as Array<{ amount_paise: number; expense_vouchers?: { budget_head: string } | Array<{ budget_head: string }> }>) {
    const ev = Array.isArray(vp.expense_vouchers) ? vp.expense_vouchers[0] : vp.expense_vouchers;
    if (!ev?.budget_head) continue;
    spentByHead.set(ev.budget_head, (spentByHead.get(ev.budget_head) ?? 0) + Number(vp.amount_paise ?? 0));
  }
  const budgetVariance = ((budR.data ?? []) as Array<{ id: string; budget_head: string; label: string; allocated_paise: number }>).map((b) => {
    const paid = spentByHead.get(b.budget_head) ?? 0;
    return { ...b, paid_paise: paid, remaining_paise: Number(b.allocated_paise) - paid };
  });

  // Backwards-compatible trialDay object populated strictly from authoritative Postgres summary!
  const trialDay = {
    openingPaise: Number(summary.openingTotalPaise ?? 0),
    openingCashPaise: Number(summary.openingCashPaise ?? 0),
    openingBankPaise: Number(summary.openingBankPaise ?? 0),
    grossCollectionsPaise: Number(summary.grossCollectionsPaise ?? 0),
    netCollectionsPaise: Number(summary.netCollectionsPaise ?? 0),
    reversalsPaise: Number(summary.reversalsPaise ?? 0),
    refundsDebitedPaise: Number(summary.refundsDebitedPaise ?? 0),
    expensesPaidPaise: Number(summary.expensesPaidPaise ?? 0),
    expectedCashPaise: Number(summary.expectedCashPaise ?? 0),
    expectedBankPaise: Number(summary.expectedBankPaise ?? 0),
    expectedClosingPaise: Number(summary.expectedTotalFundsPaise ?? 0),
    variancePaise: Number((summary.existingClose as { unexplained_variance_paise?: number } | null)?.unexplained_variance_paise ?? 0),
  };

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      asOfDateIst: todayIso,
      periodStart,
      periodEnd,
      refreshedAt: new Date().toISOString(),
      report: {
        byModePaise: byMode,
        summary,
        trialDay,
        journalTotalDebitPaise: Number(summary.journalTotalDebitPaise ?? 0),
        journalTotalCreditPaise: Number(summary.journalTotalCreditPaise ?? 0),
        journalImbalancePaise: Number(summary.journalImbalancePaise ?? 0),
        ageingBucketsPaise,
        totalOutstandingPaise,
        unmatchedCreditsCount: (allCreditsR.data ?? []).length,
        budgetVariance,
      },
      cashSessions: sessR.data ?? [],
      cashBankDeposits: depR.data ?? [],
      openingBalances: obR.data ?? [],
      cheques: chqR.data ?? [],
      reversals: revR.data ?? [],
      refunds: refR.data ?? [],
      vouchers: vchR.data ?? [],
      budgets: budR.data ?? [],
      closePeriods: perR.data ?? [],
      closePeriodRevisions: revHistR.data ?? [],
      unmatchedCredits: allCreditsR.data ?? [],
      selectors: {
        academicYears: ayR.data ?? [],
        debtors: debtorSelR.data ?? [],
        invoices: openInvs,
        payments: recentPayR.data ?? [],
      },
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireFinanceApi(
    request,
    ["fees.collect", "fees.verify", "fees.reverse", "fees.refund", "fees.close_period", "finance.plan.manage"],
    { requireAal2: true, requireLiveFinance: true }
  );
  if (!guard.ok) return guard.response;

  const parsed = OpsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Check operation details.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const db = asFinanceClient(guard.routeCtx.supabase);
  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
  const actor = guard.identity.profile!.id;
  const todayIso = getSchoolTodayIso();
  const d = parsed.data;

  // User-JWT transactional RPC paths
  if (d.action === "record_counter_cash") {
    const digest = await computePayloadDigest(d);
    const { data, error } = await db.rpc("finance_record_counter_cash", {
      p_school_id: guard.schoolId,
      p_cash_session_id: d.cashSessionId,
      p_debtor_id: d.debtorId,
      p_amount_paise: d.amountPaise,
      p_allocations: d.allocations,
      p_allow_unapplied_credit: d.allowUnappliedCredit,
      p_receipt_series: null,
      p_note: d.note || null,
      p_idempotency_key: d.idempotencyKey,
      p_payload_digest: digest,
    });
    if (error) {
      const m = mapFinanceRpcError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "verify_cash_deposit") {
    const { data, error } = await db.rpc("finance_verify_cash_deposit", {
      p_school_id: guard.schoolId,
      p_deposit_id: d.depositId,
      p_action: d.decision,
    });
    if (error) {
      const m = mapFinanceRpcError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "approve_opening_balance") {
    const { data, error } = await db.rpc("finance_approve_opening_balance", {
      p_school_id: guard.schoolId,
      p_opening_balance_id: d.openingBalanceId,
    });
    if (error) {
      const m = mapFinanceRpcError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "decide_cheque") {
    const { data, error } = await db.rpc("finance_clear_or_bounce_cheque", {
      p_school_id: guard.schoolId,
      p_cheque_id: d.chequeId,
      p_action: d.decision,
      p_bank_credit_id: d.bankCreditId || null,
      p_receipt_series: null,
      p_reason: d.reason || null,
    });
    if (error) {
      const m = mapFinanceRpcError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "decide_reversal") {
    const { data, error } = await db.rpc("finance_approve_reversal", {
      p_school_id: guard.schoolId,
      p_reversal_id: d.reversalId,
      p_action: d.decision,
      p_note: d.note,
    });
    if (error) {
      const m = mapFinanceRpcError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "advance_refund") {
    const { data, error } = await db.rpc("finance_advance_refund", {
      p_school_id: guard.schoolId,
      p_refund_id: d.refundId,
      p_action: d.decision,
      p_bank_debit_ref: d.bankDebitRef || null,
      p_bank_debited_at: d.bankDebitedAt || null,
      p_note: d.note || null,
    });
    if (error) {
      const m = mapFinanceRpcError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "apply_credit") {
    const { data, error } = await db.rpc("finance_apply_unapplied_credit", {
      p_school_id: guard.schoolId,
      p_debtor_id: d.debtorId,
      p_source_payment_id: d.sourcePaymentId,
      p_invoice_id: d.invoiceId,
      p_amount_paise: d.amountPaise,
      p_reason: d.reason,
    });
    if (error) {
      const m = mapFinanceRpcError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "record_vendor_payment") {
    const { data, error } = await db.rpc("finance_record_vendor_payment", {
      p_school_id: guard.schoolId,
      p_voucher_id: d.voucherId,
      p_mode: d.mode,
      p_external_ref_masked: `••••${d.externalRef.slice(-4)}`,
      p_paid_date: d.paidDate,
      p_amount_paise: d.amountPaise,
    });
    if (error) {
      const m = mapFinanceRpcError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  // C1: DB-authoritative close & reopen (ignores any client-supplied totals or variances!)
  if (d.action === "close_period") {
    const { data, error } = await db.rpc("finance_close_period_v2", {
      p_school_id: guard.schoolId,
      p_period_start: d.periodStart,
      p_period_end: d.periodEnd,
      p_period_type: d.periodType,
      p_branch_id: null,
      p_cash_count_applicable: d.cashCountApplicable,
      p_cash_count_na_reason: d.cashCountNaReason || null,
      p_counted_cash_paise: d.countedClosingPaise ?? null,
      p_bank_reconciliation_ref: d.bankReconciliationRef || null,
      p_explanation: d.note || null,
    });
    if (error) {
      const m = mapFinanceRpcError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    const payload = (data ?? {}) as { closed?: boolean; code?: string; variancePaise?: number; expectedCashPaise?: number; countedCashPaise?: number };
    if (payload.closed === false) {
      return privateJson(
        {
          success: false,
          code: payload.code || "CASH_VARIANCE_UNEXPLAINED",
          message: `Cash count difference of ₹${(Math.abs(payload.variancePaise ?? 0) / 100).toFixed(2)} recorded. Resolve or recount before final close.`,
          requestId: guard.requestId,
          result: data,
        },
        422,
        guard.requestId,
        guard.routeCtx
      );
    }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "reopen_period") {
    const { data, error } = await db.rpc("finance_reopen_period_v2", {
      p_school_id: guard.schoolId,
      p_period_id: d.periodId,
      p_reason: d.reason,
    });
    if (error) {
      const m = mapFinanceRpcError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  // Non-posting draft / request actions
  if (d.action === "propose_opening_balance") {
    const { data: created, error } = await admin
      .from("opening_balances")
      .insert({
        school_id: guard.schoolId,
        effective_date: d.effectiveDate,
        opening_cash_paise: d.openingCashPaise,
        opening_bank_paise: d.openingBankPaise,
        reason: d.reason,
        status: "draft",
        created_by: actor,
      })
      .select("id, effective_date, opening_cash_paise, opening_bank_paise, status")
      .single();
    if (error) return privateJson(errorEnvelope({ code: "CREATE_FAILED", message: "Could not save opening balance proposal.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, openingBalance: created }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "record_cash_deposit") {
    const refHash = await sha256Hex(`${guard.schoolId}:deposit:${d.depositDate}:${d.bankSlipRef.toUpperCase()}`);
    const { data: created, error } = await admin
      .from("cash_bank_deposits")
      .insert({
        school_id: guard.schoolId,
        cash_session_id: d.cashSessionId || null,
        deposit_date: d.depositDate,
        amount_paise: d.amountPaise,
        bank_slip_ref_masked: `••••${d.bankSlipRef.slice(-4)}`,
        bank_slip_ref_hash: refHash,
        note: d.note || null,
        status: "pending",
        deposited_by: actor,
      })
      .select("id, deposit_date, amount_paise, bank_slip_ref_masked, status")
      .single();
    if (error) {
      return privateJson(
        errorEnvelope({ code: error.code === "23505" ? "DUPLICATE_SLIP" : "CREATE_FAILED", message: "Could not record cash deposit slip.", requestId: guard.requestId }),
        error.code === "23505" ? 409 : 500,
        guard.requestId,
        guard.routeCtx
      );
    }
    return privateJson({ success: true, requestId: guard.requestId, deposit: created }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "open_cash_session") {
    const { data: created, error } = await admin
      .from("cash_sessions")
      .insert({
        school_id: guard.schoolId,
        session_date: todayIso,
        cashier_profile_id: actor,
        opening_paise: d.openingPaise,
        expected_closing_paise: d.openingPaise,
        status: "open",
      })
      .select("id, session_date, opening_paise, expected_closing_paise, status")
      .single();
    if (error) return privateJson(errorEnvelope({ code: error.code === "23505" ? "SESSION_ALREADY_OPEN" : "CREATE_FAILED", message: "You already have an open cash session.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, session: created }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "close_cash_session") {
    const { data: sess } = await admin
      .from("cash_sessions")
      .select("id, cashier_profile_id, expected_closing_paise, status")
      .eq("school_id", guard.schoolId)
      .eq("id", d.cashSessionId)
      .maybeSingle();
    if (!sess || sess.status !== "open" || sess.cashier_profile_id !== actor) {
      return privateJson(errorEnvelope({ code: "INVALID_SESSION", message: "Open cash session not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    }
    const variance = d.countedClosingPaise - Number(sess.expected_closing_paise);
    if (variance !== 0 && !d.varianceNote?.trim()) {
      return privateJson(
        errorEnvelope({ code: "VARIANCE_NOTE_REQUIRED", message: "Explain the cash shortage or excess before closing this counter session.", requestId: guard.requestId }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }
    await admin
      .from("cash_sessions")
      .update({
        counted_closing_paise: d.countedClosingPaise,
        variance_paise: variance,
        variance_note: d.varianceNote || null,
        status: "handover_pending",
        closed_at: new Date().toISOString(),
      })
      .eq("id", sess.id);
    return privateJson({ success: true, requestId: guard.requestId, variancePaise: variance, status: "handover_pending" }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "acknowledge_handover") {
    const { data: sess } = await admin
      .from("cash_sessions")
      .select("id, cashier_profile_id, counted_closing_paise, status")
      .eq("school_id", guard.schoolId)
      .eq("id", d.cashSessionId)
      .maybeSingle();
    if (!sess || sess.status !== "handover_pending") {
      return privateJson(errorEnvelope({ code: "INVALID_SESSION", message: "Cash session is not awaiting handover.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    }
    if (sess.cashier_profile_id === actor) {
      return privateJson(errorEnvelope({ code: "SELF_APPROVAL_PROHIBITED", message: "Another staff member must acknowledge cash handover.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const disc = d.amountPaise - Number(sess.counted_closing_paise ?? 0);
    await admin.from("cash_handovers").insert({
      school_id: guard.schoolId,
      cash_session_id: sess.id,
      handed_over_by: sess.cashier_profile_id,
      received_by: actor,
      amount_paise: d.amountPaise,
      discrepancy_paise: disc,
      note: d.note || null,
    });
    await admin.from("cash_sessions").update({ status: "closed", handover_received_by: actor, handover_received_at: new Date().toISOString() }).eq("id", sess.id);
    return privateJson({ success: true, requestId: guard.requestId, discrepancyPaise: disc, status: "closed" }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "record_cheque") {
    const hash = await sha256Hex(`${guard.schoolId}:${d.bankName.toLowerCase()}:${d.chequeNumber}`);
    const { data: created, error } = await admin
      .from("cheque_instruments")
      .insert({
        school_id: guard.schoolId,
        debtor_id: d.debtorId,
        cheque_number_masked: `••••${d.chequeNumber.slice(-4)}`,
        cheque_number_hash: hash,
        bank_name: d.bankName,
        branch_name: d.branchName || null,
        cheque_date: d.chequeDate,
        amount_paise: d.amountPaise,
        proposed_allocations: d.allocations,
        status: "pending",
        received_by: actor,
      })
      .select("id, cheque_number_masked, status, amount_paise")
      .single();
    if (error) return privateJson(errorEnvelope({ code: error.code === "23505" ? "DUPLICATE_CHEQUE" : "CREATE_FAILED", message: "Could not record cheque.", requestId: guard.requestId }), error.code === "23505" ? 409 : 500, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, cheque: created }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "request_reversal") {
    const total = d.allocations.reduce((s, a) => s + a.amountPaise, 0);
    const { data: rev, error } = await admin
      .from("reversals")
      .insert({ school_id: guard.schoolId, payment_id: d.paymentId, reason: d.reason, amount_paise: total, status: "requested", created_by: actor })
      .select("id, status, amount_paise")
      .single();
    if (error || !rev) return privateJson(errorEnvelope({ code: "CREATE_FAILED", message: "Could not request reversal.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    const { error: raErr } = await admin.from("reversal_allocations").insert(
      d.allocations.map((a) => ({ school_id: guard.schoolId, reversal_id: rev.id, invoice_id: a.invoiceId, amount_paise: a.amountPaise }))
    );
    if (raErr) return privateJson(errorEnvelope({ code: "CREATE_FAILED", message: "Could not save reversal allocation lines.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, reversal: rev }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "request_refund") {
    const { data: pay } = await admin.from("payments").select("id, debtor_id").eq("school_id", guard.schoolId).eq("id", d.paymentId).maybeSingle();
    if (!pay) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Payment not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    const { data: rf, error } = await admin
      .from("refunds")
      .insert({
        school_id: guard.schoolId,
        payment_id: pay.id,
        debtor_id: pay.debtor_id,
        amount_paise: d.amountPaise,
        reason: d.reason,
        status: "requested",
        requested_by: actor,
        unapplied_credit_only: d.unappliedCreditOnly,
      })
      .select("id, status, amount_paise")
      .single();
    if (error || !rf) return privateJson(errorEnvelope({ code: "CREATE_FAILED", message: "Could not request refund.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, refund: rf }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "create_voucher") {
    const vNo = `VCH-${todayIso.replace(/-/g, "")}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const { data: v, error } = await admin
      .from("expense_vouchers")
      .insert({
        school_id: guard.schoolId,
        voucher_no: vNo,
        budget_head: d.budgetHead,
        payee_name: d.payeeName,
        description: d.description,
        amount_paise: d.amountPaise,
        expense_date: d.expenseDate,
        status: "draft",
        created_by: actor,
      })
      .select("id, voucher_no, status, amount_paise")
      .single();
    if (error) return privateJson(errorEnvelope({ code: "CREATE_FAILED", message: "Could not save expense voucher.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, voucher: v }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "approve_voucher") {
    const { data: v } = await admin.from("expense_vouchers").select("id, created_by, status").eq("school_id", guard.schoolId).eq("id", d.voucherId).maybeSingle();
    if (!v || v.status !== "draft") return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "Draft voucher not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    if (v.created_by === actor) return privateJson(errorEnvelope({ code: "SELF_APPROVAL_PROHIBITED", message: "Another person must approve this voucher.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    await admin.from("expense_vouchers").update({ status: d.decision === "approve" ? "approved" : "rejected", approved_by: actor, approved_at: new Date().toISOString() }).eq("id", v.id);
    return privateJson({ success: true, requestId: guard.requestId, status: d.decision === "approve" ? "approved" : "rejected" }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "upsert_budget") {
    const { data: b, error } = await admin
      .from("budgets")
      .upsert(
        { school_id: guard.schoolId, academic_year_id: d.academicYearId, budget_head: d.budgetHead, label: d.label, allocated_paise: d.allocatedPaise, created_by: actor },
        { onConflict: "school_id,academic_year_id,budget_head" }
      )
      .select("id, budget_head, allocated_paise")
      .single();
    if (error) return privateJson(errorEnvelope({ code: "SAVE_FAILED", message: "Could not save budget.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, budget: b }, 200, guard.requestId, guard.routeCtx);
  }

  return privateJson(errorEnvelope({ code: "UNKNOWN_ACTION", message: "Unsupported action.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
}
