"use client";

import { useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface VisitorRow {
  id: string;
  badge_code: string;
  visitor_name: string;
  purpose: string;
  host_decision: string;
  status: string;
  checked_in_at: string | null;
}

export default function FrontOfficePage() {
  const { t } = useOfficeLocale();
  const [enabled, setEnabled] = useState(true);
  const [visitors, setVisitors] = useState<VisitorRow[]>([]);
  const [evac, setEvac] = useState<VisitorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [visitorName, setVisitorName] = useState("");
  const [purpose, setPurpose] = useState("");
  const [badgeCode, setBadgeCode] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/front-office", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Front office access is required.", "फ़्रंट डेस्क अधिकार आवश्यक हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setVisitors(j.visitors ?? []);
      setEvac(j.evacuationRegister ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submitVisitor(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");
    const r = await fetch("/api/v1/staff/front-office", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_visitor", visitorName, purpose, badgeCode: badgeCode || undefined }),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Could not record visitor.", "आगंतुक दर्ज नहीं हो सका।"));
      return;
    }
    setVisitorName("");
    setPurpose("");
    setBadgeCode("");
    setSuccess(t("Visitor recorded and awaiting host approval.", "आगंतुक दर्ज किया गया (होस्ट मंज़ूरी लंबित)।"));
    await load();
  }

  async function act(visitorId: string, action: "host_decide" | "checkout", decision?: string) {
    setError("");
    setSuccess("");
    const r = await fetch("/api/v1/staff/front-office", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, visitorId, decision }),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Action could not be completed.", "कार्रवाई पूरी नहीं हो सकी।"));
      return;
    }
    setSuccess(t("Visitor register updated.", "आगंतुक रजिस्टर अपडेट किया गया।"));
    await load();
  }

  return (
    <DepartmentWorkspace
      titleEn="Front Office, Visitors & Gate Security"
      titleHi="फ़्रंट डेस्क, आगंतुक व गेट सुरक्षा"
      subtitleEn="Host-approved walk-ins, unique non-reusable badges, restricted pickup holds, and printable evacuation list."
      subtitleHi="होस्ट मंज़ूरी वाले आगंतुक, अद्वितीय बैज, प्रतिबंधित पिकअप रोक व प्रिंट योग्य आपात सूची।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
      actions={
        <button type="button" onClick={() => window.print()} className="min-h-[44px] px-4 rounded-xl bg-[#183451] text-white text-sm font-semibold">
          {t("Print evacuation list", "आपात सूची प्रिंट करें")}
        </button>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form onSubmit={submitVisitor} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 print:hidden">
          <h2 className="text-base font-bold text-[#183451]">{t("Register visitor", "नया आगंतुक दर्ज करें")}</h2>
          <label className="block text-xs font-semibold text-slate-700">
            {t("Visitor name", "आगंतुक नाम")}
            <input required value={visitorName} onChange={(e) => setVisitorName(e.target.value)} className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            {t("Purpose of visit", "आने का कारण")}
            <input required value={purpose} onChange={(e) => setPurpose(e.target.value)} className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            {t("Badge number (optional)", "बैज संख्या (वैकल्पिक)")}
            <input value={badgeCode} onChange={(e) => setBadgeCode(e.target.value)} className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
          </label>
          <button type="submit" className="w-full min-h-[44px] rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Save visitor entry", "प्रविष्टि सहेजें")}</button>
        </form>

        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#183451]">{t("Visitor log & currently on site", "आगंतुक सूची व परिसर में उपस्थित")}</h2>
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-slate-100 text-[#183451]">{t("On site", "परिसर में")}: {evac.length}</span>
          </div>
          {visitors.length === 0 ? (
            <p className="text-sm text-slate-600">{t("No visitors recorded yet.", "अभी कोई आगंतुक दर्ज नहीं है।")}</p>
          ) : (
            <div className="divide-y divide-slate-200">
              {visitors.map((v) => (
                <div key={v.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-[#183451]">{v.visitor_name} · <span className="font-normal text-slate-600">{v.badge_code}</span></p>
                    <p className="text-xs text-slate-600">{v.purpose} · {v.status.replace(/_/g, " ")}</p>
                  </div>
                  <div className="flex gap-2 print:hidden">
                    {v.status === "awaiting_host" && (
                      <>
                        <button type="button" onClick={() => void act(v.id, "host_decide", "approved")} className="min-h-[44px] px-3 rounded-lg bg-[#183451] text-white text-xs font-bold">{t("Approve & check in", "मंज़ूर व चेक-इन")}</button>
                        <button type="button" onClick={() => void act(v.id, "host_decide", "denied")} className="min-h-[44px] px-3 rounded-lg border border-red-300 text-red-700 text-xs font-bold">{t("Deny", "अस्वीकार")}</button>
                      </>
                    )}
                    {v.status === "checked_in" && (
                      <button type="button" onClick={() => void act(v.id, "checkout")} className="min-h-[44px] px-3 rounded-lg border border-slate-300 text-[#183451] text-xs font-bold">{t("Check out", "चेक-आउट")}</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </DepartmentWorkspace>
  );
}
