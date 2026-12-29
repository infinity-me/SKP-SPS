"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface ApprovalRow { id: string; domain: string; entity_type: string; title: string; amount_paise: number | null; status: string; version: number; created_at: string }

const inr = (p: number | null | undefined) =>
  p == null ? "—" : `₹${(Number(p) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;

export default function ManagementPage() {
  const { t } = useOfficeLocale();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [data, setData] = useState<Record<string, any> | null>(null);
  const [noteMap, setNoteMap] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/management/academics", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Management report access denied.", "प्रबंधन रिपोर्ट पहुँच अस्वीकृत।"));
        return;
      }
      setData(j);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(ap: ApprovalRow, decision: "approved" | "rejected" | "returned") {
    setError("");
    setSuccess("");
    const r = await fetch("/api/v1/management/academics", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approvalId: ap.id, decision, expectedVersion: ap.version, note: noteMap[ap.id] || "" }),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Decision failed. Confirm policy and MFA.", "निर्णय विफल। नीति और MFA जाँचें।"));
      return;
    }
    setSuccess(t(`Request ${decision}.`, `अनुरोध ${decision}।`));
    await load();
  }

  const fin = data?.finance;
  const adm = data?.admissionsConversion;
  const pupils = data?.activePupils;
  const approvals = (data?.approvals ?? []) as ApprovalRow[];
  const policiesCount = Number(data?.approvalPoliciesConfigured || 0);

  return (
    <DepartmentWorkspace
      titleEn="Principal & Management Overview"
      titleHi="प्रधानाचार्य और प्रबंधन सारांश"
      subtitleEn="What needs a decision today — reconciled school totals (IST). Restricted notes are excluded."
      subtitleHi="आज के निर्णय योग्य कार्य — मिलान किए गए आँकड़े (IST)। निजी नोट्स शामिल नहीं हैं।"
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
      actions={
        <a href="/api/v1/management/academics?export=summary_csv" className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-[#183451]">
          <Download size={15} aria-hidden="true" />
          {t("Export summary CSV", "सारांश CSV")}
        </a>
      }
    >
      {data && (
        <div className="space-y-6">
          <p className="text-xs font-medium text-slate-600">
            {t(`Scope: All authorised branches · Report date: ${data.asOfDate || ""} (IST)`, `दायरा: सभी अधिकृत शाखाएँ · दिनांक: ${data.asOfDate || ""} (IST)`)}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-xs font-semibold text-slate-500">{t("Active students", "सक्रिय छात्र")}</p>
              <p className="text-2xl font-black text-[#183451] mt-1">{pupils?.count != null ? pupils.count : t("Unavailable", "अनुपलब्ध")}</p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-xs font-semibold text-slate-500">{t("Admissions conversion", "प्रवेश रूपांतरण")}</p>
              <p className="text-2xl font-black text-[#183451] mt-1">{adm?.ratePercent != null ? `${Number(adm.ratePercent).toFixed(2)}%` : "—"}</p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-xs font-semibold text-slate-500">{t("Net receipts", "शुद्ध प्राप्तियाँ")}</p>
              <p className="text-2xl font-black text-emerald-800 mt-1">{fin?.status === "ok" ? inr(fin.netReceiptsPaise) : t("Unavailable", "अनुपलब्ध")}</p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-xs font-semibold text-slate-500">{t("Outstanding dues", "बकाया शुल्क")}</p>
              <p className="text-2xl font-black text-amber-900 mt-1">{fin?.status === "ok" ? inr(fin.positiveDuesPaise) : t("Unavailable", "अनुपलब्ध")}</p>
              {fin?.status === "ok" && fin?.unappliedCreditsPaise > 0 && <p className="text-xs text-slate-500 mt-0.5">{t("Unapplied credit", "अप्रयुक्त क्रेडिट")}: {inr(fin.unappliedCreditsPaise)}</p>}
              {fin?.status === "ok" && fin?.pendingClaimsPaise > 0 && <p className="text-xs text-slate-500">{t("Pending claims", "लंबित दावे")}: {inr(fin.pendingClaimsPaise)}</p>}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#183451]">{t("Pending approval queue", "लंबित स्वीकृति सूची")} ({approvals.length})</h2>
              <span className="text-xs font-semibold text-slate-600">{policiesCount === 0 ? t("No active approval policy configured (fail-closed)", "कोई स्वीकृति नीति सेट नहीं (सुरक्षित रूप से बंद)") : t(`${policiesCount} active policy rule(s)`, `${policiesCount} सक्रिय नीति नियम`)}</span>
            </div>
            {approvals.length === 0 ? (
              <p className="text-sm text-slate-500">{t("Nothing waiting for approval.", "कोई लंबित स्वीकृति नहीं।")}</p>
            ) : approvals.map((ap) => (
              <div key={ap.id} className="border-t border-slate-100 pt-3 flex flex-wrap justify-between items-center gap-3 text-sm">
                <div>
                  <p className="font-semibold text-[#183451]">{ap.title}</p>
                  <p className="text-xs text-slate-500 capitalize">{ap.domain} · {ap.entity_type.replace(/_/g, " ")} · {inr(ap.amount_paise)}</p>
                </div>
                <div className="flex flex-wrap gap-2 items-center">
                  <input value={noteMap[ap.id] || ""} onChange={(e) => setNoteMap((p) => ({ ...p, [ap.id]: e.target.value }))} placeholder={t("Decision note", "टिप्पणी")} className="min-h-[38px] rounded-lg border border-slate-300 px-2 text-xs" />
                  <button type="button" onClick={() => void decide(ap, "approved")} className="min-h-[38px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold">{t("Approve", "स्वीकृत")}</button>
                  <button type="button" onClick={() => void decide(ap, "returned")} className="min-h-[38px] px-3 rounded-lg border border-amber-400 text-amber-900 text-xs font-bold">{t("Return", "वापस")}</button>
                  <button type="button" onClick={() => void decide(ap, "rejected")} className="min-h-[38px] px-3 rounded-lg border border-red-300 text-red-700 text-xs font-bold">{t("Reject", "अस्वीकृत")}</button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <Link href="/staff/departments" className="min-h-[40px] inline-flex items-center px-3 rounded-xl border border-slate-300 bg-white font-semibold text-[#183451]">{t("Department controls", "विभागीय नियंत्रण")}</Link>
            <Link href="/staff/admissions" className="min-h-[40px] inline-flex items-center px-3 rounded-xl border border-slate-300 bg-white font-semibold text-[#183451]">{t("Admissions", "प्रवेश")}</Link>
            <Link href="/staff/finance" className="min-h-[40px] inline-flex items-center px-3 rounded-xl border border-slate-300 bg-white font-semibold text-[#183451]">{t("Fees & accounts", "फ़ीस व लेखा")}</Link>
          </div>
        </div>
      )}
    </DepartmentWorkspace>
  );
}
