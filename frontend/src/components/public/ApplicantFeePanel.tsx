"use client";

import { FormEvent, useState } from "react";
import { ShieldCheck, Eye, EyeOff, Copy, Check } from "lucide-react";
import { formatINR } from "@/lib/finance/format";
import { ReceiptPrintView, type PrintableReceiptData } from "@/components/finance/ReceiptPrintView";

interface Props {
  referenceCode: string;
  accessToken: string;
  hi: boolean;
}

/**
 * Application-scoped fee panel rendered strictly inside the verified `/admission` status tab.
 * Uses POST JSON body / private headers — NEVER puts accessToken in URLs or localStorage!
 * C4: supports private bank account reveal, clarification reply, and claim withdrawal.
 * C5: prints ONLY the selected authorised immutable receipt via `ReceiptPrintView`.
 */
export function ApplicantFeePanel({ referenceCode, accessToken, hi }: Props) {
  const t = (en: string, h: string) => (hi ? h : en);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [invoice, setInvoice] = useState<{ totalPaise: number; netPaidPaise: number; state: string; dueDate: string } | null>(null);
  const [claims, setClaims] = useState<Array<{ id: string; tracking_code: string; amount_paise: number; status: string; clarification_note?: string | null }>>([]);
  const [receipts, setReceipts] = useState<Array<{ id: string; series: string; serial: number; snapshot: Record<string, unknown> }>>([]);
  const [selectedReceipt, setSelectedReceipt] = useState<PrintableReceiptData | null>(null);
  const [instr, setInstr] = useState<{
    instruction: { id: string; instructionRef: string; amountPaise: number };
    destination: {
      beneficiaryName: string;
      bankName: string;
      accountNumberMasked: string;
      ifscCode: string;
      upiId: string | null;
      bankTransferAvailable?: boolean;
      upiAvailable?: boolean;
    };
    qrSvg: string | null;
  } | null>(null);
  const [revealedAccount, setRevealedAccount] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [utrRef, setUtrRef] = useState("");
  const [transferDate, setTransferDate] = useState("");
  const [claimNote, setClaimNote] = useState<Record<string, string>>({});

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/v1/admissions/finance", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ referenceCode, accessToken, ...body }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    return { ok: res.ok, data };
  };

  const loadSummary = async () => {
    setBusy(true);
    setErr(null);
    setRevealedAccount(null);
    const { ok, data } = await post({ action: "summary" });
    setBusy(false);
    if (!ok) {
      setErr(data?.message || t("Unable to check fee status.", "शुल्क स्थिति लोड नहीं हो सकी।"));
      return;
    }
    setLoaded(true);
    setLiveEnabled(Boolean(data.liveFinanceEnabled));
    setInvoice(data.invoice ?? null);
    setClaims(data.claims ?? []);
    setReceipts(data.receipts ?? []);
  };

  const createInstruction = async () => {
    setBusy(true);
    setErr(null);
    setRevealedAccount(null);
    const { ok, data } = await post({ action: "create_instruction" });
    setBusy(false);
    if (!ok) setErr(data?.message || t("Could not prepare payment details.", "भुगतान विवरण तैयार नहीं हो सके।"));
    else setInstr(data);
  };

  const revealBank = async () => {
    if (!instr) return;
    if (revealedAccount) {
      setRevealedAccount(null);
      return;
    }
    setBusy(true);
    setErr(null);
    const res = await fetch(`/api/v1/payment-instructions/${instr.instruction.id}/reveal-bank`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        "x-skp-app-ref": referenceCode,
        "x-skp-app-token": accessToken,
      },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) setErr(data?.message || t("Full bank account reveal is unavailable.", "पूर्ण खाता संख्या उपलब्ध नहीं है।"));
    else setRevealedAccount(data.accountNumber);
  };

  const openReceipt = async (receiptId: string) => {
    setBusy(true);
    setErr(null);
    const res = await fetch(`/api/v1/receipts/${receiptId}`, {
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        "x-skp-app-ref": referenceCode,
        "x-skp-app-token": accessToken,
      },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) setErr(data?.message || t("Receipt unavailable.", "रसीद उपलब्ध नहीं है।"));
    else setSelectedReceipt(data.receipt);
  };

  const submitClaim = async (e: FormEvent) => {
    e.preventDefault();
    if (!instr) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    const { ok, data } = await post({
      action: "submit_claim",
      instructionId: instr.instruction.id,
      reference: utrRef,
      amountPaise: instr.instruction.amountPaise,
      transferDate,
      method: instr.destination.upiAvailable ? "upi" : "bank_transfer",
      idempotencyKey: `app-${instr.instruction.id}-${utrRef.trim().slice(0, 12)}`,
    });
    setBusy(false);
    if (!ok) setErr(data?.message || t("Could not submit payment reference.", "संदर्भ जमा नहीं हो सका।"));
    else {
      setMsg(hi ? data.messageHi : data.messageEn);
      setInstr(null);
      setRevealedAccount(null);
      setUtrRef("");
      await loadSummary();
    }
  };

  const updateClaim = async (claimId: string, action: "withdraw_claim" | "clarify_claim") => {
    const note = (claimNote[claimId] || "").trim();
    if (note.length < 2) {
      setErr(t("Enter a short note first.", "कृपया पहले संक्षिप्त टिप्पणी लिखें।"));
      return;
    }
    setBusy(true);
    setErr(null);
    const { ok, data } = await post({ action, claimId, note });
    setBusy(false);
    if (!ok) setErr(data?.message || t("Could not update payment claim.", "दावा अपडेट नहीं हो सका।"));
    else {
      setMsg(t("Payment claim updated.", "भुगतान दावा अपडेट हुआ।"));
      await loadSummary();
    }
  };

  return (
    <div className="border-t border-slate-100 pt-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <h4 className="font-semibold text-[#183451] flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#c59b27]" aria-hidden="true" />
          {t("Admission fee status", "प्रवेश शुल्क स्थिति")}
        </h4>
        <button type="button" onClick={loadSummary} disabled={busy} className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-[#183451]">
          {busy ? t("Checking…", "जाँच हो रही है…") : loaded ? t("Refresh fee status", "स्थिति ताज़ा करें") : t("Check fee & payment options", "शुल्क व भुगतान विकल्प देखें")}
        </button>
      </div>

      {err && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-800 print:hidden">{err}</p>}
      {msg && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-900 print:hidden">{msg}</p>}

      {loaded && invoice && (
        <div className="rounded-lg bg-[#f3f6fa] p-4 space-y-3 text-sm print:hidden">
          <p>
            {t("Required fee:", "आवश्यक शुल्क:")} <strong>{formatINR(invoice.totalPaise)}</strong> · {t("Verified paid:", "पुष्ट भुगतान:")} <strong>{formatINR(invoice.netPaidPaise)}</strong> · {t("Status:", "स्थिति:")} <strong className="capitalize">{invoice.state}</strong>
          </p>
          {!liveEnabled && (
            <p className="text-xs text-amber-900 bg-amber-50 rounded p-2">
              {t("Online transfer submission is currently paused. Please pay at the school office counter.", "ऑनलाइन ट्रांसफ़र जमा करना अभी बंद है। कृपया स्कूल कार्यालय काउंटर पर भुगतान करें।")}
            </p>
          )}
          {liveEnabled && invoice.netPaidPaise < invoice.totalPaise && !instr && (
            <button type="button" onClick={createInstruction} disabled={busy} className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-xs font-semibold text-white">
              {t("Get payment instructions", "भुगतान निर्देश प्राप्त करें")}
            </button>
          )}
          {instr && (
            <form onSubmit={submitClaim} className="rounded-lg bg-white p-4 border border-slate-200 space-y-3">
              <div className="text-xs space-y-1">
                <p><strong>{instr.destination.beneficiaryName}</strong> · {instr.destination.bankName} · IFSC: <span className="font-mono">{instr.destination.ifscCode}</span></p>
                <div className="flex flex-wrap items-center gap-2">
                  <span>{t("Account:", "खाता:")} <strong className="font-mono">{revealedAccount || instr.destination.accountNumberMasked}</strong></span>
                  {instr.destination.bankTransferAvailable && (
                    <button type="button" onClick={revealBank} className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold">
                      {revealedAccount ? <EyeOff className="h-3 w-3" aria-hidden="true" /> : <Eye className="h-3 w-3" aria-hidden="true" />}
                      {revealedAccount ? t("Hide", "छिपाएँ") : t("Reveal", "दिखाएँ")}
                    </button>
                  )}
                  {revealedAccount && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(revealedAccount);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1800);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold"
                    >
                      {copied ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
                      {copied ? t("Copied", "कॉपी हुआ") : t("Copy", "कॉपी")}
                    </button>
                  )}
                </div>
              </div>
              {instr.qrSvg && <div className="h-36 w-36" dangerouslySetInnerHTML={{ __html: instr.qrSvg }} />}
              <div className="grid gap-2 sm:grid-cols-2">
                <input required value={utrRef} onChange={(e) => setUtrRef(e.target.value)} placeholder="UTR / Reference" className="min-h-[40px] rounded border border-slate-300 px-3 text-xs font-mono" />
                <input required type="date" value={transferDate} onChange={(e) => setTransferDate(e.target.value)} className="min-h-[40px] rounded border border-slate-300 px-3 text-xs" />
              </div>
              <button type="submit" disabled={busy} className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-xs font-semibold text-white">
                {t("Submit for verification", "सत्यापन के लिए जमा करें")}
              </button>
            </form>
          )}
          {claims.map((c) => (
            <div key={c.id} className="text-xs bg-white rounded p-3 border border-slate-200 space-y-2">
              <div className="flex flex-wrap justify-between gap-2">
                <span><strong>{c.tracking_code}</strong> · {formatINR(c.amount_paise)}</span>
                <strong className="capitalize">{c.status}</strong>
              </div>
              {c.clarification_note && <p className="text-amber-900">{t("Office note:", "कार्यालय संदेश:")} {c.clarification_note}</p>}
              {["submitted", "clarification"].includes(c.status) && (
                <div className="flex flex-wrap gap-2">
                  <input
                    value={claimNote[c.id] || ""}
                    onChange={(e) => setClaimNote((p) => ({ ...p, [c.id]: e.target.value }))}
                    placeholder={t("Reply or withdraw reason", "उत्तर या वापसी कारण")}
                    className="min-h-[34px] flex-1 rounded border border-slate-300 px-2 text-xs"
                  />
                  {c.status === "clarification" && (
                    <button type="button" onClick={() => updateClaim(c.id, "clarify_claim")} className="min-h-[34px] rounded bg-[#183451] px-3 text-xs font-semibold text-white">
                      {t("Send reply", "उत्तर भेजें")}
                    </button>
                  )}
                  <button type="button" onClick={() => updateClaim(c.id, "withdraw_claim")} className="min-h-[34px] rounded border border-red-300 px-3 text-xs font-semibold text-red-700">
                    {t("Withdraw", "वापस लें")}
                  </button>
                </div>
              )}
            </div>
          ))}
          {receipts.map((r) => (
            <div key={r.id} className="text-xs bg-emerald-50 rounded p-2.5 border border-emerald-200 flex items-center justify-between gap-2">
              <span><strong>{String(r.snapshot?.receiptNumber || `${r.series}-${r.serial}`)}</strong> · {formatINR(Number(r.snapshot?.amountPaise || 0))}</span>
              <button type="button" onClick={() => openReceipt(r.id)} className="inline-flex min-h-[34px] items-center rounded bg-white border border-emerald-300 px-3 font-semibold text-[#183451]">
                {t("View / Print Receipt", "रसीद देखें / प्रिंट")}
              </button>
            </div>
          ))}
        </div>
      )}

      {selectedReceipt && (
        <ReceiptPrintView receipt={selectedReceipt} hi={hi} onClose={() => setSelectedReceipt(null)} />
      )}
    </div>
  );
}
