"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  FileUp,
  Printer,
  RefreshCw,
  ReceiptIndianRupee,
  Download,
  AlertCircle,
  MessageSquareMore,
  XCircle,
} from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import { formatINR } from "@/lib/finance/format";

interface SuggestedCredit {
  id: string;
  original_ref: string | null;
  amount_paise: number;
  settled_at: string;
  reference_reliable: boolean;
  alreadyUsed: boolean;
  amountMatch: boolean;
}

interface ClaimRow {
  id: string;
  tracking_code: string;
  original_ref: string;
  method: string;
  amount_paise: number;
  transfer_date: string;
  status: string;
  version: number;
  hasProof: boolean;
  duplicateRefCount: number;
  review_reason: string | null;
  suggestedCredits: SuggestedCredit[];
}

interface OpsData {
  asOfDateIst: string;
  report: {
    byModePaise: { cash: number; bank_transfer: number; upi: number; cheque: number };
    trialDay: {
      openingPaise: number;
      grossCollectionsPaise: number;
      netCollectionsPaise: number;
      reversalsPaise: number;
      refundsDebitedPaise: number;
      expensesPaidPaise: number;
      expectedClosingPaise: number;
      variancePaise: number;
    };
    journalTotalDebitPaise: number;
    journalTotalCreditPaise: number;
    journalImbalancePaise: number;
  };
  cashSessions: Array<{ id: string; session_date: string; opening_paise: number; expected_closing_paise: number; counted_closing_paise: number | null; variance_paise: number | null; status: string }>;
  cheques: Array<{ id: string; cheque_number_masked: string; bank_name: string; cheque_date: string; amount_paise: number; status: string }>;
  reversals: Array<{ id: string; payment_id: string; amount_paise: number; reason: string; status: string }>;
  refunds: Array<{ id: string; payment_id: string; amount_paise: number; reason: string; status: string; bank_debit_ref: string | null }>;
  closePeriods: Array<{ id: string; period_start: string; period_end: string; period_type: string; status: string; opening_paise: number; closing_paise: number; unexplained_variance_paise: number }>;
  vouchers: Array<{ id: string; voucher_no: string; budget_head: string; payee_name: string; amount_paise: number; status: string }>;
}

interface DestOpt { id: string; beneficiary_name: string; account_number_masked: string; status: string }

export default function StaffFinancePage() {
  const { t } = useOfficeLocale();
  const [tab, setTab] = useState<"verify" | "statements" | "ops" | "reports">("verify");
  const [claims, setClaims] = useState<ClaimRow[]>([]);
  const [ops, setOps] = useState<OpsData | null>(null);
  const [dests, setDests] = useState<DestOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedCreditByClaim, setSelectedCreditByClaim] = useState<Record<string, string>>({});
  const [reasonByClaim, setReasonByClaim] = useState<Record<string, string>>({});
  const [allowCreditByClaim, setAllowCreditByClaim] = useState<Record<string, boolean>>({});

  // Bank statement CSV import
  const [stmtDestId, setStmtDestId] = useState("");
  const [csvText, setCsvText] = useState("");
  const [csvPreview, setCsvPreview] = useState<{ batchId: string; summary: Record<string, number> } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cR, oR, dR] = await Promise.all([
        fetch("/api/v1/finance/claims", { credentials: "same-origin", cache: "no-store" }),
        fetch("/api/v1/finance/operations", { credentials: "same-origin", cache: "no-store" }),
        fetch("/api/v1/finance/destinations", { credentials: "same-origin", cache: "no-store" }),
      ]);
      if (cR.ok) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const j: any = await cR.json();
        setClaims(j.items ?? []);
      }
      if (oR.ok) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const j: any = await oR.json();
        setOps(j);
      }
      if (dR.ok) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const j: any = await dR.json();
        setDests(j.items ?? []);
      }
      if (!cR.ok && !oR.ok) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const errJson: any = await cR.json().catch(() => null);
        setError(errJson?.message || t("You do not have permission to open the finance verification desk.", "आपको भुगतान सत्यापन पटल खोलने की अनुमति नहीं है।"));
      }
    } catch {
      setError(t("Unable to load finance data right now.", "लेखा जानकारी लोड नहीं हो सकी।"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const handleDecision = async (claim: ClaimRow, action: "verify" | "clarification" | "reject") => {
    const reason = (reasonByClaim[claim.id] || "").trim();
    if (reason.length < 3) {
      setError(t("Write a short note explaining your decision.", "अपने निर्णय के लिए एक संक्षिप्त टिप्पणी लिखें।"));
      return;
    }
    setError(null);
    setNotice(null);
    const body =
      action === "verify"
        ? {
            action: "verify",
            matchedCreditId: selectedCreditByClaim[claim.id] || claim.suggestedCredits.find((s) => !s.alreadyUsed && s.amountMatch)?.id,
            expectedVersion: claim.version,
            reason,
            allowUnappliedCredit: Boolean(allowCreditByClaim[claim.id]),
            idempotencyKey: `verify-${claim.id}-v${claim.version}`,
          }
        : { action, expectedVersion: claim.version, reason };

    if (action === "verify" && !body.matchedCreditId) {
      setError(t("Select an independently confirmed bank entry before verifying.", "पुष्टि से पहले स्वतंत्र रूप से दर्ज बैंक प्रविष्टि चुनें।"));
      return;
    }
    const res = await fetch(`/api/v1/finance/claims/${claim.id}/decision`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      setError(data?.message || t("Could not record verification decision.", "निर्णय सहेजा नहीं जा सका।"));
    } else {
      setNotice(
        action === "verify"
          ? t(`Confirmed and posted. Receipt ${data?.result?.receiptNumber || "issued"}.`, `पुष्टि पूर्ण। रसीद ${data?.result?.receiptNumber || "जारी"} हुई।`)
          : t("Claim status updated.", "दावे की स्थिति अपडेट हुई।")
      );
      await load();
    }
  };

  const handleCsvPreview = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const res = await fetch("/api/v1/finance/statement-batches", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "preview", destinationId: stmtDestId, filename: "bank-statement.csv", csvText }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      setError(data?.message || t("Could not read CSV statement.", "CSV विवरण पढ़ा नहीं जा सका।"));
    } else {
      setCsvPreview({ batchId: data.batchId, summary: data.summary });
    }
  };

  const handleCsvCommit = async () => {
    if (!csvPreview) return;
    setError(null);
    const res = await fetch("/api/v1/finance/statement-batches", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "commit", batchId: csvPreview.batchId }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      setError(data?.message || t("Could not save bank credits.", "बैंक क्रेडिट सहेजे नहीं जा सके।"));
    } else {
      setNotice(t(`Added ${data.insertedCredits} bank credits (${data.skippedDuplicates} duplicates skipped).`, `${data.insertedCredits} बैंक क्रेडिट जोड़े गए (${data.skippedDuplicates} दोहराव छोड़े गए)।`));
      setCsvPreview(null);
      setCsvText("");
      await load();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 print:hidden">
        <div>
          <h1 className="font-heading text-2xl font-bold text-[#183451] flex items-center gap-2">
            <ReceiptIndianRupee className="h-6 w-6 text-[#c59b27]" aria-hidden="true" />
            {t("Verify payments & accounts", "भुगतान सत्यापन व लेखा")}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {t("Compare reported transfers beside bank entries. Suggestions never post automatically.", "बताए गए ट्रांसफ़र की तुलना बैंक प्रविष्टि से करें। सुझाव कभी अपने-आप पोस्ट नहीं होते।")}
          </p>
        </div>
        <button type="button" onClick={load} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-[#183451]">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {t("Refresh", "ताज़ा करें")}
        </button>
      </div>

      <div className="flex flex-wrap gap-2 print:hidden" role="tablist">
        {[
          { id: "verify", label: t("Verify payments", "भुगतान जाँचें") },
          { id: "statements", label: t("Bank statement CSV", "बैंक स्टेटमेंट CSV") },
          { id: "ops", label: t("Cash, cheques & corrections", "नकद, चेक व सुधार") },
          { id: "reports", label: t("Reports & trial-day sheet", "रिपोर्ट व ट्रायल-डे पत्रक") },
        ].map((item) => (
          <button
            key={item.id}
            role="tab"
            aria-selected={tab === item.id}
            type="button"
            onClick={() => setTab(item.id as typeof tab)}
            className={`min-h-[44px] rounded-xl px-4 text-sm font-semibold ${
              tab === item.id ? "bg-[#183451] text-white" : "border border-slate-200 bg-white text-[#183451]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 print:hidden">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 print:hidden">{notice}</div>}

      {tab === "verify" && (
        <section className="space-y-4">
          {loading ? (
            <p className="text-sm text-slate-500">{t("Loading queue…", "सूची लोड हो रही है…")}</p>
          ) : claims.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
              {t("No payment claims are waiting right now.", "इस समय कोई भुगतान दावा प्रतीक्षित नहीं है।")}
            </div>
          ) : (
            claims.map((cl) => (
              <div key={cl.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs text-slate-500">{cl.tracking_code} · {cl.method.toUpperCase()}</p>
                    <p className="text-lg font-bold text-[#183451]">{formatINR(cl.amount_paise)} · <span className="font-mono text-sm">{cl.original_ref}</span></p>
                    <p className="text-xs text-slate-600">{t("Reported date:", "ट्रांसफ़र तिथि:")} {cl.transfer_date}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {cl.duplicateRefCount > 1 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
                        <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("Duplicate ref — review carefully", "दोहरा संदर्भ")}
                      </span>
                    )}
                    <span className="rounded-full bg-[#f3f6fa] border border-slate-200 px-3 py-1 text-xs font-semibold capitalize">{cl.status}</span>
                  </div>
                </div>

                {/* Side-by-side suggested bank entries */}
                <div className="rounded-lg bg-[#f3f6fa] p-3 space-y-2 text-sm">
                  <p className="text-xs font-semibold text-[#183451]">{t("Matching bank credits", "मिलते-जुलते बैंक क्रेडिट")}</p>
                  {cl.suggestedCredits.length === 0 ? (
                    <p className="text-xs text-slate-600">{t("No matching bank entry imported yet. Do not verify until confirmed on bank statement.", "अभी कोई बैंक प्रविष्टि नहीं मिली। बैंक पुष्टि के बिना सत्यापित न करें।")}</p>
                  ) : (
                    cl.suggestedCredits.map((cr) => (
                      <label key={cr.id} className="flex items-center gap-2 text-xs rounded bg-white p-2 border border-slate-200">
                        <input
                          type="radio"
                          name={`credit-${cl.id}`}
                          disabled={cr.alreadyUsed}
                          checked={selectedCreditByClaim[cl.id] === cr.id}
                          onChange={() => setSelectedCreditByClaim((p) => ({ ...p, [cl.id]: cr.id }))}
                        />
                        <span className="font-mono">{cr.original_ref || "NO-REF"}</span>
                        <span>· {formatINR(cr.amount_paise)}</span>
                        <span>· {cr.settled_at}</span>
                        {cr.alreadyUsed && <span className="text-red-700 font-semibold">{t("(Already used)", "(उपयोग किया जा चुका)")}</span>}
                        {!cr.amountMatch && <span className="text-amber-800 font-semibold">{t("(Amount mismatch)", "(राशि अंतर)")}</span>}
                      </label>
                    ))
                  )}
                </div>

                {["submitted", "reviewing", "clarification"].includes(cl.status) && (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={reasonByClaim[cl.id] || ""}
                      onChange={(e) => setReasonByClaim((p) => ({ ...p, [cl.id]: e.target.value }))}
                      placeholder={t("Verification note / question for family", "सत्यापन टिप्पणी / परिवार से प्रश्न")}
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                    />
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                      <input type="checkbox" checked={Boolean(allowCreditByClaim[cl.id])} onChange={(e) => setAllowCreditByClaim((p) => ({ ...p, [cl.id]: e.target.checked }))} />
                      {t("Approved policy: keep any excess above selected bills as unapplied credit", "स्वीकृत नीति: अतिरिक्त राशि को क्रेडिट के रूप में रखें")}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => handleDecision(cl, "verify")} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-xs font-semibold text-white">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("Match & confirm receipt", "मिलान व रसीद जारी करें")}
                      </button>
                      <button type="button" onClick={() => handleDecision(cl, "clarification")} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-400 px-4 text-xs font-semibold text-amber-900">
                        <MessageSquareMore className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("Ask for details", "विवरण माँगें")}
                      </button>
                      <button type="button" onClick={() => handleDecision(cl, "reject")} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-red-300 px-4 text-xs font-semibold text-red-700">
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("Reject", "अस्वीकार करें")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      )}

      {tab === "statements" && (
        <form onSubmit={handleCsvPreview} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h2 className="text-lg font-bold text-[#183451] flex items-center gap-2">
            <FileUp className="h-5 w-5 text-[#c59b27]" aria-hidden="true" />
            {t("Import bank statement CSV (staged preview)", "बैंक स्टेटमेंट CSV आयात")}
          </h2>
          <label className="block text-sm font-medium">
            {t("Receiving account", "प्राप्ति खाता")}
            <select required value={stmtDestId} onChange={(e) => setStmtDestId(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3">
              <option value="">{t("Choose receiving account", "खाता चुनें")}</option>
              {dests.map((d) => <option key={d.id} value={d.id}>{d.beneficiary_name} ({d.account_number_masked})</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">
            {t("Paste CSV rows (Date, Reference, Narration, Credit, Debit)", "CSV पंक्तियाँ पेस्ट करें")}
            <textarea required rows={6} value={csvText} onChange={(e) => setCsvText(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-3 font-mono text-xs" placeholder="Date,Reference,Narration,Credit,Debit" />
          </label>
          <div className="flex flex-wrap gap-3">
            <button type="submit" className="min-h-[44px] rounded-xl border border-[#183451] px-5 text-sm font-semibold text-[#183451]">
              {t("Preview & check duplicates", "पूर्वावलोकन व दोहराव जाँच")}
            </button>
            {csvPreview && (
              <button type="button" onClick={handleCsvCommit} className="min-h-[44px] rounded-xl bg-[#183451] px-5 text-sm font-semibold text-white">
                {t("Confirm & save bank credits", "पुष्टि कर बैंक क्रेडिट सहेजें")}
              </button>
            )}
          </div>
          {csvPreview && (
            <div className="rounded-lg bg-[#f3f6fa] p-4 grid gap-3 sm:grid-cols-5 text-sm">
              <div><span className="text-xs text-slate-500 block">{t("Total rows", "कुल पंक्तियाँ")}</span><strong>{csvPreview.summary.totalRows}</strong></div>
              <div><span className="text-xs text-slate-500 block">{t("Credits", "क्रेडिट")}</span><strong>{csvPreview.summary.creditRows}</strong></div>
              <div><span className="text-xs text-slate-500 block">{t("Debits ignored", "डेबिट छोड़े गए")}</span><strong>{csvPreview.summary.debitRows}</strong></div>
              <div><span className="text-xs text-slate-500 block">{t("Duplicates", "दोहराव")}</span><strong>{csvPreview.summary.duplicateRows}</strong></div>
              <div><span className="text-xs text-slate-500 block">{t("Errors", "त्रुटियाँ")}</span><strong>{csvPreview.summary.errorRows}</strong></div>
            </div>
          )}
        </form>
      )}

      {tab === "ops" && ops && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <h2 className="font-bold text-[#183451]">{t("Cash counter sessions", "नकद काउंटर सत्र")}</h2>
            {ops.cashSessions.length === 0 ? <p className="text-sm text-slate-600">{t("No cash sessions recorded yet.", "कोई नकद सत्र दर्ज नहीं है।")}</p> : ops.cashSessions.map((s) => (
              <div key={s.id} className="rounded bg-[#f3f6fa] p-3 text-xs flex justify-between">
                <span>{s.session_date} · {t("Expected", "अपेक्षित")}: {formatINR(s.expected_closing_paise)}</span>
                <span className="font-semibold capitalize">{s.status.replace("_", " ")}</span>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <h2 className="font-bold text-[#183451]">{t("Pending cheques", "लंबित चेक")}</h2>
            {ops.cheques.length === 0 ? <p className="text-sm text-slate-600">{t("No cheques recorded yet.", "कोई चेक दर्ज नहीं है।")}</p> : ops.cheques.map((c) => (
              <div key={c.id} className="rounded bg-[#f3f6fa] p-3 text-xs flex justify-between">
                <span>{c.cheque_number_masked} · {c.bank_name} · {formatINR(c.amount_paise)}</span>
                <span className="font-semibold capitalize">{c.status}</span>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <h2 className="font-bold text-[#183451]">{t("Reversals", "उलटाव (Reversals)")}</h2>
            {ops.reversals.length === 0 ? <p className="text-sm text-slate-600">{t("No reversals recorded.", "कोई उलटाव दर्ज नहीं है।")}</p> : ops.reversals.map((r) => (
              <div key={r.id} className="rounded bg-[#f3f6fa] p-3 text-xs flex justify-between">
                <span>{formatINR(r.amount_paise)} · {r.reason}</span>
                <span className="font-semibold capitalize">{r.status}</span>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <h2 className="font-bold text-[#183451]">{t("Refunds (3-person control)", "रिफ़ंड (3-व्यक्ति नियंत्रण)")}</h2>
            {ops.refunds.length === 0 ? <p className="text-sm text-slate-600">{t("No refunds recorded.", "कोई रिफ़ंड दर्ज नहीं है।")}</p> : ops.refunds.map((r) => (
              <div key={r.id} className="rounded bg-[#f3f6fa] p-3 text-xs flex justify-between">
                <span>{formatINR(r.amount_paise)} · {r.reason}</span>
                <span className="font-semibold capitalize">{r.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "reports" && ops && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 print:border-0 print:p-0">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-heading text-xl font-bold text-[#183451]">
                {t("Trial-day reconciliation worksheet", "ट्रायल-डे मिलान पत्रक")}
              </h2>
              <p className="text-xs text-slate-600">SKP Sainik Public School · Vill. Manihari, Deoria Road, Salempur, Deoria, UP 274509 · IST cut-off: {ops.asOfDateIst}</p>
            </div>
            <div className="flex gap-2 print:hidden">
              <button type="button" onClick={() => window.print()} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-[#183451]">
                <Printer className="h-4 w-4" aria-hidden="true" />
                {t("Print A4", "A4 प्रिंट")}
              </button>
              <a href="/api/v1/finance/operations?export=journal_csv" download className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#183451] px-3 text-xs font-semibold text-white">
                <Download className="h-4 w-4" aria-hidden="true" />
                {t("Export journal CSV", "जर्नल CSV")}
              </a>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-4 text-sm">
            <div className="rounded-lg border border-slate-200 p-3"><span className="text-xs text-slate-500 block">UPI</span><strong>{formatINR(ops.report.byModePaise.upi)}</strong></div>
            <div className="rounded-lg border border-slate-200 p-3"><span className="text-xs text-slate-500 block">{t("Bank transfer", "बैंक ट्रांसफ़र")}</span><strong>{formatINR(ops.report.byModePaise.bank_transfer)}</strong></div>
            <div className="rounded-lg border border-slate-200 p-3"><span className="text-xs text-slate-500 block">{t("Cash", "नकद")}</span><strong>{formatINR(ops.report.byModePaise.cash)}</strong></div>
            <div className="rounded-lg border border-slate-200 p-3"><span className="text-xs text-slate-500 block">{t("Cheque (cleared)", "चेक (क्लीयर)")}</span><strong>{formatINR(ops.report.byModePaise.cheque)}</strong></div>
          </div>

          <table className="w-full text-sm border border-slate-200">
            <tbody className="divide-y divide-slate-200">
              <tr><td className="p-3">{t("Gross collections", "कुल संग्रह")}</td><td className="p-3 text-right font-mono">{formatINR(ops.report.trialDay.grossCollectionsPaise)}</td></tr>
              <tr><td className="p-3">{t("Posted reversals", "उलटाव")}</td><td className="p-3 text-right font-mono">−{formatINR(ops.report.trialDay.reversalsPaise)}</td></tr>
              <tr><td className="p-3">{t("Confirmed refunded bank debits", "पुष्ट रिफ़ंड डेबिट")}</td><td className="p-3 text-right font-mono">−{formatINR(ops.report.trialDay.refundsDebitedPaise)}</td></tr>
              <tr className="bg-[#f3f6fa] font-bold"><td className="p-3">{t("Net collections", "शुद्ध संग्रह")}</td><td className="p-3 text-right font-mono">{formatINR(ops.report.trialDay.netCollectionsPaise)}</td></tr>
              <tr><td className="p-3">{t("Journal imbalance (must be ₹0)", "जर्नल अंतर (₹0 होना चाहिए)")}</td><td className="p-3 text-right font-mono">{formatINR(Math.abs(ops.report.journalImbalancePaise))}</td></tr>
              <tr><td className="p-3">{t("Unexplained day-close variance", "दिन-बंद अंतर")}</td><td className="p-3 text-right font-mono">{formatINR(Math.abs(ops.report.trialDay.variancePaise))}</td></tr>
            </tbody>
          </table>

          <div className="hidden print:grid grid-cols-3 gap-6 pt-12 text-xs text-slate-700">
            <div className="border-t border-slate-400 pt-2">Cashier Signature</div>
            <div className="border-t border-slate-400 pt-2">Accountant Signature</div>
            <div className="border-t border-slate-400 pt-2">Principal / Director Approval</div>
          </div>
        </section>
      )}
    </div>
  );
}
