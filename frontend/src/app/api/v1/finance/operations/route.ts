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
const { computeTrialDaySummary, sanitizeCsvCell } = financeDomain;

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
    openingPaise: z.number().int().nonnegative().default(0),
    countedClosingPaise: z.number().int().nonnegative().optional(),
    note: z.string().trim().max(300).optional(),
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
  const exportFormat = request.nextUrl.searchParams.get("export");
  const todayIso = getSchoolTodayIso();

  const [payR, revR, refR, sessR, chqR, vchR, budR, perR, jLinesR, jEntriesR] = await Promise.all([
    db.from("payments").select("id, mode, amount_paise, unapplied_credit_paise, settled_at, posted_at").eq("school_id", guard.schoolId),
    db.from("reversals").select("id, payment_id, amount_paise, reason, status, posted_at, created_by, approved_by").eq("school_id", guard.schoolId).order("requested_at", { ascending: false }).limit(50),
    db.from("refunds").select("id, payment_id, amount_paise, reason, status, requested_by, approved_by, debit_confirmed_by, bank_debit_ref, bank_debited_at").eq("school_id", guard.schoolId).order("requested_at", { ascending: false }).limit(50),
    db.from("cash_sessions").select("id, session_date, cashier_profile_id, opening_paise, expected_closing_paise, counted_closing_paise, variance_paise, status, handover_received_by").eq("school_id", guard.schoolId).order("opened_at", { ascending: false }).limit(20),
    db.from("cheque_instruments").select("id, cheque_number_masked, bank_name, cheque_date, amount_paise, status, payment_id, receipt_id").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(30),
    db.from("expense_vouchers").select("id, voucher_no, budget_head, payee_name, amount_paise, expense_date, status, created_by, approved_by").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(40),
    db.from("budgets").select("id, budget_head, label, allocated_paise").eq("school_id", guard.schoolId),
    db.from("close_periods").select("id, period_start, period_end, period_type, opening_paise, closing_paise, unexplained_variance_paise, status, closed_at, reopen_reason").eq("school_id", guard.schoolId).order("period_start", { ascending: false }).limit(30),
    db.from("journal_lines").select("account_code, debit_paise, credit_paise").eq("school_id", guard.schoolId),
    db.from("journal_entries").select("id, entry_ref, source_type, posted_date, settled_date, memo").eq("school_id", guard.schoolId).order("posted_at", { ascending: false }).limit(50),
  ]);

  const byMode = { cash: 0, bank_transfer: 0, upi: 0, cheque: 0 };
  for (const p of (payR.data ?? []) as Array<{ mode: keyof typeof byMode; amount_paise: number }>) {
    if (p.mode in byMode) byMode[p.mode] += Number(p.amount_paise ?? 0);
  }
  const postedReversals = ((revR.data ?? []) as Array<{ status: string; amount_paise: number }>)
    .filter((r) => r.status === "posted")
    .reduce((s, r) => s + Number(r.amount_paise ?? 0), 0);
  const refundedDebits = ((refR.data ?? []) as Array<{ status: string; amount_paise: number }>)
    .filter((r) => r.status === "refunded")
    .reduce((s, r) => s + Number(r.amount_paise ?? 0), 0);
  const paidExpenses = ((vchR.data ?? []) as Array<{ status: string; amount_paise: number }>)
    .filter((v) => v.status === "posted")
    .reduce((s, v) => s + Number(v.amount_paise ?? 0), 0);

  const totalDebit = ((jLinesR.data ?? []) as Array<{ debit_paise: number }>).reduce((s, l) => s + Number(l.debit_paise ?? 0), 0);
  const totalCredit = ((jLinesR.data ?? []) as Array<{ credit_paise: number }>).reduce((s, l) => s + Number(l.credit_paise ?? 0), 0);

  const trialDay = computeTrialDaySummary({
    openingPaise: 0,
    cashCollectionsPaise: byMode.cash,
    bankCollectionsPaise: byMode.bank_transfer,
    upiCollectionsPaise: byMode.upi,
    chequeCollectionsPaise: byMode.cheque,
    reversalsPaise: postedReversals,
    refundsDebitedPaise: refundedDebits,
    expensesPaidPaise: paidExpenses,
  });

  if (exportFormat === "journal_csv") {
    const rows = [
      ["entry_ref", "source_type", "posted_date", "settled_date", "memo"],
      ...((jEntriesR.data ?? []) as Array<Record<string, unknown>>).map((e) => [
        sanitizeCsvCell(e.entry_ref),
        sanitizeCsvCell(e.source_type),
        sanitizeCsvCell(e.posted_date),
        sanitizeCsvCell(e.settled_date ?? ""),
        sanitizeCsvCell(e.memo ?? ""),
      ]),
    ]
      .map((r) => r.join(","))
      .join("\r\n");

    return new Response(rows, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="skp-journal-${todayIso}.csv"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      asOfDateIst: todayIso,
      report: {
        byModePaise: byMode,
        trialDay,
        journalTotalDebitPaise: totalDebit,
        journalTotalCreditPaise: totalCredit,
        journalImbalancePaise: totalDebit - totalCredit,
      },
      cashSessions: sessR.data ?? [],
      cheques: chqR.data ?? [],
      reversals: revR.data ?? [],
      refunds: refR.data ?? [],
      vouchers: vchR.data ?? [],
      budgets: budR.data ?? [],
      closePeriods: perR.data ?? [],
      recentJournalEntries: jEntriesR.data ?? [],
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
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Check operation details.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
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

  if (d.action === "close_period" || d.action === "reopen_period") {
    const { data: paySum } = await admin.from("payments").select("amount_paise").eq("school_id", guard.schoolId);
    const gross = ((paySum ?? []) as Array<{ amount_paise: number }>).reduce((s, r) => s + Number(r.amount_paise ?? 0), 0);
    const opening = d.action === "close_period" ? d.openingPaise : 0;
    const expected = opening + gross;
    const counted = d.action === "close_period" ? d.countedClosingPaise ?? expected : expected;

    const { data, error } = await db.rpc("finance_close_or_reopen_period", {
      p_school_id: guard.schoolId,
      p_action: d.action === "close_period" ? "close" : "reopen",
      p_period_start: d.action === "close_period" ? d.periodStart : todayIso,
      p_period_end: d.action === "close_period" ? d.periodEnd : todayIso,
      p_period_type: d.action === "close_period" ? d.periodType : "day",
      p_opening_paise: opening,
      p_closing_paise: counted,
      p_unexplained_variance_paise: counted - expected,
      p_snapshot: { openingPaise: opening, grossCollectionsPaise: gross, expectedClosingPaise: expected, countedClosingPaise: counted },
      p_reopen_id: d.action === "reopen_period" ? d.periodId : null,
      p_reason: d.action === "reopen_period" ? d.reason : d.note || null,
    });
    if (error) {
      const m = mapFinanceRpcError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  // Non-posting draft / request actions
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
    await admin.from("reversal_allocations").insert(
      d.allocations.map((a) => ({ school_id: guard.schoolId, reversal_id: rev.id, invoice_id: a.invoiceId, amount_paise: a.amountPaise }))
    );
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

  if (d.action === "record_vendor_payment") {
    const { data: v } = await admin.from("expense_vouchers").select("id, payee_name, status, amount_paise").eq("school_id", guard.schoolId).eq("id", d.voucherId).maybeSingle();
    if (!v || v.status !== "approved") return privateJson(errorEnvelope({ code: "VOUCHER_NOT_APPROVED", message: "Voucher must be approved first.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    const { data: vp } = await admin.from("vendor_payments").insert({
      school_id: guard.schoolId,
      voucher_id: v.id,
      vendor_name: v.payee_name,
      mode: d.mode,
      external_ref_masked: `••••${d.externalRef.slice(-4)}`,
      paid_date: d.paidDate,
      amount_paise: d.amountPaise,
      recorded_by: actor,
    }).select("id").single();
    await admin.from("expense_vouchers").update({ status: "posted", posted_at: new Date().toISOString() }).eq("id", v.id);
    const { data: jEntry } = await admin.from("journal_entries").insert({
      school_id: guard.schoolId, entry_ref: `EXP-${v.id}`, source_type: "vendor_payment", source_id: vp?.id ?? v.id, posted_date: todayIso, settled_date: d.paidDate, memo: `Vendor payment ${v.payee_name}`, posted_by: actor,
    }).select("id").single();
    if (jEntry?.id) {
      await admin.from("journal_lines").insert([
        { school_id: guard.schoolId, journal_entry_id: jEntry.id, account_code: "OPERATING_EXPENSE", debit_paise: d.amountPaise, credit_paise: 0 },
        { school_id: guard.schoolId, journal_entry_id: jEntry.id, account_code: d.mode === "cash" ? "CASH_ON_HAND" : "BANK_CLEARING", debit_paise: 0, credit_paise: d.amountPaise },
      ]);
    }
    return privateJson({ success: true, requestId: guard.requestId, vendorPaymentId: vp?.id ?? null }, 201, guard.requestId, guard.routeCtx);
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
