"use client";

import { useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface CaseRow { id: string; case_ref: string; intake_category: string; status: string }

export default function CounsellingPage() {
  const { t } = useOfficeLocale();
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/counselling", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Restricted to the owning counsellor with MFA. No admin, HR, nurse, or principal override exists.", "केवल संबंधित परामर्शदाता (MFA सहित) के लिए सीमित।"));
        return;
      }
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
      titleEn="Restricted Counselling Desk"
      titleHi="सीमित परामर्श डेस्क"
      subtitleEn="Independent counsellor case ownership. Excluded from general search, broadcasts, and management analytics."
      subtitleHi="स्वतंत्र परामर्शदाता मामले। सामान्य खोज और विश्लेषण से बाहर।"
      loading={loading}
      error={error}
      restricted
      onRetry={() => void load()}
    >
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h2 className="text-base font-bold text-[#183451] mb-2">{t("My assigned cases", "मेरे मामले")} ({cases.length})</h2>
        {cases.length === 0 ? <p className="text-sm text-slate-600">{t("No assigned counselling cases.", "कोई मामला आवंटित नहीं।")}</p> : (
          <div className="divide-y divide-slate-200">
            {cases.map((c) => <div key={c.id} className="py-2.5 flex justify-between text-sm"><span className="font-bold text-[#183451]">{c.case_ref} · {c.intake_category}</span><span className="text-xs text-slate-600">{c.status}</span></div>)}
          </div>
        )}
      </div>
    </DepartmentWorkspace>
  );
}
