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
  FileText,
} from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import { formatINR } from "@/lib/finance/format";
import { FinanceOpsPanels, type OpsFullPayload } from "@/components/finance/FinanceOpsPanels";
import { ReceiptPrintView, type PrintableReceiptData } from "@/components/finance/ReceiptPrintView";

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

interface DestOpt { id: string; beneficiary_name: string; account_number_masked: string; status: string }

export default function StaffFinancePage() {
  const { t, locale } = useOfficeLocale();
  const [tab, setTab] = useState<"verify" | "statements" | "ops" | "reports">("verify");
  const [claimFilter, setClaimFilter] = useState<string>("all");
  const [claims, setClaims] = useState<ClaimRow[]>([]);
  const [ops, setOps] = useState<OpsFullPayload | null>(null);
  const [dests, setDests] = useState<DestOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [printReceipt, setPrintReceipt] = useState<PrintableReceiptData | null>(null);

  const [reportStart, setReportStart] = useState("");
  const [reportEnd, setReportEnd] = useState("");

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
      const qs = reportStart && reportEnd ? `?periodStart=${encodeURIComponent(reportStart)}&periodEnd=${encodeURIComponent(reportEnd)}` : "";
      const cQs = claimFilter !== "all" ? `?status=${encodeURIComponent(claimFilter)}` : "";
      const [cR, oR, dR] = await Promise.all([
        fetch(`/api/v1/finance/claims${cQs}`, { credentials: "same-origin", cache: "no-store" }),
        fetch(`/api/v1/finance/operations${qs}`, { credentials: "same-origin", cache: "no-store" }),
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
        if (!reportStart) setReportStart(j.periodStart);
        if (!reportEnd) setReportEnd(j.periodEnd);
      } else {
        setOps(null);
      }
      if (dR.ok) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const j: any = await dR.json();
        setDests(j.items ?? []);
      }
      if (!cR.ok && !oR.ok) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const errJson: any = await oR.json().catch(() => null);
        setError(errJson?.message || t("You do not have permission to open the finance verification desk.", "आपको भुगतान सत्यापन पटल खोलने की अनुमति नहीं है।"));
      }
    } catch {
      setError(t("Unable to load finance data right now. Do not assume balances are zero.", "लेखा जानकारी लोड नहीं हो सकी।"));
    } finally {
      setLoading(false);
    }
  }, [t, claimFilter, reportStart, reportEnd]);

  useEffect(() => {
    load();
  }, [load]);

  const handleOpsAction = async (body: Record<string, unknown>, okMessage: string): Promise<boolean> => {
    setError(null);
    setNotice(null);
    const res = await fetch("/api/v1/finance/operations", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      setError(data?.message || t("Operation could not be completed.", "कार्य पूरा नहीं हो सका।"));
      await load();
      return false;
    }
    setNotice(okMessage);
    if (data?.result?.receiptId) {
      await openReceipt(data.result.receiptId);
    }
    await load();
    return true;
  };

  const openReceipt = async (receiptId: string) => {
    setError(null);
    const res = await fetch(`/api/v1/receipts/${receiptId}`, { credentials: "same-origin", cache: "no-store" });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    if (!res.ok) setError(data?.message || t("Receipt unavailable.", "रसीद उपलब्ध नहीं है।"));
    else setPrintReceipt(data.receipt);
  };

  const openProof = async (claimId: string) => {
    setError(null);
    const res = await fetch(`/api/v1/payment-claims/proof?claimId=${encodeURIComponent(claimId)}`, { credentials: "same-origin", cache: "no-store" });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data?.signedUrl) setError(data?.message || t("Proof file unavailable.", "भुगतान प्रमाण उपलब्ध नहीं है।"));
    else window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };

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
      if (data?.result?.receiptId) await openReceipt(data.result.receiptId);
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
    if (!res.ok) setError(data?.message || t("Could not read CSV statement.", "CSV विवरण पढ़ा नहीं जा सका।"));
    else setCsvPreview({ batchId: data.batchId, summary: data.summary });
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
    if (!res.ok) setError(data?.message || t("Could not save bank credits.", "बैंक क्रेडिट सहेजे नहीं जा सके।"));
    else {
      setNotice(t(`Added ${data.insertedCredits} bank credits (${data.skippedDuplicates} duplicates skipped).`, `${data.insertedCredits} बैंक क्रेडिट जोड़े गए (${data.skippedDuplicates} दोहराव छोड़े गए)।`));
      setCsvPreview(null);
      setCsvText("");
      await load();
    }
  };

  const exportUrl = `/api/v1/finance/operations?export=journal_csv&periodStart=${encodeURIComponent(reportStart || ops?.periodStart || "")}&periodEnd=${encodeURIComponent(reportEnd || ops?.periodEnd || "")}`;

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

      {printReceipt && (
        <ReceiptPrintView receipt={printReceipt} hi={locale === "hi"} onClose={() => setPrintReceipt(null)} />
      )}

      {tab === "verify" && (
        <section className="space-y-4 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-medium text-slate-600">
              {t("Filter status:", "स्थिति:")}
              <select value={claimFilter} onChange={(e) => setClaimFilter(e.target.value)} className="ml-2 min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs">
                <option value="all">{t("All claims", "सभी दावे")}</option>
                <option value="submitted">{t("Submitted", "जमा")}</option>
                <option value="reviewing">{t("Reviewing", "समीक्षाधीन")}</option>
                <option value="clarification">{t("Clarification", "स्पष्टीकरण")}</option>
                <option value="verified">{t("Verified", "सत्यापित")}</option>
                <option value="rejected">{t("Rejected", "अस्वीकृत")}</option>
              </select>
            </label>
          </div>
          {loading ? (
            <p className="text-sm text-slate-500">{t("Loading queue…", "सूची लोड हो रही है…")}</p>
          ) : claims.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
              {t("No payment claims match this filter right now.", "इस फ़िल्टर के लिए कोई भुगतान दावा नहीं है।")}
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
                  <div className="flex flex-wrap items-center gap-2">
                    {cl.hasProof && (
                      <button type="button" onClick={() => openProof(cl.id)} className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-[#183451]">
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("View private proof (60s)", "प्रमाण देखें")}
                      </button>
                    )}
                    {cl.duplicateRefCount > 1 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
                        <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("Duplicate ref — review carefully", "दोहरा संदर्भ")}
                      </span>
                    )}
                    <span className="rounded-full bg-[#f3f6fa] border border-slate-200 px-3 py-1 text-xs font-semibold capitalize">{cl.status}</span>
                  </div>
                </div>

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
        <form onSubmit={handleCsvPreview} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 print:hidden">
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
        <div className="print:hidden">
          <FinanceOpsPanels ops={ops} onAction={handleOpsAction} onPrintReceiptId={openReceipt} />
        </div>
      )}

      {tab === "reports" && ops && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 print:border-0 print:p-0">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-heading text-xl font-bold text-[#183451]">
                {t("Trial-day reconciliation & management report", "ट्रायल-डे मिलान व प्रबंधन रिपोर्ट")}
              </h2>
              <p className="text-xs text-slate-600">
                SKP Sainik Public School · Vill. Manihari, Deoria Road, Salempur, Deoria, UP 274509 · {ops.periodStart} → {ops.periodEnd} (IST) · Refreshed {ops.refreshedAt.slice(0, 19).replace("T", " ")} UTC
              </p>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden items-center">
              <input type="date" value={reportStart} onChange={(e) => setReportStart(e.target.value)} aria-label={t("Start date", "प्रारंभ तिथि")} className="min-h-[38px] rounded border border-slate-300 px-2 text-xs" />
              <input type="date" value={reportEnd} onChange={(e) => setReportEnd(e.target.value)} aria-label={t("End date", "अंतिम तिथि")} className="min-h-[38px] rounded border border-slate-300 px-2 text-xs" />
              <button type="button" onClick={() => window.print()} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-[#183451]">
                <Printer className="h-4 w-4" aria-hidden="true" />
                {t("Print A4", "A4 प्रिंट")}
              </button>
              <a href={exportUrl} download className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#183451] px-3 text-xs font-semibold text-white">
                <Download className="h-4 w-4" aria-hidden="true" />
                {t("Export full journal lines CSV", "पूर्ण जर्नल लाइन CSV")}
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
              <tr><td className="p-3">{t("Opening cash / bank", "प्रारंभिक नकद / बैंक")}</td><td className="p-3 text-right font-mono">{formatINR(ops.report.trialDay.openingCashPaise)} / {formatINR(ops.report.trialDay.openingBankPaise)}</td></tr>
              <tr><td className="p-3">{t("Gross collections", "कुल संग्रह")}</td><td className="p-3 text-right font-mono">{formatINR(ops.report.trialDay.grossCollectionsPaise)}</td></tr>
              <tr><td className="p-3">{t("Posted reversals", "उलटाव")}</td><td className="p-3 text-right font-mono">−{formatINR(ops.report.trialDay.reversalsPaise)}</td></tr>
              <tr><td className="p-3">{t("Confirmed refunded bank debits", "पुष्ट रिफ़ंड डेबिट")}</td><td className="p-3 text-right font-mono">−{formatINR(ops.report.trialDay.refundsDebitedPaise)}</td></tr>
              <tr className="bg-[#f3f6fa] font-bold"><td className="p-3">{t("Net collections", "शुद्ध संग्रह")}</td><td className="p-3 text-right font-mono">{formatINR(ops.report.trialDay.netCollectionsPaise)}</td></tr>
              <tr><td className="p-3">{t("Paid vendor expenses", "भुगतान किए गए व्यय")}</td><td className="p-3 text-right font-mono">−{formatINR(ops.report.trialDay.expensesPaidPaise)}</td></tr>
              <tr><td className="p-3">{t("Expected physical cash / bank", "अपेक्षित भौतिक नकद / बैंक")}</td><td className="p-3 text-right font-mono">{formatINR(ops.report.trialDay.expectedCashPaise)} / {formatINR(ops.report.trialDay.expectedBankPaise)}</td></tr>
              <tr className="font-bold"><td className="p-3">{t("Expected total funds", "कुल अपेक्षित निधि")}</td><td className="p-3 text-right font-mono">{formatINR(ops.report.trialDay.expectedClosingPaise)}</td></tr>
              <tr><td className="p-3">{t("Journal imbalance (must be ₹0)", "जर्नल अंतर (₹0 होना चाहिए)")}</td><td className="p-3 text-right font-mono">{formatINR(Math.abs(ops.report.journalImbalancePaise))}</td></tr>
              <tr><td className="p-3">{t("Unmatched bank credits", "असंबद्ध बैंक क्रेडिट")}</td><td className="p-3 text-right font-mono">{ops.report.unmatchedCreditsCount}</td></tr>
            </tbody>
          </table>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-slate-200 p-4 text-xs space-y-2">
              <h3 className="font-bold text-[#183451]">{t("Fee ageing & outstanding dues", "बकाया शुल्क अवधि विभाजन")} ({formatINR(ops.report.totalOutstandingPaise)})</h3>
              <dl className="grid grid-cols-2 gap-1.5">
                {Object.entries(ops.report.ageingBucketsPaise).map(([k, v]) => (
                  <div key={k} className="flex justify-between rounded bg-[#f3f6fa] px-2.5 py-1.5">
                    <dt>{k}</dt><dd className="font-mono font-semibold">{formatINR(v)}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="rounded-lg border border-slate-200 p-4 text-xs space-y-2">
              <h3 className="font-bold text-[#183451]">{t("Budget vs paid expenses", "बजट बनाम भुगतान व्यय")}</h3>
              {ops.report.budgetVariance.length === 0 ? <p className="text-slate-600">{t("No budgets configured yet.", "अभी कोई बजट तय नहीं है।")}</p> : ops.report.budgetVariance.map((b) => (
                <div key={b.id} className="flex justify-between rounded bg-[#f3f6fa] px-2.5 py-1.5">
                  <span>{b.label}</span>
                  <span className="font-mono">{formatINR(b.paid_paise)} / {formatINR(b.allocated_paise)}</span>
                </div>
              ))}
            </div>
          </div>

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
