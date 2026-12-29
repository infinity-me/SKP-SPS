"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ShieldCheck, Printer, AlertCircle, Globe, Eye, EyeOff, Copy, Check } from "lucide-react";
import { formatINR } from "@/lib/finance/format";
import { ReceiptPrintView, type PrintableReceiptData } from "@/components/finance/ReceiptPrintView";

interface StudentOpt { studentId: string; fullName: string; admissionNo: string; relationship: string }
interface InvoiceItem { id: string; periodLabel: string | null; description: string | null; dueDate: string; netChargePaise: number; netPaidPaise: number; balancePaise: number; state: string; overdue: boolean }
interface ClaimItem { id: string; tracking_code: string; amount_paise: number; transfer_date: string; method: string; status: string; review_reason: string | null; clarification_note: string | null }
interface ReceiptSummary { id: string; receiptNumber: string; issuedAt: string; amountPaise: number; mode: string; maskedRef: string }
interface InstructionBundle {
  instruction: { id: string; instructionRef: string; amountPaise: number; expiresAt: string };
  destination: {
    beneficiaryName: string;
    bankName: string;
    accountNumberMasked: string;
    ifscCode: string;
    upiId: string | null;
    referenceInstructions: string;
    bankTransferAvailable?: boolean;
    bankTransferUnavailableReason?: string | null;
    upiAvailable?: boolean;
    allowedModes?: string[];
  };
  upiUri: string | null;
  qrSvg: string | null;
  safetyNotice: string;
}

export default function FamilyFeesPage() {
  const [hi, setHi] = useState(false);
  const t = (en: string, h: string) => (hi ? h : en);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [liveEnabled, setLiveEnabled] = useState(false);

  const [students, setStudents] = useState<StudentOpt[]>([]);
  const [requiresChildSelection, setRequiresChildSelection] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [summary, setSummary] = useState<{ dueNowPaise: number; awaitingVerificationPaise: number; confirmedPaidPaise: number; creditAvailablePaise: number } | null>(null);
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [claims, setClaims] = useState<ClaimItem[]>([]);
  const [receipts, setReceipts] = useState<ReceiptSummary[]>([]);

  // Payment flow (cleared on child switch!)
  const [checkedInvoiceIds, setCheckedInvoiceIds] = useState<string[]>([]);
  const [activeInstr, setActiveInstr] = useState<InstructionBundle | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [utrRef, setUtrRef] = useState("");
  const [txId, setTxId] = useState("");
  const [transferDate, setTransferDate] = useState("");
  const [method, setMethod] = useState<"upi" | "bank_transfer">("upi");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [openReceipt, setOpenReceipt] = useState<PrintableReceiptData | null>(null);
  const [revealedAccount, setRevealedAccount] = useState<string | null>(null);
  const [copiedAcct, setCopiedAcct] = useState(false);
  const [claimNotes, setClaimNotes] = useState<Record<string, string>>({});

  const abortRef = useRef<AbortController | null>(null);

  const loadForStudent = useCallback(async (studentId?: string) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setError(null);
    // Clear stale data while loading new child!
    setSummary(null);
    setInvoices([]);
    setClaims([]);
    setReceipts([]);
    setActiveInstr(null);
    setCheckedInvoiceIds([]);
    setOpenReceipt(null);
    setRevealedAccount(null);

    try {
      const qs = studentId ? `?studentId=${encodeURIComponent(studentId)}` : "";
      const res = await fetch(`/api/v1/me/invoices${qs}`, {
        credentials: "same-origin",
        cache: "no-store",
        signal: ctrl.signal,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data: any = await res.json().catch(() => null);
      if (ctrl.signal.aborted) return;
      if (!res.ok) {
        setError(data?.message || t("Could not load fee balance. Do not assume fees are paid.", "शुल्क विवरण लोड नहीं हो सका। कृपया इसे भुगतान न मानें।"));
        return;
      }
      setLiveEnabled(Boolean(data.liveFinanceEnabled));
      setStudents(data.students ?? []);
      setRequiresChildSelection(Boolean(data.requiresChildSelection));
      setSelectedStudentId(data.selectedStudentId || "");
      setSummary(data.summary ?? null);
      setInvoices(data.invoices ?? []);
      setClaims(data.claims ?? []);
      setReceipts(data.receipts ?? []);
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") {
        setError(t("Network error while loading fees. Try again.", "नेटवर्क त्रुटि। पुनः प्रयास करें।"));
      }
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadForStudent();
    return () => abortRef.current?.abort();
  }, [loadForStudent]);

  const handleStartPayment = async () => {
    const selected = invoices.filter((i) => checkedInvoiceIds.includes(i.id) && i.balancePaise > 0);
    if (selected.length === 0) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/payment-instructions", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: selectedStudentId,
          allocations: selected.map((i) => ({ invoiceId: i.id, amountPaise: i.balancePaise })),
        }),
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data: any = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.message || t("Could not prepare payment instructions.", "भुगतान निर्देश तैयार नहीं हो सके।"));
      } else {
        setActiveInstr(data);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitClaim = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeInstr) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      let proofIntentId: string | null = null;
      if (proofFile) {
        const fd = new FormData();
        fd.set("instructionId", activeInstr.instruction.id);
        fd.set("file", proofFile);
        const upRes = await fetch("/api/v1/payment-claims/proof", { method: "POST", credentials: "same-origin", body: fd });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const upJson: any = await upRes.json().catch(() => null);
        if (!upRes.ok) {
          setError(upJson?.message || t("Proof file could not be uploaded.", "भुगतान प्रमाण अपलोड नहीं हो सका।"));
          return;
        }
        proofIntentId = upJson.proofIntent?.id ?? null;
      }

      const res = await fetch("/api/v1/payment-claims", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instructionId: activeInstr.instruction.id,
          reference: utrRef,
          transactionId: txId,
          amountPaise: activeInstr.instruction.amountPaise,
          transferDate,
          method,
          proofIntentId,
          idempotencyKey: `fam-${activeInstr.instruction.id}-${utrRef.trim().slice(0, 12)}`,
        }),
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data: any = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.message || t("Could not submit transfer details.", "भुगतान विवरण जमा नहीं हो सका।"));
      } else {
        setNotice(hi ? data.messageHi : data.messageEn);
        setActiveInstr(null);
        setUtrRef("");
        setTxId("");
        setProofFile(null);
        await loadForStudent(selectedStudentId);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const viewReceipt = async (id: string) => {
    setError(null);
    const res = await fetch(`/api/v1/receipts/${id}`, { credentials: "same-origin", cache: "no-store" });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    if (!res.ok) setError(data?.message || t("Receipt unavailable.", "रसीद उपलब्ध नहीं है।"));
    else setOpenReceipt(data.receipt);
  };

  const toggleRevealBank = async () => {
    if (!activeInstr) return;
    if (revealedAccount) {
      setRevealedAccount(null);
      return;
    }
    setError(null);
    const res = await fetch(`/api/v1/payment-instructions/${activeInstr.instruction.id}/reveal-bank`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    if (!res.ok) setError(data?.message || t("Full bank account reveal is unavailable.", "पूर्ण खाता संख्या उपलब्ध नहीं है।"));
    else setRevealedAccount(data.accountNumber);
  };

  const updateMyClaim = async (claimId: string, action: "withdraw" | "clarify") => {
    const note = (claimNotes[claimId] || "").trim();
    if (note.length < 2) {
      setError(t("Enter a short note first.", "कृपया पहले संक्षिप्त टिप्पणी लिखें।"));
      return;
    }
    setError(null);
    setNotice(null);
    const res = await fetch("/api/v1/payment-claims", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ claimId, action, note }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    if (!res.ok) setError(data?.message || t("Could not update claim.", "दावा अपडेट नहीं हो सका।"));
    else {
      setNotice(action === "withdraw" ? t("Claim withdrawn.", "दावा वापस लिया गया।") : t("Clarification sent.", "स्पष्टीकरण भेजा गया।"));
      await loadForStudent(selectedStudentId);
    }
  };

  return (
    <div className="min-h-screen bg-[#f3f6fa] px-4 py-8 text-[#172b40]">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div>
            <Link href="/dashboard" className="text-xs font-semibold text-[#183451] hover:underline">← {t("Back to Portal", "पोर्टल पर लौटें")}</Link>
            <h1 className="font-heading text-2xl font-bold text-[#183451] flex items-center gap-2 mt-1">
              <ShieldCheck className="h-6 w-6 text-[#c59b27]" aria-hidden="true" />
              {t("Family Fees & Receipts", "परिवार शुल्क व रसीदें")}
            </h1>
          </div>
          <button type="button" onClick={() => setHi((v) => !v)} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-[#183451]">
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            {hi ? "EN" : "हिन्दी"}
          </button>
        </div>

        {students.length > 1 && (
          <label className="block text-sm font-medium print:hidden">
            {t("Select child", "बच्चा चुनें")}
            <select
              disabled={submitting}
              value={selectedStudentId}
              onChange={(e) => loadForStudent(e.target.value)}
              className="mt-1 min-h-[44px] w-full max-w-sm rounded-lg border border-slate-300 bg-white px-3"
            >
              <option value="">{t("Choose a child...", "बच्चा चुनें...")}</option>
              {students.map((s) => (
                <option key={s.studentId} value={s.studentId}>{s.fullName} ({s.admissionNo})</option>
              ))}
            </select>
          </label>
        )}

        {!loading && !error && requiresChildSelection && (
          <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 print:hidden">
            {t("Select a child above to view their fee balance and receipts. No child is selected automatically.", "शुल्क विवरण व रसीद देखने के लिए ऊपर से बच्चा चुनें। कोई भी बच्चा अपने आप नहीं चुना जाता।")}
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 flex items-start gap-2 print:hidden">
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 print:hidden">{notice}</div>}

        {loading && <p className="text-sm text-slate-600">{t("Loading verified fee balance…", "शुल्क विवरण लोड हो रहा है…")}</p>}

        {!loading && !error && summary && (
          <>
            <div className="grid gap-3 sm:grid-cols-4 print:hidden">
              <div className="rounded-xl border border-slate-200 bg-white p-4"><span className="text-xs text-slate-500 block">{t("Due now", "अभी देय")}</span><strong className="text-xl text-[#183451]">{formatINR(summary.dueNowPaise)}</strong></div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4"><span className="text-xs text-amber-800 block">{t("Awaiting verification", "सत्यापन प्रतीक्षित")}</span><strong className="text-xl text-amber-950">{formatINR(summary.awaitingVerificationPaise)}</strong></div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4"><span className="text-xs text-emerald-800 block">{t("Confirmed paid", "पुष्ट भुगतान")}</span><strong className="text-xl text-emerald-950">{formatINR(summary.confirmedPaidPaise)}</strong></div>
              <div className="rounded-xl border border-slate-200 bg-white p-4"><span className="text-xs text-slate-500 block">{t("Credit available", "उपलब्ध क्रेडिट")}</span><strong className="text-xl text-[#183451]">{formatINR(summary.creditAvailablePaise)}</strong></div>
            </div>

            {!liveEnabled && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 print:hidden">
                {t("Online transfer submission is currently turned off. Please pay at the school office counter.", "ऑनलाइन ट्रांसफ़र जमा करना अभी बंद है। कृपया स्कूल कार्यालय काउंटर पर भुगतान करें।")}
              </p>
            )}

            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 print:hidden">
              <h2 className="font-bold text-[#183451]">{t("Fee bills", "शुल्क बिल")}</h2>
              {invoices.length === 0 ? (
                <p className="text-sm text-slate-600">{t("No fee bills issued yet.", "अभी कोई शुल्क बिल जारी नहीं हुआ है।")}</p>
              ) : (
                <div className="space-y-2">
                  {invoices.map((inv) => (
                    <label key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          disabled={inv.balancePaise <= 0 || !liveEnabled}
                          checked={checkedInvoiceIds.includes(inv.id)}
                          onChange={() =>
                            setCheckedInvoiceIds((prev) =>
                              prev.includes(inv.id) ? prev.filter((x) => x !== inv.id) : [...prev, inv.id]
                            )
                          }
                        />
                        <span className="font-semibold">{inv.description || inv.periodLabel || "Fee bill"}</span>
                        <span className="text-xs text-slate-500">{t("Due", "देय तिथि")}: {inv.dueDate}</span>
                      </span>
                      <span className="font-mono font-bold text-[#183451]">{formatINR(inv.balancePaise)}</span>
                    </label>
                  ))}
                  {liveEnabled && checkedInvoiceIds.length > 0 && (
                    <button type="button" onClick={handleStartPayment} disabled={submitting} className="min-h-[44px] rounded-xl bg-[#183451] px-5 text-sm font-semibold text-white">
                      {t("Get payment instructions", "भुगतान निर्देश प्राप्त करें")}
                    </button>
                  )}
                </div>
              )}
            </section>

            {activeInstr && (
              <form onSubmit={handleSubmitClaim} className="rounded-xl border border-[#183451]/30 bg-white p-6 space-y-4 print:hidden">
                <h2 className="font-bold text-[#183451]">{t("Step 1: Transfer directly to the school account", "चरण 1: सीधे स्कूल खाते में ट्रांसफ़र करें")}</h2>
                <p className="text-xs text-amber-900 bg-amber-50 rounded-lg p-3">{activeInstr.safetyNotice}</p>
                <div className="grid gap-4 sm:grid-cols-2 text-sm">
                  <div className="space-y-1">
                    <p><strong>{t("Payee:", "नाम:")}</strong> {activeInstr.destination.beneficiaryName}</p>
                    <p><strong>{t("Bank:", "बैंक:")}</strong> {activeInstr.destination.bankName}</p>
                    <p><strong>{t("Account:", "खाता:")}</strong> <span className="font-mono print:hidden">{revealedAccount || activeInstr.destination.accountNumberMasked}</span></p>
                    {activeInstr.destination.bankTransferAvailable && (
                      <div className="flex flex-wrap gap-2 print:hidden">
                        <button type="button" onClick={toggleRevealBank} className="inline-flex min-h-[34px] items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-[#183451]">
                          {revealedAccount ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                          {revealedAccount ? t("Hide full account", "खाता छिपाएँ") : t("Reveal full account", "पूर्ण खाता देखें")}
                        </button>
                        {revealedAccount && (
                          <button type="button" onClick={() => { navigator.clipboard?.writeText(revealedAccount); setCopiedAcct(true); setTimeout(() => setCopiedAcct(false), 1800); }} className="inline-flex min-h-[34px] items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold">
                            {copiedAcct ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                            {copiedAcct ? t("Copied", "कॉपी हुआ") : t("Copy", "कॉपी")}
                          </button>
                        )}
                      </div>
                    )}
                    {activeInstr.destination.bankTransferUnavailableReason && (
                      <p className="text-xs text-amber-900 bg-amber-50 rounded p-2">{activeInstr.destination.bankTransferUnavailableReason}</p>
                    )}
                    <p><strong>IFSC:</strong> <span className="font-mono">{activeInstr.destination.ifscCode}</span></p>
                    {activeInstr.destination.upiId && <p><strong>UPI:</strong> <span className="font-mono">{activeInstr.destination.upiId}</span></p>}
                    <p><strong>{t("Amount:", "राशि:")}</strong> <span className="font-mono font-bold">{formatINR(activeInstr.instruction.amountPaise)}</span></p>
                    <p><strong>{t("Ref:", "संदर्भ:")}</strong> <span className="font-mono">{activeInstr.instruction.instructionRef}</span></p>
                  </div>
                  {activeInstr.qrSvg && (
                    <div className="flex flex-col items-center justify-center rounded-lg bg-[#f3f6fa] p-3">
                      <div className="h-44 w-44" dangerouslySetInnerHTML={{ __html: activeInstr.qrSvg }} />
                      {activeInstr.upiUri && (
                        <a href={activeInstr.upiUri} className="mt-2 inline-flex min-h-[40px] items-center rounded-lg bg-[#c59b27] px-4 text-xs font-semibold text-[#172b40]">
                          {t("Open UPI app on phone", "फ़ोन पर UPI ऐप खोलें")}
                        </a>
                      )}
                    </div>
                  )}
                </div>

                <h3 className="font-bold text-[#183451] pt-2">{t("Step 2: Report your UTR / reference", "चरण 2: अपना UTR / संदर्भ संख्या दर्ज करें")}</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input required value={utrRef} onChange={(e) => setUtrRef(e.target.value)} placeholder="UTR / Bank Ref" className="min-h-[44px] rounded-lg border border-slate-300 px-3 font-mono text-sm" />
                  <input value={txId} onChange={(e) => setTxId(e.target.value)} placeholder={t("Transaction ID (optional)", "लेन-देन आईडी (वैकल्पिक)")} className="min-h-[44px] rounded-lg border border-slate-300 px-3 font-mono text-sm" />
                  <input required type="date" value={transferDate} onChange={(e) => setTransferDate(e.target.value)} className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
                  <select value={method} onChange={(e) => setMethod(e.target.value as "upi" | "bank_transfer")} className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm">
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                  </select>
                </div>
                <input type="file" accept=".pdf,image/jpeg,image/png,image/webp" onChange={(e) => setProofFile(e.target.files?.[0] ?? null)} className="text-sm" />
                <button type="submit" disabled={submitting} className="min-h-[44px] rounded-xl bg-[#183451] px-6 text-sm font-semibold text-white">
                  {t("Submit for verification", "सत्यापन के लिए जमा करें")}
                </button>
              </form>
            )}

            {claims.length > 0 && (
              <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-2 print:hidden">
                <h2 className="font-bold text-[#183451]">{t("Submitted payment claims", "जमा किए गए भुगतान दावे")}</h2>
                {claims.map((c) => (
                  <div key={c.id} className="rounded-lg bg-[#f3f6fa] p-3 text-sm space-y-2">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span><strong>{c.tracking_code}</strong> · {formatINR(c.amount_paise)} · {c.transfer_date}</span>
                      <span className="font-semibold capitalize">{c.status}</span>
                    </div>
                    {c.clarification_note && <p className="text-xs text-amber-900">{t("Office question:", "कार्यालय प्रश्न:")} {c.clarification_note}</p>}
                    {["submitted", "clarification"].includes(c.status) && (
                      <div className="flex flex-wrap gap-2">
                        <input
                          value={claimNotes[c.id] || ""}
                          onChange={(e) => setClaimNotes((p) => ({ ...p, [c.id]: e.target.value }))}
                          placeholder={t("Add reply or reason to withdraw", "उत्तर या वापसी का कारण")}
                          className="min-h-[36px] flex-1 rounded border border-slate-300 bg-white px-2.5 text-xs"
                        />
                        {c.status === "clarification" && (
                          <button type="button" onClick={() => updateMyClaim(c.id, "clarify")} className="min-h-[36px] rounded bg-[#183451] px-3 text-xs font-semibold text-white">
                            {t("Send reply", "उत्तर भेजें")}
                          </button>
                        )}
                        <button type="button" onClick={() => updateMyClaim(c.id, "withdraw")} className="min-h-[36px] rounded border border-red-300 bg-white px-3 text-xs font-semibold text-red-700">
                          {t("Withdraw", "वापस लें")}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </section>
            )}

            {receipts.length > 0 && (
              <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-2 print:hidden">
                <h2 className="font-bold text-[#183451]">{t("Confirmed receipts", "पुष्ट रसीदें")}</h2>
                {receipts.map((r) => (
                  <div key={r.id} className="rounded-lg bg-[#f3f6fa] p-3 text-sm flex flex-wrap items-center justify-between gap-2">
                    <span><strong>{r.receiptNumber}</strong> · {formatINR(r.amountPaise)} · {r.mode.toUpperCase()}</span>
                    <button type="button" onClick={() => viewReceipt(r.id)} className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-[#183451]">
                      <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                      {t("View / Print A4", "देखें / प्रिंट")}
                    </button>
                  </div>
                ))}
              </section>
            )}
          </>
        )}

        {openReceipt && (
          <ReceiptPrintView receipt={openReceipt} hi={hi} onClose={() => setOpenReceipt(null)} />
        )}
      </div>
    </div>
  );
}
