"use client";

import { Printer, X } from "lucide-react";
import { formatINR } from "@/lib/finance/format";

export interface ReceiptAllocationLine {
  invoiceId?: string;
  feeHead?: string;
  amountPaise?: number;
}

export interface PrintableReceiptData {
  id: string;
  series?: string;
  serial?: number;
  issuedAt?: string;
  snapshot: Record<string, unknown>;
  school?: Record<string, unknown> | null;
  linkedReversals?: Array<{ id: string; amount_paise: number; reason: string; status: string; posted_at?: string | null }>;
  linkedRefunds?: Array<{ id: string; amount_paise: number; reason: string; status: string; bank_debited_at?: string | null }>;
}

interface Props {
  receipt: PrintableReceiptData;
  hi?: boolean;
  onClose?: () => void;
}

/**
 * C5: Single shared private immutable receipt renderer for Applicant, Family, and Staff reprint.
 * Uses `@media print` scoping so ONLY this receipt prints on monochrome A4 paper.
 * Always displays the school identity frozen inside `snapshot.schoolSnapshot` (or `school` fallback).
 */
export function ReceiptPrintView({ receipt, hi = false, onClose }: Props) {
  const t = (en: string, h: string) => (hi ? h : en);
  const snap = receipt.snapshot || {};
  const school =
    (snap.schoolSnapshot && typeof snap.schoolSnapshot === "object"
      ? (snap.schoolSnapshot as Record<string, unknown>)
      : receipt.school) || {};

  const schoolName = String(school.school_name || "SKP Sainik Public School");
  const addrParts = [
    school.village ? `Vill. ${String(school.village)}` : "Vill. Manihari",
    String(school.road || "Deoria Road"),
    String(school.block_city || "Salempur"),
    school.district ? `Dist: ${String(school.district)}` : "Dist: Deoria",
    String(school.state || "Uttar Pradesh"),
    String(school.pin_code || "274509"),
  ].filter(Boolean);
  const schoolAddress = addrParts.join(", ");
  const schoolContact = [school.phone ? String(school.phone) : "", school.email ? String(school.email) : ""]
    .filter(Boolean)
    .join(" · ");

  const receiptNumber = String(
    snap.receiptNumber || `${receipt.series || "SKP-REC"}-${String(receipt.serial || 1).padStart(6, "0")}`
  );
  const amountPaise = Number(snap.amountPaise || 0);
  const allocatedPaise = Number(snap.allocatedPaise ?? amountPaise);
  const unappliedPaise = Number(snap.unappliedCreditPaise || 0);
  const allocations = Array.isArray(snap.allocations) ? (snap.allocations as ReceiptAllocationLine[]) : [];
  const reversals = receipt.linkedReversals ?? [];
  const refunds = receipt.linkedRefunds ?? [];

  return (
    <div className="skp-receipt-print-wrapper rounded-xl border border-slate-300 bg-white p-6 sm:p-8 text-[#172b40] shadow-sm print:shadow-none print:border-0 print:p-0">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .skp-receipt-print-wrapper,
          .skp-receipt-print-wrapper * { visibility: visible !important; }
          .skp-receipt-print-wrapper {
            position: fixed !important;
            inset: 0 !important;
            width: 100% !important;
            background: #ffffff !important;
            color: #000000 !important;
            padding: 16mm !important;
            margin: 0 !important;
            border: 0 !important;
            box-shadow: none !important;
            z-index: 99999 !important;
          }
          .skp-receipt-no-print { display: none !important; }
        }
      `}</style>

      <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/logo.svg?v=3"
            alt="SKP Sainik Public School crest"
            className="h-14 w-14 shrink-0 object-contain"
          />
          <div>
            <h2 className="font-heading text-xl font-bold text-[#183451] print:text-black">{schoolName}</h2>
            <p className="text-xs text-slate-600 print:text-black max-w-md">{schoolAddress}</p>
            {schoolContact && <p className="text-xs text-slate-600 print:text-black mt-0.5">{schoolContact}</p>}
          </div>
        </div>
        <div className="text-right">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 print:text-black">
            {t("Official Payment Receipt", "आधिकारिक भुगतान रसीद")}
          </p>
          <p className="font-mono text-base font-bold text-[#183451] print:text-black">{receiptNumber}</p>
          <div className="skp-receipt-no-print mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#183451] px-4 text-xs font-semibold text-white"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              {t("Print A4", "A4 प्रिंट")}
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label={t("Close receipt", "रसीद बंद करें")}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                {t("Close", "बंद करें")}
              </button>
            )}
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 py-4 text-sm border-b border-slate-200 print:border-slate-400">
        <div>
          <dt className="text-xs text-slate-500 print:text-black">{t("Student / Applicant", "विद्यार्थी / आवेदक")}</dt>
          <dd className="font-semibold">
            {String(snap.studentName || snap.applicantName || t("Verified Payer", "सत्यापित भुगतानकर्ता"))}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500 print:text-black">{t("Admission / App Ref", "प्रवेश / आवेदन संख्या")}</dt>
          <dd className="font-mono text-xs">{String(snap.admissionNo || snap.applicationRef || "—")}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500 print:text-black">{t("Payment Mode", "भुगतान माध्यम")}</dt>
          <dd className="uppercase font-medium">{String(snap.mode || "bank_transfer").replace("_", " ")}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500 print:text-black">{t("Posting Date (IST)", "जारी तिथि (IST)")}</dt>
          <dd className="font-mono text-xs">{String(snap.postedDate || receipt.issuedAt?.slice(0, 10) || "—")}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500 print:text-black">{t("Bank Settlement Date", "बैंक निपटान तिथि")}</dt>
          <dd className="font-mono text-xs">{String(snap.settledAt || "—")}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500 print:text-black">{t("Masked Reference", "संदर्भ (अंतिम 4)")}</dt>
          <dd className="font-mono text-xs">
            {snap.maskedRef ? `••••${String(snap.maskedRef).replace(/^•+/, "")}` : "—"}
          </dd>
        </div>
      </dl>

      <table className="w-full text-sm my-4 border border-slate-300 print:border-black">
        <thead className="bg-slate-50 print:bg-white">
          <tr className="border-b border-slate-300 print:border-black text-left text-xs">
            <th className="p-2.5">{t("Description / Allocation", "विवरण / आवंटन")}</th>
            <th className="p-2.5 text-right">{t("Amount (INR)", "राशि (INR)")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 print:divide-slate-400">
          {allocations.length > 0 ? (
            allocations.map((a, i) => (
              <tr key={i}>
                <td className="p-2.5">
                  {a.feeHead || t(`Fee allocation #${i + 1}`, `शुल्क आवंटन #${i + 1}`)}
                </td>
                <td className="p-2.5 text-right font-mono">{formatINR(Number(a.amountPaise || 0))}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td className="p-2.5">{t("Allocated toward school dues", "विद्यालय शुल्क में समायोजित")}</td>
              <td className="p-2.5 text-right font-mono">{formatINR(allocatedPaise)}</td>
            </tr>
          )}
          {unappliedPaise > 0 && (
            <tr>
              <td className="p-2.5">{t("Held as unapplied account credit", "खाते में उपलब्ध क्रेडिट")}</td>
              <td className="p-2.5 text-right font-mono">{formatINR(unappliedPaise)}</td>
            </tr>
          )}
          <tr className="bg-slate-100 print:bg-white font-bold border-t-2 border-slate-900 print:border-black">
            <td className="p-2.5">{t("Total Confirmed Received", "कुल पुष्ट प्राप्त राशि")}</td>
            <td className="p-2.5 text-right font-mono">{formatINR(amountPaise)}</td>
          </tr>
        </tbody>
      </table>

      {(reversals.length > 0 || refunds.length > 0) && (
        <div className="rounded-lg border border-slate-300 p-3 text-xs space-y-1.5 print:border-black">
          <p className="font-semibold">{t("Linked Corrections (shown separately — original receipt is immutable)", "संबद्ध सुधार (मूल रसीद अपरिवर्तनीय है)")}</p>
          {reversals.map((rv) => (
            <p key={rv.id}>
              • {t("Reversal:", "उलटाव:")} {formatINR(Number(rv.amount_paise))} — {rv.reason} ({rv.posted_at?.slice(0, 10) || "posted"})
            </p>
          ))}
          {refunds.map((rf) => (
            <p key={rf.id}>
              • {t("Refund debited:", "रिफ़ंड डेबिट:")} {formatINR(Number(rf.amount_paise))} — {rf.reason} ({rf.bank_debited_at || "debited"})
            </p>
          ))}
        </div>
      )}

      <div className="flex flex-wrap justify-between items-end gap-4 pt-8 text-xs text-slate-600 print:text-black">
        <p>
          {t("Immutable system snapshot issued by school accounts.", "विद्यालय लेखा द्वारा जारी अपरिवर्तनीय रसीद प्रतिलिपि।")}
          {snap.issuerProfileId ? ` · Ref: ${String(snap.issuerProfileId).slice(0, 8)}` : ""}
        </p>
        <div className="border-t border-slate-500 pt-1.5 min-w-[160px] text-center">
          {t("Authorised Signatory", "अधिकृत हस्ताक्षरकर्ता")}
        </div>
      </div>
    </div>
  );
}
