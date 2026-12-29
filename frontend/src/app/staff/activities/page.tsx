"use client";

import { useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

export default function ActivitiesPage() {
  const { t } = useOfficeLocale();
  const [enabled, setEnabled] = useState(true);
  const [clubs, setClubs] = useState<Array<{ id: string; name: string; capacity: number; status: string }>>([]);
  const [alumni, setAlumni] = useState<Array<{ id: string; full_name: string; graduation_year: number; status: string; consent_public_listing: boolean }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/activities", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Activities or alumni permission is required.", "गतिविधि या पूर्व छात्र अधिकार आवश्यक हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setClubs(j.clubs ?? []);
      setAlumni(j.alumni ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <DepartmentWorkspace
      titleEn="Clubs, Events & Alumni"
      titleHi="क्लब, कार्यक्रम व पूर्व छात्र"
      subtitleEn="Capacity waitlists, separate photo/publicity consent, and privacy-safe alumni listings."
      subtitleHi="प्रतीक्षा सूची, अलग फोटो सहमति व गोपनीय पूर्व छात्र सूची।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      onRetry={() => void load()}
    >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-[#183451] mb-3">{t("Clubs", "क्लब")} ({clubs.length})</h2>
          {clubs.length === 0 ? <p className="text-sm text-slate-600">{t("No clubs created yet.", "अभी कोई क्लब नहीं है।")}</p> : (
            <div className="divide-y divide-slate-200">{clubs.map((c) => <div key={c.id} className="py-2.5 flex justify-between text-sm"><span className="font-bold text-[#183451]">{c.name}</span><span className="text-xs text-slate-600">{c.capacity} · {c.status}</span></div>)}</div>
          )}
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-[#183451] mb-3">{t("Alumni review queue", "पूर्व छात्र समीक्षा सूची")} ({alumni.length})</h2>
          {alumni.length === 0 ? <p className="text-sm text-slate-600">{t("No alumni registrations yet.", "अभी कोई पूर्व छात्र पंजीकरण नहीं।")}</p> : (
            <div className="divide-y divide-slate-200">{alumni.map((a) => <div key={a.id} className="py-2.5 flex justify-between text-sm"><span className="font-bold text-[#183451]">{a.full_name} ({a.graduation_year})</span><span className="text-xs text-slate-600">{a.status}</span></div>)}</div>
          )}
        </div>
      </div>
    </DepartmentWorkspace>
  );
}
