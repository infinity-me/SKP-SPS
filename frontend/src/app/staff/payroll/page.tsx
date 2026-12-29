"use client";

import { useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface RunRow { id: string; period_month: string; run_kind: string; revision_no: number; status: string; total_net_paise: number; bank_settled: boolean }

export default function PayrollPage() {
  const { t } = useOfficeLocale();
  const [enabled, setEnabled] = useState(true);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/payroll", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Segregated payroll permission (MFA) is required.", "अलग वेतन अधिकार व MFA सत्यापन आवश्यक हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setRuns(j.runs ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(runId: string, action: "review" | "approve" | "release") {
    const r = await fetch("/api/v1/staff/payroll", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, runId }),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Action rejected.", "कार्रवाई अस्वीकृत हुई।"));
      return;
    }
    setSuccess(t("Payroll status updated. No bank transfer was initiated.", "वेतन स्थिति अपडेट हुई। कोई बैंक ट्रांसफ़र नहीं किया गया।"));
    await load();
  }

  return (
    <DepartmentWorkspace
      titleEn="Payroll & Payslips"
      titleHi="वेतन व पेस्लिप"
      subtitleEn="Separate prepare, review, approve, and release workflow. Real bank disbursement is strictly disabled."
      subtitleHi="तैयारी, समीक्षा, मंज़ूरी व जारी करने का अलग क्रम। वास्तविक बैंक भुगतान बंद है।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      success={success}
      restricted
      onRetry={() => void load()}
    >
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
          {t("Test-only bank format only. Released payslips do not indicate bank settlement.", "केवल परीक्षण बैंक फ़ॉर्मेट। जारी पेस्लिप वास्तविक भुगतान की पुष्टि नहीं है।")}
        </p>
        {runs.length === 0 ? <p className="text-sm text-slate-600">{t("No payroll runs drafted yet.", "अभी कोई वेतन रन तैयार नहीं है।")}</p> : (
          <div className="divide-y divide-slate-200">
            {runs.map((r) => (
              <div key={r.id} className="py-3 flex flex-wrap justify-between items-center gap-3">
                <div>
                  <p className="text-sm font-bold text-[#183451]">{r.period_month} · {r.run_kind} #{r.revision_no}</p>
                  <p className="text-xs text-slate-600">{t("Net total", "कुल शुद्ध वेतन")}: ₹{(r.total_net_paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })} · {r.status} · {r.bank_settled ? t("Settled", "भुगतान पूर्ण") : t("Not bank-settled", "बैंक निपटान लंबित")}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {r.status === "draft" && <button type="button" onClick={() => void act(r.id, "review")} className="min-h-[44px] px-3 rounded-lg bg-[#183451] text-white text-xs font-bold">{t("Review", "समीक्षा")}</button>}
                  {r.status === "reviewed" && <button type="button" onClick={() => void act(r.id, "approve")} className="min-h-[44px] px-3 rounded-lg bg-[#183451] text-white text-xs font-bold">{t("Approve", "मंज़ूर")}</button>}
                  {r.status === "approved" && <button type="button" onClick={() => void act(r.id, "release")} className="min-h-[44px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold">{t("Release slips", "स्लिप जारी करें")}</button>}
                  {(r.status === "locked" || r.status === "released") && (
                    <a href={`/api/v1/staff/payroll?format=test_bank_csv&runId=${r.id}`} className="min-h-[44px] inline-flex items-center px-3 rounded-lg border border-slate-300 text-xs font-bold text-[#183451]">{t("Test bank CSV", "परीक्षण बैंक CSV")}</a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </DepartmentWorkspace>
  );
}
