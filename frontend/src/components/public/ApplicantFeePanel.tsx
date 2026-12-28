"use client";

import { FormEvent, useState } from "react";
import { ShieldCheck, Printer } from "lucide-react";
import { formatINR } from "@/lib/finance/format";

interface Props {
  referenceCode: string;
  accessToken: string;
  hi: boolean;
}

/**
 * Application-scoped fee panel rendered strictly inside the verified `/admission` status tab.
 * Uses POST JSON body — NEVER puts accessToken in URLs or localStorage!
 */
export function ApplicantFeePanel({ referenceCode, accessToken, hi }: Props) {
  const t = (en: string, h: string) => (hi ? h : en);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [invoice, setInvoice] = useState<{ totalPaise: number; netPaidPaise: number; state: string; dueDate: string } | null>(null);
  const [claims, setClaims] = useState<Array<{ id: string; tracking_code: string; amount_paise: number; status: string }>>([]);
  const [receipts, setReceipts] = useState<Array<{ id: string; series: string; serial: number; snapshot: Record<string, unknown> }>>([]);
  const [instr, setInstr] = useState<{ instruction: { id: string; instructionRef: string; amountPaise: number }; destination: { beneficiaryName: string; bankName: string; accountNumberMasked: string; ifscCode: string; upiId: string | null }; qrSvg: string | null } | null>(null);
  const [utrRef, setUtrRef] = useState("");
  const [transferDate, setTransferDate] = useState("");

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
    const { ok, data } = await post({ action: "create_instruction" });
    setBusy(false);
    if (!ok) setErr(data?.message || t("Could not prepare payment details.", "भुगतान विवरण तैयार नहीं हो सके।"));
    else setInstr(data);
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
      method: "upi",
    });
    setBusy(false);
    if (!ok) setErr(data?.message || t("Could not submit payment reference.", "संदर्भ जमा नहीं हो सका।"));
    else {
      setMsg(hi ? data.messageHi : data.messageEn);
      setInstr(null);
      setUtrRef("");
      await loadSummary();
    }
  };

  return (
    <div className="border-t border-slate-100 pt-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold text-[#183451] flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#c59b27]" aria-hidden="true" />
          {t("Admission fee status", "प्रवेश शुल्क स्थिति")}
        </h4>
        <button type="button" onClick={loadSummary} disabled={busy} className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-[#183451]">
          {busy ? t("Checking…", "जाँच हो रही है…") : loaded ? t("Refresh fee status", "स्थिति ताज़ा करें") : t("Check fee & payment options", "शुल्क व भुगतान विकल्प देखें")}
        </button>
      </div>

      {err && <p className="rounded-lg bg-red-50 p-3 text-xs text-red-800">{err}</p>}
      {msg && <p className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-900">{msg}</p>}

      {loaded && invoice && (
        <div className="rounded-lg bg-[#f3f6fa] p-4 space-y-3 text-sm">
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
              <p className="text-xs"><strong>{instr.destination.beneficiaryName}</strong> · {instr.destination.bankName} · <span className="font-mono">{instr.destination.accountNumberMasked}</span> · {instr.destination.ifscCode}</p>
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
            <p key={c.id} className="text-xs bg-white rounded p-2 border border-slate-200">
              {c.tracking_code} · {formatINR(c.amount_paise)} · <strong className="capitalize">{c.status}</strong>
            </p>
          ))}
          {receipts.map((r) => (
            <p key={r.id} className="text-xs bg-emerald-50 rounded p-2 border border-emerald-200 flex items-center justify-between">
              <span>{String(r.snapshot?.receiptNumber || `${r.series}-${r.serial}`)} · {formatINR(Number(r.snapshot?.amountPaise || 0))}</span>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 font-semibold"><Printer className="h-3.5 w-3.5" aria-hidden="true" /> {t("Print", "प्रिंट")}</button>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
