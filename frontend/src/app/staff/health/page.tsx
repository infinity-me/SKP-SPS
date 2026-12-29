"use client";

import { useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface VisitRow { id: string; visit_date: string; complaint_category: string; family_summary_released: boolean }

export default function HealthPage() {
  const { t } = useOfficeLocale();
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/health", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Restricted to authorised school nurse with MFA. General admins and principals cannot access clinical notes.", "केवल अधिकृत विद्यालय नर्स (MFA सहित) के लिए सीमित।"));
        return;
      }
      setVisits(j.visits ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <DepartmentWorkspace
      titleEn="Restricted Health Desk"
      titleHi="सीमित स्वास्थ्य डेस्क"
      subtitleEn="Nurse-only clinical records. Separated from emergency contacts, admins, teachers, and general analytics."
      subtitleHi="केवल नर्स के लिए सीमित स्वास्थ्य रिकॉर्ड।"
      loading={loading}
      error={error}
      restricted
      onRetry={() => void load()}
    >
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h2 className="text-base font-bold text-[#183451] mb-2">{t("Recent health visits", "हालिया स्वास्थ्य विज़िट")} ({visits.length})</h2>
        {visits.length === 0 ? <p className="text-sm text-slate-600">{t("No health visits recorded.", "अभी कोई विज़िट दर्ज नहीं है।")}</p> : (
          <div className="divide-y divide-slate-200">
            {visits.map((v) => <div key={v.id} className="py-2.5 flex justify-between text-sm"><span className="font-bold text-[#183451]">{v.visit_date} · {v.complaint_category}</span><span className="text-xs text-slate-600">{v.family_summary_released ? t("Summary shared", "सारांश साझा") : t("Private", "निजी")}</span></div>)}
          </div>
        )}
      </div>
    </DepartmentWorkspace>
  );
}
