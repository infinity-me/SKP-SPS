"use client";

import { useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

export default function HostelPage() {
  const { t } = useOfficeLocale();
  const [enabled, setEnabled] = useState(false);
  const [buildings, setBuildings] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/hostel", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (r.status === 403 && j?.code === "DEPARTMENT_DISABLED") {
        setEnabled(false);
        return;
      }
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Hostel permission is required.", "छात्रावास अधिकार आवश्यक हैं।"));
        return;
      }
      setEnabled(true);
      setBuildings(j.buildings ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <DepartmentWorkspace
      titleEn="Optional Hostel Workspace"
      titleHi="वैकल्पिक छात्रावास कार्यक्षेत्र"
      subtitleEn="Default OFF until SKP confirms hostel operations. Public site and Family menus stay silent while off."
      subtitleHi="विद्यालय की पुष्टि तक यह मॉड्यूल बंद रहता है।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      onRetry={() => void load()}
    >
      {enabled ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-[#183451]">{t("Buildings", "भवन")} ({buildings.length})</h2>
          {buildings.length === 0 ? <p className="text-sm text-slate-600 mt-2">{t("No hostel buildings configured.", "कोई छात्रावास भवन सेट नहीं है।")}</p> : (
            <ul className="mt-2 space-y-2">{buildings.map((b) => <li key={b.id} className="text-sm font-semibold text-[#183451]">{b.name} · {b.status}</li>)}</ul>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 text-sm text-slate-600">
          {t("No hostel records are accessible while the hostel module is turned off.", "छात्रावास मॉड्यूल बंद रहते हुए कोई रिकॉर्ड उपलब्ध नहीं है।")}
        </div>
      )}
    </DepartmentWorkspace>
  );
}
