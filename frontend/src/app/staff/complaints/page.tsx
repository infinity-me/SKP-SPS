"use client";

import { useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface CaseRow { id: string; case_ref: string; category: string; subject: string; status: string; appeal_status: string | null }

export default function ComplaintsPage() {
  const { t } = useOfficeLocale();
  const [enabled, setEnabled] = useState(true);
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/complaints", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Restricted complaint handler permission (MFA) is required.", "सीमित शिकायत प्रबंधन अधिकार व MFA आवश्यक हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setCases(j.cases ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <DepartmentWorkspace
      titleEn="Complaints & Confidential Escalation"
      titleHi="शिकायत व गोपनीय एस्केलेशन"
      subtitleEn="Conflict-free routing, internal vs family replies separated, independent appeals, and excluded from analytics."
      subtitleHi="निष्पक्ष आवंटन, निजी व पारिवारिक उत्तर अलग, स्वतंत्र अपील।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      restricted
      onRetry={() => void load()}
    >
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h2 className="text-base font-bold text-[#183451] mb-3">{t("Assigned confidential queue", "गोपनीय शिकायत सूची")} ({cases.length})</h2>
        {cases.length === 0 ? <p className="text-sm text-slate-600">{t("No open cases visible for your account.", "आपके खाते के लिए कोई खुला मामला नहीं।")}</p> : (
          <div className="divide-y divide-slate-200">
            {cases.map((c) => <div key={c.id} className="py-2.5 flex justify-between text-sm"><span className="font-bold text-[#183451]">{c.case_ref} · {c.subject}</span><span className="text-xs text-slate-600">{c.status}</span></div>)}
          </div>
        )}
      </div>
    </DepartmentWorkspace>
  );
}
