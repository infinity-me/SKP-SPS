"use client";

import { FormEvent, useState } from "react";
import { Printer } from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import { formatINR, parseInrInputToPaise } from "@/lib/finance/format";

export interface OpsSelectors {
  academicYears: Array<{ id: string; code: string; is_active: boolean }>;
  debtors: Array<{ id: string; student_id: string; students?: { full_name: string; admission_no: string } | Array<{ full_name: string; admission_no: string }> }>;
  invoices: Array<{ id: string; debtor_id: string; period_label: string | null; description: string | null; due_date: string; total_paise: number; concession_paise: number; state: string; billing_key: string }>;
  payments: Array<{
    id: string;
    debtor_id: string;
    mode: string;
    amount_paise: number;
    unapplied_credit_paise: number;
    settled_at: string;
    reference_masked: string | null;
    payment_allocations?: Array<{ invoice_id: string; amount_paise: number }>;
    receipts?: Array<{ id: string; series: string; serial: number; snapshot: Record<string, unknown> }> | { id: string; series: string; serial: number; snapshot: Record<string, unknown> } | null;
  }>;
}

export interface OpsFullPayload {
  asOfDateIst: string;
  periodStart: string;
  periodEnd: string;
  refreshedAt: string;
  report: {
    byModePaise: { cash: number; bank_transfer: number; upi: number; cheque: number };
    summary: Record<string, unknown>;
    trialDay: {
      openingPaise: number;
      openingCashPaise: number;
      openingBankPaise: number;
      grossCollectionsPaise: number;
      netCollectionsPaise: number;
      reversalsPaise: number;
      refundsDebitedPaise: number;
      expensesPaidPaise: number;
      expectedCashPaise: number;
      expectedBankPaise: number;
      expectedClosingPaise: number;
      variancePaise: number;
    };
    journalTotalDebitPaise: number;
    journalTotalCreditPaise: number;
    journalImbalancePaise: number;
    ageingBucketsPaise: Record<string, number>;
    totalOutstandingPaise: number;
    unmatchedCreditsCount: number;
    budgetVariance: Array<{ id: string; budget_head: string; label: string; allocated_paise: number; paid_paise: number; remaining_paise: number }>;
  };
  cashSessions: Array<{ id: string; session_date: string; opening_paise: number; expected_closing_paise: number; counted_closing_paise: number | null; variance_paise: number | null; variance_note: string | null; status: string; version?: number }>;
  cashBankDeposits: Array<{ id: string; deposit_date: string; amount_paise: number; bank_slip_ref_masked: string; status: string; note: string | null }>;
  openingBalances: Array<{ id: string; effective_date: string; opening_cash_paise: number; opening_bank_paise: number; reason: string; status: string }>;
  cheques: Array<{ id: string; cheque_number_masked: string; bank_name: string; cheque_date: string; amount_paise: number; status: string; receipt_id: string | null; bounce_reason: string | null }>;
  reversals: Array<{ id: string; payment_id: string; amount_paise: number; reason: string; status: string }>;
  refunds: Array<{ id: string; payment_id: string; amount_paise: number; reason: string; status: string; bank_debit_ref: string | null }>;
  vouchers: Array<{ id: string; voucher_no: string; budget_head: string; payee_name: string; amount_paise: number; expense_date: string; status: string }>;
  budgets: Array<{ id: string; budget_head: string; label: string; allocated_paise: number }>;
  closePeriods: Array<{ id: string; period_start: string; period_end: string; period_type: string; status: string; revision_no: number; opening_cash_paise: number; closing_cash_paise: number; closing_bank_paise: number; unexplained_variance_paise: number; bank_reconciliation_ref: string | null; reopen_reason: string | null }>;
  closePeriodRevisions: Array<{ id: string; period_start: string; period_end: string; revision_no: number; action: string; expected_cash_paise: number; counted_cash_paise: number | null; cash_variance_paise: number | null; explanation: string | null; recorded_at: string }>;
  unmatchedCredits: Array<{ id: string; original_ref: string | null; amount_paise: number; settled_at: string }>;
  selectors: OpsSelectors;
}

interface Props {
  ops: OpsFullPayload;
  onAction: (body: Record<string, unknown>, okMessage: string) => Promise<boolean>;
  onPrintReceiptId: (receiptId: string) => Promise<void>;
}

function debtorLabel(d: OpsSelectors["debtors"][number]): string {
  const st = Array.isArray(d.students) ? d.students[0] : d.students;
  return st ? `${st.full_name} (${st.admission_no})` : "Student account";
}

/**
 * C3: Complete task-focused school office finance screens using ONLY human-readable selectors.
 * ZERO UUID inputs, ZERO JSON inputs, ZERO SQL date expressions.
 */
export function FinanceOpsPanels({ ops, onAction, onPrintReceiptId }: Props) {
  const { t } = useOfficeLocale();
  const [section, setSection] = useState<"cash" | "cheques" | "corrections" | "refunds" | "expenses" | "periods">("cash");
  const [localError, setLocalError] = useState<string>("");

  // Cash counter state (F-A: per-session count & handover state, never shared or silently defaulted to 0!)
  const [openFloat, setOpenFloat] = useState("0");
  const [cashSessId, setCashSessId] = useState("");
  const [cashDebtorId, setCashDebtorId] = useState("");
  const [cashInvId, setCashInvId] = useState("");
  const [cashAmt, setCashAmt] = useState("");
  const [cashNote, setCashNote] = useState("");
  const [countAmtBySession, setCountAmtBySession] = useState<Record<string, string>>({});
  const [countNoteBySession, setCountNoteBySession] = useState<Record<string, string>>({});
  const [handoverAmtBySession, setHandoverAmtBySession] = useState<Record<string, string>>({});
  const [depDate, setDepDate] = useState(ops.asOfDateIst);
  const [depAmt, setDepAmt] = useState("");
  const [depSlip, setDepSlip] = useState("");

  // Cheque state
  const [chqDebtorId, setChqDebtorId] = useState("");
  const [chqInvId, setChqInvId] = useState("");
  const [chqNo, setChqNo] = useState("");
  const [chqBank, setChqBank] = useState("");
  const [chqDate, setChqDate] = useState(ops.asOfDateIst);
  const [chqAmt, setChqAmt] = useState("");
  const [chqCreditById, setChqCreditById] = useState<Record<string, string>>({});
  const [chqReasonById, setChqReasonById] = useState<Record<string, string>>({});

  // Reversal state
  const [revPayId, setRevPayId] = useState("");
  const [revInvId, setRevInvId] = useState("");
  const [revAmt, setRevAmt] = useState("");
  const [revReason, setRevReason] = useState("");
  const [revDecisionNote, setRevDecisionNote] = useState<Record<string, string>>({});

  // Refund & credit apply state
  const [rfPayId, setRfPayId] = useState("");
  const [rfAmt, setRfAmt] = useState("");
  const [rfReason, setRfReason] = useState("");
  const [rfDebitRef, setRfDebitRef] = useState<Record<string, string>>({});
  const [rfDebitDate, setRfDebitDate] = useState<Record<string, string>>({});
  const [crPayId, setCrPayId] = useState("");
  const [crInvId, setCrInvId] = useState("");
  const [crAmt, setCrAmt] = useState("");
  const [crReason, setCrReason] = useState("");

  // Expenses & budgets state
  const [budAyId, setBudAyId] = useState(ops.selectors.academicYears[0]?.id || "");
  const [budHead, setBudHead] = useState("");
  const [budLabel, setBudLabel] = useState("");
  const [budAmt, setBudAmt] = useState("");
  const [vchHead, setVchHead] = useState("");
  const [vchPayee, setVchPayee] = useState("");
  const [vchDesc, setVchDesc] = useState("");
  const [vchAmt, setVchAmt] = useState("");
  const [vchDate, setVchDate] = useState(ops.asOfDateIst);
  const [vpMode, setVpMode] = useState<Record<string, string>>({});
  const [vpRef, setVpRef] = useState<Record<string, string>>({});

  // Period close & opening balance state
  const [obDate, setObDate] = useState(ops.asOfDateIst);
  const [obCash, setObCash] = useState("0");
  const [obBank, setObBank] = useState("0");
  const [obReason, setObReason] = useState("");
  const [cpStart, setCpStart] = useState(ops.periodStart);
  const [cpEnd, setCpEnd] = useState(ops.periodEnd);
  const [cpType, setCpType] = useState<"day" | "month">("day");
  const [cpCashApplicable, setCpCashApplicable] = useState(true);
  const [cpNaReason, setCpNaReason] = useState("");
  const [cpCountedCash, setCpCountedCash] = useState("");
  const [cpBankRef, setCpBankRef] = useState("");
  const [cpNote, setCpNote] = useState("");
  const [reopenReason, setReopenReason] = useState<Record<string, string>>({});

  const debtorNameMap = new Map(ops.selectors.debtors.map((d) => [d.id, debtorLabel(d)]));
  const cashInvoices = ops.selectors.invoices.filter((i) => !cashDebtorId || i.debtor_id === cashDebtorId);
  const chequeInvoices = ops.selectors.invoices.filter((i) => !chqDebtorId || i.debtor_id === chqDebtorId);
  const selectedRevPay = ops.selectors.payments.find((p) => p.id === revPayId);
  const selectedCrPay = ops.selectors.payments.find((p) => p.id === crPayId);

  const subTabs = [
    { id: "cash", label: t("Cash & handover", "नकद व हैंडओवर") },
    { id: "cheques", label: t("Cheques", "चेक") },
    { id: "corrections", label: t("Reversals", "उलटाव") },
    { id: "refunds", label: t("Refunds & credits", "रिफ़ंड व क्रेडिट") },
    { id: "expenses", label: t("Expenses & budgets", "व्यय व बजट") },
    { id: "periods", label: t("Day / month close", "दिन / माह बंद") },
  ] as const;

  const requireAmountPaise = (raw: string, label: string, allowZero = true): number | null => {
    const parsed = parseInrInputToPaise(raw);
    if (parsed === null || (!allowZero && parsed <= 0)) {
      setLocalError(
        t(
          `Enter a valid ${label} (up to 2 decimal places${allowZero ? "; enter 0 explicitly if zero" : ", greater than 0"}).`,
          `सही ${label} दर्ज करें (अधिकतम 2 दशमलव स्थान)।`
        )
      );
      return null;
    }
    setLocalError("");
    return parsed;
  };

  const submitOpenCash = async (e: FormEvent) => {
    e.preventDefault();
    const p = requireAmountPaise(openFloat, t("opening float", "प्रारंभिक नकद"), true);
    if (p === null) return;
    await onAction({ action: "open_cash_session", openingPaise: p }, t("Cash counter opened.", "नकद काउंटर खुला।"));
  };

  const submitCounterCash = async (e: FormEvent) => {
    e.preventDefault();
    const amt = requireAmountPaise(cashAmt, t("cash amount", "नकद राशि"), false);
    if (!cashSessId || !cashDebtorId || !cashInvId || amt === null) return;
    await onAction(
      {
        action: "record_counter_cash",
        cashSessionId: cashSessId,
        debtorId: cashDebtorId,
        amountPaise: amt,
        allocations: [{ invoiceId: cashInvId, amountPaise: amt }],
        note: cashNote || undefined,
        idempotencyKey: `cash-${cashSessId.slice(0, 8)}-${Date.now()}`,
      },
      t("Counter cash recorded and numbered receipt issued.", "नकद प्राप्ति दर्ज हुई व रसीद जारी हुई।")
    );
  };

  const submitCheque = async (e: FormEvent) => {
    e.preventDefault();
    const amt = requireAmountPaise(chqAmt, t("cheque amount", "चेक राशि"), false);
    if (!chqDebtorId || !chqInvId || amt === null) return;
    await onAction(
      {
        action: "record_cheque",
        debtorId: chqDebtorId,
        chequeNumber: chqNo,
        bankName: chqBank,
        chequeDate: chqDate,
        amountPaise: amt,
        allocations: [{ invoiceId: chqInvId, amountPaise: amt }],
      },
      t("Pending cheque recorded (no balance changed until cleared).", "लंबित चेक दर्ज हुआ।")
    );
  };

  const submitReversal = async (e: FormEvent) => {
    e.preventDefault();
    const amt = requireAmountPaise(revAmt, t("reversal amount", "उलटाव राशि"), false);
    if (!revPayId || !revInvId || amt === null) return;
    await onAction(
      { action: "request_reversal", paymentId: revPayId, reason: revReason, allocations: [{ invoiceId: revInvId, amountPaise: amt }] },
      t("Reversal request submitted for independent approval.", "उलटाव अनुरोध भेजा गया।")
    );
  };

  const submitRefund = async (e: FormEvent) => {
    e.preventDefault();
    const amt = requireAmountPaise(rfAmt, t("refund amount", "रिफ़ंड राशि"), false);
    if (!rfPayId || amt === null) return;
    await onAction(
      { action: "request_refund", paymentId: rfPayId, amountPaise: amt, reason: rfReason, unappliedCreditOnly: true },
      t("Refund requested. A second person must approve and a third must confirm bank debit.", "रिफ़ंड अनुरोध दर्ज हुआ।")
    );
  };

  const submitApplyCredit = async (e: FormEvent) => {
    e.preventDefault();
    const amt = requireAmountPaise(crAmt, t("credit amount", "क्रेडिट राशि"), false);
    if (!selectedCrPay || !crInvId || amt === null) return;
    await onAction(
      {
        action: "apply_credit",
        debtorId: selectedCrPay.debtor_id,
        sourcePaymentId: selectedCrPay.id,
        invoiceId: crInvId,
        amountPaise: amt,
        reason: crReason,
      },
      t("Unapplied credit applied cleanly to selected bill.", "उपलब्ध क्रेडिट बिल में समायोजित हुआ।")
    );
  };

  const submitClosePeriod = async (e: FormEvent) => {
    e.preventDefault();
    let counted: number | null = null;
    if (cpCashApplicable) {
      counted = requireAmountPaise(cpCountedCash, t("counted cash", "गिना हुआ नकद"), true);
      if (counted === null) return;
    }
    await onAction(
      {
        action: "close_period",
        periodStart: cpStart,
        periodEnd: cpEnd,
        periodType: cpType,
        cashCountApplicable: cpCashApplicable,
        cashCountNaReason: cpCashApplicable ? undefined : cpNaReason,
        countedClosingPaise: counted,
        bankReconciliationRef: cpBankRef || undefined,
        note: cpNote || undefined,
      },
      t("Period closed and immutable snapshot saved.", "अवधि बंद हुई व स्थायी स्नैपशॉट सहेजा गया।")
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist">
        {subTabs.map((s) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={section === s.id}
            type="button"
            onClick={() => setSection(s.id)}
            className={`min-h-[40px] rounded-lg px-3.5 text-xs font-semibold ${
              section === s.id ? "bg-[#183451] text-white" : "border border-slate-300 bg-white text-[#183451]"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {localError && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-900">
          {localError}
        </div>
      )}

      {section === "cash" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <form onSubmit={submitOpenCash} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="font-bold text-[#183451]">{t("1. Open cash counter", "1. नकद काउंटर खोलें")}</h3>
            <label className="block text-xs font-medium">
              {t("Opening float (₹)", "प्रारंभिक नकद राशि (₹)")}
              <input type="number" step="0.01" min="0" required value={openFloat} onChange={(e) => setOpenFloat(e.target.value)} className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
            </label>
            <button type="submit" className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-xs font-semibold text-white">{t("Open counter", "काउंटर खोलें")}</button>
          </form>

          <form onSubmit={submitCounterCash} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="font-bold text-[#183451]">{t("2. Record counter cash receipt", "2. नकद रसीद दर्ज करें")}</h3>
            <select required value={cashSessId} onChange={(e) => setCashSessId(e.target.value)} className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
              <option value="">{t("Choose open counter session", "खुला काउंटर चुनें")}</option>
              {ops.cashSessions.filter((s) => s.status === "open").map((s) => (
                <option key={s.id} value={s.id}>{s.session_date} · {formatINR(s.expected_closing_paise)}</option>
              ))}
            </select>
            <select required value={cashDebtorId} onChange={(e) => { setCashDebtorId(e.target.value); setCashInvId(""); }} className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
              <option value="">{t("Choose student", "विद्यार्थी चुनें")}</option>
              {ops.selectors.debtors.map((d) => <option key={d.id} value={d.id}>{debtorLabel(d)}</option>)}
            </select>
            <select required value={cashInvId} onChange={(e) => setCashInvId(e.target.value)} className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
              <option value="">{t("Choose bill", "बिल चुनें")}</option>
              {cashInvoices.map((i) => <option key={i.id} value={i.id}>{i.description || i.period_label || "Fee"} · {i.due_date} · {formatINR(i.total_paise - i.concession_paise)}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" step="0.01" min="0.01" required value={cashAmt} onChange={(e) => setCashAmt(e.target.value)} placeholder="₹ Amount" className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
              <input value={cashNote} onChange={(e) => setCashNote(e.target.value)} placeholder={t("Optional note", "टिप्पणी")} className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
            </div>
            <button type="submit" className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-xs font-semibold text-white">{t("Confirm & issue receipt", "पुष्टि कर रसीद जारी करें")}</button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 lg:col-span-2">
            <h3 className="font-bold text-[#183451]">{t("3. Cash sessions, count & distinct handover", "3. नकद सत्र, गणना व हैंडओवर")}</h3>
            {ops.cashSessions.length === 0 ? <p className="text-sm text-slate-600">{t("No cash sessions recorded yet.", "कोई नकद सत्र दर्ज नहीं है।")}</p> : ops.cashSessions.map((s) => (
              <div key={s.id} className="rounded-lg bg-[#f3f6fa] p-3 text-xs space-y-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <span><strong>{s.session_date}</strong> · {t("Open:", "प्रारंभ:")} {formatINR(s.opening_paise)} · {t("Expected:", "अपेक्षित:")} {formatINR(s.expected_closing_paise)} {s.counted_closing_paise !== null ? `· ${t("Counted:", "गिनती:")} ${formatINR(s.counted_closing_paise)}` : ""}</span>
                  <span className="font-semibold capitalize">{s.status.replace("_", " ")}</span>
                </div>
                {s.status === "open" && (
                  <div className="flex flex-wrap gap-2">
                    <input type="text" inputMode="decimal" value={countAmtBySession[s.id] ?? ""} onChange={(e) => setCountAmtBySession((p) => ({ ...p, [s.id]: e.target.value }))} placeholder={t("Counted ₹", "गिनती ₹")} aria-label={t(`Counted cash for ${s.session_date}`, `गिनती ${s.session_date}`)} className="min-h-[34px] w-28 rounded border border-slate-300 bg-white px-2" />
                    <input value={countNoteBySession[s.id] ?? ""} onChange={(e) => setCountNoteBySession((p) => ({ ...p, [s.id]: e.target.value }))} placeholder={t("Explanation if different", "अंतर का कारण")} className="min-h-[34px] flex-1 rounded border border-slate-300 bg-white px-2" />
                    <button type="button" onClick={() => { const p = requireAmountPaise(countAmtBySession[s.id] ?? "", t("counted cash", "गिना हुआ नकद"), true); if (p === null) return; onAction({ action: "close_cash_session", cashSessionId: s.id, countedClosingPaise: p, varianceNote: countNoteBySession[s.id] || undefined }, t("Counter count recorded; awaiting handover.", "गणना दर्ज हुई; हैंडओवर प्रतीक्षित।")); }} className="min-h-[34px] rounded bg-[#183451] px-3 font-semibold text-white">{t("Record count", "गिनती दर्ज करें")}</button>
                  </div>
                )}
                {s.status === "handover_pending" && (
                  <div className="flex flex-wrap gap-2">
                    <input type="text" inputMode="decimal" value={handoverAmtBySession[s.id] ?? ""} onChange={(e) => setHandoverAmtBySession((p) => ({ ...p, [s.id]: e.target.value }))} placeholder={t("Received ₹", "प्राप्त ₹")} aria-label={t(`Received cash for ${s.session_date}`, `प्राप्त ${s.session_date}`)} className="min-h-[34px] w-28 rounded border border-slate-300 bg-white px-2" />
                    <button type="button" onClick={() => { const p = requireAmountPaise(handoverAmtBySession[s.id] ?? "", t("received cash", "प्राप्त नकद"), true); if (p === null) return; onAction({ action: "acknowledge_handover", cashSessionId: s.id, expectedVersion: s.version, amountPaise: p }, t("Cash handover acknowledged.", "हैंडओवर की पुष्टि हुई।")); }} className="min-h-[34px] rounded bg-emerald-700 px-3 font-semibold text-white">{t("Acknowledge handover (2nd person)", "हैंडओवर स्वीकार करें")}</button>
                  </div>
                )}
              </div>
            ))}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const p = requireAmountPaise(depAmt, t("deposit amount", "जमा राशि"), false);
                if (p === null) return;
                await onAction({ action: "record_cash_deposit", depositDate: depDate, amountPaise: p, bankSlipRef: depSlip }, t("Bank deposit slip recorded (custody transfer only).", "बैंक जमा पर्ची दर्ज हुई।"));
              }}
              className="border-t border-slate-200 pt-3 flex flex-wrap gap-2 items-end"
            >
              <label className="text-xs">{t("Deposit date", "जमा तिथि")}<input type="date" required value={depDate} onChange={(e) => setDepDate(e.target.value)} className="block mt-1 min-h-[36px] rounded border border-slate-300 px-2" /></label>
              <label className="text-xs">{t("Amount (₹)", "राशि (₹)")}<input type="number" step="0.01" min="0.01" required value={depAmt} onChange={(e) => setDepAmt(e.target.value)} className="block mt-1 min-h-[36px] w-28 rounded border border-slate-300 px-2" /></label>
              <label className="text-xs">{t("Bank slip ref", "बैंक पर्ची संख्या")}<input required value={depSlip} onChange={(e) => setDepSlip(e.target.value)} className="block mt-1 min-h-[36px] rounded border border-slate-300 px-2 font-mono" /></label>
              <button type="submit" className="min-h-[36px] rounded bg-[#183451] px-4 text-xs font-semibold text-white">{t("Record bank deposit", "बैंक जमा दर्ज करें")}</button>
            </form>
            {ops.cashBankDeposits.map((dp) => (
              <div key={dp.id} className="rounded bg-white border border-slate-200 p-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                <span>{dp.deposit_date} · {formatINR(dp.amount_paise)} · {dp.bank_slip_ref_masked} · <strong className="capitalize">{dp.status}</strong></span>
                {dp.status === "pending" && (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => onAction({ action: "verify_cash_deposit", depositId: dp.id, decision: "verify" }, t("Bank deposit verified (Dr Bank / Cr Cash).", "जमा सत्यापित हुआ।"))} className="rounded bg-emerald-700 px-3 py-1 font-semibold text-white">{t("Verify (2nd person)", "सत्यापित करें")}</button>
                    <button type="button" onClick={() => onAction({ action: "verify_cash_deposit", depositId: dp.id, decision: "reject" }, t("Deposit rejected.", "अस्वीकार हुआ।"))} className="rounded border border-red-300 px-3 py-1 font-semibold text-red-700">{t("Reject", "अस्वीकार")}</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {section === "cheques" && (
        <div className="space-y-4">
          <form onSubmit={submitCheque} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="font-bold text-[#183451]">{t("Register pending cheque", "लंबित चेक दर्ज करें")}</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <select required value={chqDebtorId} onChange={(e) => { setChqDebtorId(e.target.value); setChqInvId(""); }} className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="">{t("Choose student", "विद्यार्थी चुनें")}</option>
                {ops.selectors.debtors.map((d) => <option key={d.id} value={d.id}>{debtorLabel(d)}</option>)}
              </select>
              <select required value={chqInvId} onChange={(e) => setChqInvId(e.target.value)} className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="">{t("Choose bill", "बिल चुनें")}</option>
                {chequeInvoices.map((i) => <option key={i.id} value={i.id}>{i.description || i.period_label} · {formatINR(i.total_paise - i.concession_paise)}</option>)}
              </select>
              <input required value={chqNo} onChange={(e) => setChqNo(e.target.value)} placeholder={t("Cheque number", "चेक संख्या")} className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm font-mono" />
              <input required value={chqBank} onChange={(e) => setChqBank(e.target.value)} placeholder={t("Bank name", "बैंक का नाम")} className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
              <input required type="date" value={chqDate} onChange={(e) => setChqDate(e.target.value)} className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
              <input required type="number" step="0.01" min="0.01" value={chqAmt} onChange={(e) => setChqAmt(e.target.value)} placeholder="₹ Amount" className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
            </div>
            <button type="submit" className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-xs font-semibold text-white">{t("Save pending cheque", "लंबित चेक सहेजें")}</button>
          </form>

          <div className="space-y-2">
            {ops.cheques.length === 0 ? <p className="text-sm text-slate-600">{t("No cheques recorded yet.", "कोई चेक दर्ज नहीं है।")}</p> : ops.cheques.map((c) => (
              <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-4 text-xs space-y-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <span><strong>{c.cheque_number_masked}</strong> · {c.bank_name} · {c.cheque_date} · {formatINR(c.amount_paise)}</span>
                  <span className="font-semibold capitalize">{c.status}</span>
                </div>
                {c.status === "pending" && (
                  <div className="flex flex-wrap gap-2">
                    <select value={chqCreditById[c.id] || ""} onChange={(e) => setChqCreditById((p) => ({ ...p, [c.id]: e.target.value }))} className="min-h-[34px] rounded border border-slate-300 bg-white px-2">
                      <option value="">{t("Choose bank credit for clearance", "बैंक क्रेडिट चुनें")}</option>
                      {ops.unmatchedCredits.map((u) => <option key={u.id} value={u.id}>{u.original_ref || "NO-REF"} · {formatINR(u.amount_paise)} · {u.settled_at}</option>)}
                    </select>
                    <input value={chqReasonById[c.id] || ""} onChange={(e) => setChqReasonById((p) => ({ ...p, [c.id]: e.target.value }))} placeholder={t("Clearance / bounce reason", "कारण")} className="min-h-[34px] flex-1 rounded border border-slate-300 px-2" />
                    <button type="button" onClick={() => onAction({ action: "decide_cheque", chequeId: c.id, decision: "clear", bankCreditId: chqCreditById[c.id], reason: chqReasonById[c.id] }, t("Cheque cleared and receipt issued.", "चेक क्लीयर हुआ।"))} className="rounded bg-emerald-700 px-3 py-1 font-semibold text-white">{t("Mark cleared", "क्लीयर")}</button>
                    <button type="button" onClick={() => onAction({ action: "decide_cheque", chequeId: c.id, decision: "bounce", reason: chqReasonById[c.id] || "Returned unpaid" }, t("Cheque marked bounced (zero false balance).", "चेक बाउंस दर्ज हुआ।"))} className="rounded border border-red-300 px-3 py-1 font-semibold text-red-700">{t("Bounce", "बाउंस")}</button>
                  </div>
                )}
                {c.receipt_id && (
                  <button type="button" onClick={() => onPrintReceiptId(c.receipt_id!)} className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 font-semibold text-[#183451]">
                    <Printer className="h-3 w-3" aria-hidden="true" /> {t("Reprint receipt", "रसीद पुनः प्रिंट")}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {section === "corrections" && (
        <div className="space-y-4">
          <form onSubmit={submitReversal} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="font-bold text-[#183451]">{t("Request partial invoice-scoped reversal", "आंशिक उलटाव अनुरोध")}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <select required value={revPayId} onChange={(e) => { setRevPayId(e.target.value); setRevInvId(""); }} className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="">{t("Choose original payment", "मूल भुगतान चुनें")}</option>
                {ops.selectors.payments.map((p) => <option key={p.id} value={p.id}>{debtorNameMap.get(p.debtor_id) || "Student"} · {formatINR(p.amount_paise)} · {p.mode.toUpperCase()} · {p.settled_at}</option>)}
              </select>
              <select required value={revInvId} onChange={(e) => setRevInvId(e.target.value)} className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="">{t("Choose affected invoice line", "प्रभावित बिल चुनें")}</option>
                {(selectedRevPay?.payment_allocations ?? []).map((a) => {
                  const inv = ops.selectors.invoices.find((i) => i.id === a.invoice_id);
                  return <option key={a.invoice_id} value={a.invoice_id}>{inv?.description || inv?.period_label || "Invoice"} · Allocated {formatINR(a.amount_paise)}</option>;
                })}
              </select>
              <input required type="number" step="0.01" min="0.01" value={revAmt} onChange={(e) => setRevAmt(e.target.value)} placeholder="₹ Reversal amount" className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
              <input required value={revReason} onChange={(e) => setRevReason(e.target.value)} placeholder={t("Reason for correction", "सुधार का कारण")} className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
            </div>
            <button type="submit" className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-xs font-semibold text-white">{t("Submit reversal request", "उलटाव अनुरोध भेजें")}</button>
          </form>

          {ops.reversals.map((r) => (
            <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-4 text-xs space-y-2">
              <div className="flex justify-between"><span><strong>{formatINR(r.amount_paise)}</strong> · {r.reason}</span><span className="font-semibold capitalize">{r.status}</span></div>
              {r.status === "requested" && (
                <div className="flex flex-wrap gap-2">
                  <input value={revDecisionNote[r.id] || ""} onChange={(e) => setRevDecisionNote((p) => ({ ...p, [r.id]: e.target.value }))} placeholder={t("Approval / decline note", "स्वीकृति / अस्वीकृति टिप्पणी")} className="min-h-[34px] flex-1 rounded border border-slate-300 px-2" />
                  <button type="button" onClick={() => onAction({ action: "decide_reversal", reversalId: r.id, decision: "approve_and_post", note: revDecisionNote[r.id] || "Approved" }, t("Reversal posted.", "उलटाव पोस्ट हुआ।"))} className="rounded bg-emerald-700 px-3 py-1 font-semibold text-white">{t("Approve (2nd person)", "स्वीकारें")}</button>
                  <button type="button" onClick={() => onAction({ action: "decide_reversal", reversalId: r.id, decision: "decline", note: revDecisionNote[r.id] || "Declined" }, t("Reversal declined.", "अस्वीकार हुआ।"))} className="rounded border border-red-300 px-3 py-1 font-semibold text-red-700">{t("Decline", "अस्वीकार")}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {section === "refunds" && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <form onSubmit={submitRefund} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <h3 className="font-bold text-[#183451]">{t("Request refund (3-person control)", "रिफ़ंड अनुरोध (3-व्यक्ति नियंत्रण)")}</h3>
              <select required value={rfPayId} onChange={(e) => setRfPayId(e.target.value)} className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="">{t("Choose payment with excess credit", "भुगतान चुनें")}</option>
                {ops.selectors.payments.filter((p) => p.unapplied_credit_paise > 0).map((p) => <option key={p.id} value={p.id}>{debtorNameMap.get(p.debtor_id) || "Student"} · Unapplied {formatINR(p.unapplied_credit_paise)}</option>)}
              </select>
              <input required type="number" step="0.01" min="0.01" value={rfAmt} onChange={(e) => setRfAmt(e.target.value)} placeholder="₹ Refund amount" className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
              <input required value={rfReason} onChange={(e) => setRfReason(e.target.value)} placeholder={t("Reason", "कारण")} className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
              <button type="submit" className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-xs font-semibold text-white">{t("Step 1: Request refund", "चरण 1: अनुरोध करें")}</button>
            </form>

            <form onSubmit={submitApplyCredit} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <h3 className="font-bold text-[#183451]">{t("Apply unapplied credit to bill", "उपलब्ध क्रेडिट बिल में लगाएँ")}</h3>
              <select required value={crPayId} onChange={(e) => setCrPayId(e.target.value)} className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="">{t("Choose source credit payment", "क्रेडिट भुगतान चुनें")}</option>
                {ops.selectors.payments.filter((p) => p.unapplied_credit_paise > 0).map((p) => <option key={p.id} value={p.id}>{debtorNameMap.get(p.debtor_id) || "Student"} · {formatINR(p.unapplied_credit_paise)}</option>)}
              </select>
              <select required value={crInvId} onChange={(e) => setCrInvId(e.target.value)} className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="">{t("Choose open bill", "खुला बिल चुनें")}</option>
                {ops.selectors.invoices.filter((i) => !selectedCrPay || i.debtor_id === selectedCrPay.debtor_id).map((i) => <option key={i.id} value={i.id}>{i.description || i.period_label} · {formatINR(i.total_paise - i.concession_paise)}</option>)}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input required type="number" step="0.01" min="0.01" value={crAmt} onChange={(e) => setCrAmt(e.target.value)} placeholder="₹ Amount" className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
                <input required value={crReason} onChange={(e) => setCrReason(e.target.value)} placeholder={t("Reason", "कारण")} className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
              </div>
              <button type="submit" className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-xs font-semibold text-white">{t("Apply credit", "क्रेडिट समायोजित करें")}</button>
            </form>
          </div>

          {ops.refunds.map((rf) => (
            <div key={rf.id} className="rounded-xl border border-slate-200 bg-white p-4 text-xs space-y-2">
              <div className="flex justify-between"><span><strong>{formatINR(rf.amount_paise)}</strong> · {rf.reason}</span><span className="font-semibold capitalize">{rf.status}</span></div>
              {rf.status === "requested" && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => onAction({ action: "advance_refund", refundId: rf.id, decision: "approve" }, t("Refund approved (still awaiting bank debit confirmation).", "रिफ़ंड मंज़ूर हुआ।"))} className="rounded bg-emerald-700 px-3 py-1 font-semibold text-white">{t("Step 2: Approve (2nd person)", "चरण 2: मंज़ूरी")}</button>
                  <button type="button" onClick={() => onAction({ action: "advance_refund", refundId: rf.id, decision: "decline", note: "Declined" }, t("Refund declined.", "अस्वीकार हुआ।"))} className="rounded border border-red-300 px-3 py-1 font-semibold text-red-700">{t("Decline", "अस्वीकार")}</button>
                </div>
              )}
              {rf.status === "approved" && (
                <div className="flex flex-wrap gap-2">
                  <input value={rfDebitRef[rf.id] || ""} onChange={(e) => setRfDebitRef((p) => ({ ...p, [rf.id]: e.target.value }))} placeholder={t("Unique bank debit ref", "बैंक डेबिट संदर्भ")} className="min-h-[34px] rounded border border-slate-300 px-2 font-mono" />
                  <input type="date" value={rfDebitDate[rf.id] || ops.asOfDateIst} onChange={(e) => setRfDebitDate((p) => ({ ...p, [rf.id]: e.target.value }))} className="min-h-[34px] rounded border border-slate-300 px-2" />
                  <button type="button" onClick={() => onAction({ action: "advance_refund", refundId: rf.id, decision: "confirm_debit", bankDebitRef: rfDebitRef[rf.id], bankDebitedAt: rfDebitDate[rf.id] || ops.asOfDateIst }, t("Bank debit confirmed; refund posted.", "बैंक डेबिट पुष्ट हुआ।"))} className="rounded bg-[#183451] px-3 py-1 font-semibold text-white">{t("Step 3: Confirm debit (3rd person)", "चरण 3: डेबिट पुष्टि")}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {section === "expenses" && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <form onSubmit={async (e) => { e.preventDefault(); const p = requireAmountPaise(budAmt, t("budget amount", "बजट राशि"), true); if (p === null) return; await onAction({ action: "upsert_budget", academicYearId: budAyId, budgetHead: budHead, label: budLabel, allocatedPaise: p }, t("Budget saved.", "बजट सहेजा गया।")); }} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <h3 className="font-bold text-[#183451]">{t("Save budget allocation", "बजट आवंटन सहेजें")}</h3>
              <select required value={budAyId} onChange={(e) => setBudAyId(e.target.value)} className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="">{t("Choose school year", "वर्ष चुनें")}</option>
                {ops.selectors.academicYears.map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input required value={budHead} onChange={(e) => setBudHead(e.target.value)} placeholder="Code e.g. MAINTENANCE" className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
                <input required value={budLabel} onChange={(e) => setBudLabel(e.target.value)} placeholder={t("Display name", "नाम")} className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
              </div>
              <input required type="number" step="0.01" min="0" value={budAmt} onChange={(e) => setBudAmt(e.target.value)} placeholder="₹ Budget amount" className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
              <button type="submit" className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-xs font-semibold text-white">{t("Save budget", "बजट सहेजें")}</button>
            </form>

            <form onSubmit={async (e) => { e.preventDefault(); const p = requireAmountPaise(vchAmt, t("voucher amount", "वाउचर राशि"), false); if (p === null) return; await onAction({ action: "create_voucher", budgetHead: vchHead, payeeName: vchPayee, description: vchDesc, amountPaise: p, expenseDate: vchDate }, t("Draft voucher created.", "वाउचर ड्राफ़्ट बना।")); }} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <h3 className="font-bold text-[#183451]">{t("Create expense voucher (record only)", "व्यय वाउचर बनाएँ")}</h3>
              <div className="grid grid-cols-2 gap-2">
                <input required value={vchHead} onChange={(e) => setVchHead(e.target.value)} placeholder={t("Budget head", "बजट शीर्षक")} className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
                <input required value={vchPayee} onChange={(e) => setVchPayee(e.target.value)} placeholder={t("Payee / vendor", "विक्रेता नाम")} className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
              </div>
              <input required value={vchDesc} onChange={(e) => setVchDesc(e.target.value)} placeholder={t("Expense description", "विवरण")} className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <input required type="number" step="0.01" min="0.01" value={vchAmt} onChange={(e) => setVchAmt(e.target.value)} placeholder="₹ Amount" className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
                <input required type="date" value={vchDate} onChange={(e) => setVchDate(e.target.value)} className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm" />
              </div>
              <button type="submit" className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-xs font-semibold text-white">{t("Save draft voucher", "ड्राफ़्ट सहेजें")}</button>
            </form>
          </div>

          {ops.vouchers.map((v) => (
            <div key={v.id} className="rounded-xl border border-slate-200 bg-white p-4 text-xs space-y-2">
              <div className="flex justify-between"><span><strong>{v.voucher_no}</strong> · {v.payee_name} ({v.budget_head}) · {formatINR(v.amount_paise)}</span><span className="font-semibold capitalize">{v.status}</span></div>
              {v.status === "draft" && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => onAction({ action: "approve_voucher", voucherId: v.id, decision: "approve" }, t("Voucher approved.", "वाउचर मंज़ूर।"))} className="rounded bg-emerald-700 px-3 py-1 font-semibold text-white">{t("Approve (2nd person)", "मंज़ूर करें")}</button>
                  <button type="button" onClick={() => onAction({ action: "approve_voucher", voucherId: v.id, decision: "reject" }, t("Voucher rejected.", "अस्वीकार।"))} className="rounded border border-red-300 px-3 py-1 font-semibold text-red-700">{t("Reject", "अस्वीकार")}</button>
                </div>
              )}
              {v.status === "approved" && (
                <div className="flex flex-wrap gap-2">
                  <select value={vpMode[v.id] || "cash"} onChange={(e) => setVpMode((p) => ({ ...p, [v.id]: e.target.value }))} className="min-h-[34px] rounded border border-slate-300 bg-white px-2">
                    <option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option><option value="cheque">Cheque</option>
                  </select>
                  <input value={vpRef[v.id] || ""} onChange={(e) => setVpRef((p) => ({ ...p, [v.id]: e.target.value }))} placeholder={t("Payment ref / slip", "भुगतान संदर्भ")} className="min-h-[34px] rounded border border-slate-300 px-2 font-mono" />
                  <button type="button" onClick={() => onAction({ action: "record_vendor_payment", voucherId: v.id, mode: vpMode[v.id] || "cash", externalRef: vpRef[v.id] || "CASHSLIP", paidDate: v.expense_date, amountPaise: v.amount_paise }, t("Vendor payment recorded.", "भुगतान दर्ज हुआ।"))} className="rounded bg-[#183451] px-3 py-1 font-semibold text-white">{t("Record paid (no bank transfer sent)", "भुगतान दर्ज करें")}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {section === "periods" && (
        <div className="space-y-4">
          <form onSubmit={async (e) => { e.preventDefault(); const oc = requireAmountPaise(obCash, t("opening cash", "प्रारंभिक नकद"), true); if (oc === null) return; const ob = requireAmountPaise(obBank, t("opening bank", "प्रारंभिक बैंक"), true); if (ob === null) return; await onAction({ action: "propose_opening_balance", effectiveDate: obDate, openingCashPaise: oc, openingBankPaise: ob, reason: obReason }, t("Opening balance draft saved for approval.", "प्रारंभिक शेष प्रस्ताव सहेजा गया।")); }} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="font-bold text-[#183451]">{t("Initial opening balances (requires 2nd-person approval)", "प्रारंभिक शेष")}</h3>
            <div className="grid gap-2 sm:grid-cols-4">
              <input type="date" required value={obDate} onChange={(e) => setObDate(e.target.value)} className="min-h-[40px] rounded border border-slate-300 px-2 text-sm" />
              <input type="number" step="0.01" min="0" required value={obCash} onChange={(e) => setObCash(e.target.value)} placeholder="Cash ₹" className="min-h-[40px] rounded border border-slate-300 px-2 text-sm" />
              <input type="number" step="0.01" min="0" required value={obBank} onChange={(e) => setObBank(e.target.value)} placeholder="Bank ₹" className="min-h-[40px] rounded border border-slate-300 px-2 text-sm" />
              <input required value={obReason} onChange={(e) => setObReason(e.target.value)} placeholder={t("Source / reason", "कारण")} className="min-h-[40px] rounded border border-slate-300 px-2 text-sm" />
            </div>
            <button type="submit" className="min-h-[40px] rounded-lg border border-[#183451] px-4 text-xs font-semibold text-[#183451]">{t("Propose opening balance", "प्रारंभिक शेष प्रस्तावित करें")}</button>
            {ops.openingBalances.map((ob) => (
              <div key={ob.id} className="rounded bg-[#f3f6fa] p-2.5 text-xs flex flex-wrap justify-between items-center gap-2">
                <span>{ob.effective_date} · Cash {formatINR(ob.opening_cash_paise)} · Bank {formatINR(ob.opening_bank_paise)} · <strong className="capitalize">{ob.status}</strong></span>
                {ob.status === "draft" && (
                  <button type="button" onClick={() => onAction({ action: "approve_opening_balance", openingBalanceId: ob.id }, t("Opening balance approved.", "प्रारंभिक शेष मंज़ूर।"))} className="rounded bg-emerald-700 px-3 py-1 font-semibold text-white">{t("Approve (2nd person)", "मंज़ूर करें")}</button>
                )}
              </div>
            ))}
          </form>

          {Array.isArray(ops.report.summary.unclosedPriorDates) && (ops.report.summary.unclosedPriorDates as string[]).length > 0 && (
            <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
              <strong>{t("Earlier unclosed day(s) carried forward:", "पूर्ववर्ती अनबंद दिन आगे लाए गए:")}</strong>{" "}
              {(ops.report.summary.unclosedPriorDates as string[]).join(", ")}.{" "}
              {t("Close those dates first before finalizing this day/month close.", "इस अवधि को बंद करने से पहले इन तिथियों को बंद करें।")}
            </div>
          )}

          <form onSubmit={submitClosePeriod} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="font-bold text-[#183451]">{t("Authoritative day / month close (computed by database)", "दिन / माह बंद करें")}</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <input type="date" required value={cpStart} onChange={(e) => setCpStart(e.target.value)} className="min-h-[40px] rounded border border-slate-300 px-2 text-sm" />
              <input type="date" required value={cpEnd} onChange={(e) => setCpEnd(e.target.value)} className="min-h-[40px] rounded border border-slate-300 px-2 text-sm" />
              <select value={cpType} onChange={(e) => setCpType(e.target.value as "day" | "month")} className="min-h-[40px] rounded border border-slate-300 bg-white px-2 text-sm">
                <option value="day">{t("Day close", "दिन बंद")}</option><option value="month">{t("Month close", "माह बंद")}</option>
              </select>
            </div>
            <label className="inline-flex items-center gap-2 text-xs">
              <input type="checkbox" checked={cpCashApplicable} onChange={(e) => setCpCashApplicable(e.target.checked)} />
              {t("Cash counter count applies to this period", "इस अवधि पर नकद गिनती लागू है")}
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              {cpCashApplicable ? (
                <input required type="number" step="0.01" min="0" value={cpCountedCash} onChange={(e) => setCpCountedCash(e.target.value)} placeholder={t("Actual counted physical cash (₹ — never blank)", "वास्तविक गिना हुआ नकद (₹)")} className="min-h-[40px] rounded border border-slate-300 px-3 text-sm" />
              ) : (
                <input required value={cpNaReason} onChange={(e) => setCpNaReason(e.target.value)} placeholder={t("Why no cash count is needed", "नकद गिनती क्यों आवश्यक नहीं है")} className="min-h-[40px] rounded border border-slate-300 px-3 text-sm" />
              )}
              <input value={cpBankRef} onChange={(e) => setCpBankRef(e.target.value)} placeholder={t("Bank statement reconciliation ref (required if bank activity)", "बैंक मिलान संदर्भ")} className="min-h-[40px] rounded border border-slate-300 px-3 text-sm font-mono" />
            </div>
            <input value={cpNote} onChange={(e) => setCpNote(e.target.value)} placeholder={t("Explanation / recount note", "व्याख्या / पुनः गिनती टिप्पणी")} className="min-h-[40px] w-full rounded border border-slate-300 px-3 text-sm" />
            <button type="submit" className="min-h-[40px] rounded-lg bg-[#183451] px-5 text-xs font-semibold text-white">{t("Close period & freeze snapshot", "अवधि बंद करें")}</button>
          </form>

          {ops.closePeriods.map((cp) => (
            <div key={cp.id} className="rounded-xl border border-slate-200 bg-white p-4 text-xs space-y-2">
              <div className="flex flex-wrap justify-between gap-2">
                <span><strong>{cp.period_start} → {cp.period_end}</strong> (rev #{cp.revision_no}) · Cash {formatINR(cp.closing_cash_paise)} · Bank {formatINR(cp.closing_bank_paise)}</span>
                <span className="font-semibold capitalize">{cp.status}</span>
              </div>
              {cp.status === "closed" && (
                <div className="flex gap-2">
                  <input value={reopenReason[cp.id] || ""} onChange={(e) => setReopenReason((p) => ({ ...p, [cp.id]: e.target.value }))} placeholder={t("Required reason to reopen", "दोबारा खोलने का कारण")} className="min-h-[34px] flex-1 rounded border border-slate-300 px-2" />
                  <button type="button" onClick={() => onAction({ action: "reopen_period", periodId: cp.id, reason: reopenReason[cp.id] || "" }, t("Period reopened; original snapshot preserved.", "अवधि पुनः खुली।"))} className="rounded border border-amber-400 px-3 py-1 font-semibold text-amber-900">{t("Reopen", "पुनः खोलें")}</button>
                </div>
              )}
            </div>
          ))}

          {ops.closePeriodRevisions.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
              <h4 className="text-xs font-bold text-[#183451]">{t("Immutable close & discrepancy history", "अपरिवर्तनीय बंद व अंतर इतिहास")}</h4>
              {ops.closePeriodRevisions.map((rv) => (
                <p key={rv.id} className="text-xs rounded bg-[#f3f6fa] p-2">
                  <strong>#{rv.revision_no} {rv.action.replace("_", " ")}</strong> · {rv.period_start} · Expected {formatINR(rv.expected_cash_paise)} · Counted {rv.counted_cash_paise !== null ? formatINR(rv.counted_cash_paise) : "N/A"} {rv.cash_variance_paise ? `· Var ${formatINR(rv.cash_variance_paise)}` : ""} {rv.explanation ? `· ${rv.explanation}` : ""}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
