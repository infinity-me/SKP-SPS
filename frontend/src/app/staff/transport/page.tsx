"use client";

import { useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface VehicleRow { id: string; vehicle_no: string; label: string; capacity: number; status: string }
interface TripRow { id: string; trip_date: string; direction: string; status: string; exception_note: string | null }

export default function TransportPage() {
  const { t } = useOfficeLocale();
  const [enabled, setEnabled] = useState(true);
  const [locationEnabled, setLocationEnabled] = useState(false);
  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [trips, setTrips] = useState<TripRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/transport", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Transport access is required.", "परिवहन अधिकार आवश्यक हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setLocationEnabled(Boolean(j.locationEnabled));
      setVehicles(j.vehicles ?? []);
      setTrips(j.trips ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <DepartmentWorkspace
      titleEn="Transport, Routes & Trip Rosters"
      titleHi="परिवहन, रूट व यात्रा सूची"
      subtitleEn="Capacity-checked assignments, assigned driver rosters, manual drop verification, and breakdowns."
      subtitleHi="क्षमता जाँच, चालक यात्रा सूची, मैनुअल ड्रॉप सत्यापन व खराबी सूचना।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      onRetry={() => void load()}
    >
      <div className="space-y-4">
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-700">
          {locationEnabled
            ? t("Consented trip-only vehicle location is enabled. Manual verification remains mandatory.", "सहमति-आधारित यात्रा लोकेशन चालू है। मैनुअल सत्यापन अनिवार्य है।")
            : t("Optional vehicle location tracking is OFF. Drivers and attendants record boarding and drop manually.", "वैकल्पिक वाहन लोकेशन बंद है। चालक व सहायक मैनुअल बोर्डिंग/ड्रॉप दर्ज करते हैं।")}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <h2 className="text-base font-bold text-[#183451] mb-3">{t("Vehicles", "वाहन")} ({vehicles.length})</h2>
            {vehicles.length === 0 ? <p className="text-sm text-slate-600">{t("No vehicles assigned or visible for your role.", "आपकी भूमिका के लिए कोई वाहन उपलब्ध नहीं।")}</p> : (
              <div className="divide-y divide-slate-200">
                {vehicles.map((v) => <div key={v.id} className="py-2.5 flex justify-between"><span className="text-sm font-bold text-[#183451]">{v.vehicle_no} · {v.label}</span><span className="text-xs text-slate-600">{v.capacity} seats · {v.status}</span></div>)}
              </div>
            )}
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <h2 className="text-base font-bold text-[#183451] mb-3">{t("Trips", "यात्राएँ")} ({trips.length})</h2>
            {trips.length === 0 ? <p className="text-sm text-slate-600">{t("No trips scheduled yet.", "अभी कोई यात्रा निर्धारित नहीं है।")}</p> : (
              <div className="divide-y divide-slate-200">
                {trips.map((tr) => <div key={tr.id} className="py-2.5 flex justify-between"><span className="text-sm font-bold text-[#183451]">{tr.trip_date} · {tr.direction}</span><span className="text-xs text-slate-600">{tr.status}</span></div>)}
              </div>
            )}
          </div>
        </div>
      </div>
    </DepartmentWorkspace>
  );
}
