"use client";

import { useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface FlagRow {
  key: string;
  enabled: boolean;
  version: number;
  wind_down_started_at?: string | null;
  wind_down_reason?: string | null;
  description?: string;
  updated_at?: string;
}

const LABELS: Record<string, { en: string; hi: string }> = {
  front_office_enabled: { en: "Front office & gate security", hi: "फ़्रंट डेस्क व गेट सुरक्षा" },
  hr_enabled: { en: "HR & staff attendance", hi: "मानव संसाधन व स्टाफ़ उपस्थिति" },
  payroll_enabled: { en: "Payroll & payslips", hi: "वेतन व पेस्लिप" },
  library_enabled: { en: "Library", hi: "पुस्तकालय" },
  transport_enabled: { en: "Transport", hi: "परिवहन" },
  transport_location_enabled: { en: "Optional trip-only vehicle location", hi: "वैकल्पिक यात्रा वाहन लोकेशन" },
  inventory_enabled: { en: "Inventory, purchasing & assets", hi: "इन्वेंटरी, ख़रीद व संपत्ति" },
  hostel_enabled: { en: "Optional hostel module", hi: "वैकल्पिक छात्रावास मॉड्यूल" },
  health_enabled: { en: "Restricted health desk", hi: "सीमित स्वास्थ्य डेस्क" },
  counselling_enabled: { en: "Restricted counselling desk", hi: "सीमित परामर्श डेस्क" },
  certificates_enabled: { en: "Certificates & verification", hi: "प्रमाणपत्र व सत्यापन" },
  activities_enabled: { en: "Clubs, events & alumni", hi: "क्लब, कार्यक्रम व पूर्व छात्र" },
  complaints_enabled: { en: "Complaints & confidential escalation", hi: "शिकायत व गोपनीय एस्केलेशन" },
};

export default function DepartmentControlsPage() {
  const { t } = useOfficeLocale();
  const [flags, setFlags] = useState<FlagRow[]>([]);
  const [obligations, setObligations] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/flags", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Settings permission required.", "सेटिंग्स अधिकार आवश्यक हैं।"));
        return;
      }
      setFlags(j.flags ?? []);
      setObligations(j.obligations ?? {});
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const [windDownKey, setWindDownKey] = useState<string | null>(null);
  const [windDownReason, setWindDownReason] = useState("");

  async function toggle(f: FlagRow, nextVal: boolean, confirmWindDown = false, reason = "") {
    setError("");
    setSuccess("");
    const r = await fetch("/api/v1/staff/flags", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        key: f.key,
        enabled: nextVal,
        expectedVersion: f.version,
        confirmWindDown,
        reason: reason.trim() || undefined,
      }),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      if (j?.code === "ACTIVE_OBLIGATIONS_EXIST") {
        setWindDownKey(f.key);
      }
      setError(j?.message || t("Could not update department state. Verify MFA.", "स्थिति बदली नहीं जा सकी। MFA सत्यापित करें।"));
      return;
    }
    setWindDownKey(null);
    setWindDownReason("");
    setSuccess(
      confirmWindDown
        ? t("Module entered safe wind-down mode.", "मॉड्यूल सुरक्षित वाइंड-डाउन मोड में चला गया।")
        : t("Department setting saved.", "विभागीय सेटिंग सहेजी गई।")
    );
    await load();
  }

  return (
    <DepartmentWorkspace
      titleEn="Department Activation Controls"
      titleHi="विभागीय सक्रियण नियंत्रण"
      subtitleEn="Keep unconfirmed services turned off for families and public visitors. Hostel and vehicle location default off."
      subtitleHi="अपुष्ट सेवाएँ परिवारों और आम आगंतुकों के लिए बंद रखें। छात्रावास और वाहन लोकेशन डिफ़ॉल्ट रूप से बंद हैं।"
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {flags.map((f) => {
          const lbl = LABELS[f.key] ?? { en: f.key, hi: f.key };
          const openCount = obligations[f.key] ?? 0;
          const needsWindDown = windDownKey === f.key;
          return (
            <div key={f.key} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-bold text-[#183451]">{t(lbl.en, lbl.hi)}</p>
                  <p className="text-xs text-slate-600 mt-0.5">{f.description || ""}</p>
                  {openCount > 0 && (
                    <p className="text-xs font-semibold text-amber-800 mt-1">
                      {t(`Active open obligations: ${openCount}`, `सक्रिय लंबित कार्य: ${openCount}`)}
                    </p>
                  )}
                  {f.wind_down_started_at && !f.enabled && (
                    <p className="text-xs font-semibold text-amber-900 mt-1">
                      {t(`In wind-down mode: ${f.wind_down_reason || "Closing existing work"}`, `वाइंड-डाउन मोड में: ${f.wind_down_reason || "पुराना कार्य समाप्त किया जा रहा है"}`)}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void toggle(f, !f.enabled)}
                  className={`min-h-[44px] px-4 rounded-xl text-xs font-bold shrink-0 ${
                    f.enabled ? "bg-emerald-700 text-white" : "bg-slate-200 text-slate-800"
                  }`}
                >
                  {f.enabled ? t("Enabled", "सक्रिय") : t("Inactive", "निष्क्रिय")}
                </button>
              </div>
              {needsWindDown && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                  <p className="text-xs font-semibold text-amber-950">
                    {t(
                      "Open records still exist. Confirm wind-down to stop new intake while letting staff finish existing records.",
                      "अभी लंबित रिकॉर्ड मौजूद हैं। नई प्रविष्टि रोकने और पुराने रिकॉर्ड पूरे करने हेतु वाइंड-डाउन की पुष्टि करें।"
                    )}
                  </p>
                  <input
                    type="text"
                    value={windDownReason}
                    onChange={(e) => setWindDownReason(e.target.value)}
                    placeholder={t("Reason for wind-down", "वाइंड-डाउन का कारण")}
                    className="w-full min-h-[40px] rounded-lg border border-amber-300 bg-white px-3 text-xs"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void toggle(f, false, true, windDownReason || "Safe wind-down")}
                      className="min-h-[40px] px-3 rounded-lg bg-amber-700 text-white text-xs font-bold"
                    >
                      {t("Confirm wind-down", "वाइंड-डाउन पुष्टि करें")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setWindDownKey(null)}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                    >
                      {t("Cancel", "रद्द करें")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </DepartmentWorkspace>
  );
}
