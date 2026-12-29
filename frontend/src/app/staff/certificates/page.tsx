"use client";

import { useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface CertReq { id: string; certificate_type: string; purpose: string; status: string }
interface IssuedCert { id: string; certificate_type: string; serial_no: string; issued_on: string; revoked_at: string | null }

export default function CertificatesPage() {
  const { t } = useOfficeLocale();
  const [enabled, setEnabled] = useState(true);
  const [requests, setRequests] = useState<CertReq[]>([]);
  const [issued, setIssued] = useState<IssuedCert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/certificates", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Certificate access is required.", "प्रमाणपत्र अधिकार आवश्यक हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setRequests(j.requests ?? []);
      setIssued(j.issued ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function issue(requestId: string) {
    setError("");
    setSuccess("");
    const r = await fetch("/api/v1/staff/certificates", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "approve_and_issue", requestId }),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Could not issue certificate.", "प्रमाणपत्र जारी नहीं हो सका।"));
      return;
    }
    setSuccess(t(`Issued serial ${j.certificate?.serial_no}.`, `क्रमांक ${j.certificate?.serial_no} जारी किया गया।`));
    await load();
  }

  return (
    <DepartmentWorkspace
      titleEn="Certificates & Verification"
      titleHi="प्रमाणपत्र व सत्यापन"
      subtitleEn="Atomic serial allocation, immutable records, revocations, and opaque public verification codes."
      subtitleHi="अद्वितीय क्रमांक, अपरिवर्तनीय रिकॉर्ड, रद्दीकरण व सुरक्षित QR सत्यापन।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-[#183451] mb-3">{t("Pending requests", "लंबित अनुरोध")} ({requests.length})</h2>
          {requests.length === 0 ? <p className="text-sm text-slate-600">{t("No certificate requests.", "कोई प्रमाणपत्र अनुरोध नहीं।")}</p> : (
            <div className="divide-y divide-slate-200">
              {requests.map((q) => (
                <div key={q.id} className="py-2.5 flex justify-between items-center gap-2">
                  <div><p className="text-sm font-bold text-[#183451]">{q.certificate_type}</p><p className="text-xs text-slate-600">{q.purpose} · {q.status}</p></div>
                  {q.status !== "issued" && <button type="button" onClick={() => void issue(q.id)} className="min-h-[44px] px-3 rounded-lg bg-[#183451] text-white text-xs font-bold">{t("Approve & issue", "मंज़ूर व जारी")}</button>}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-[#183451] mb-3">{t("Issued certificates", "जारी प्रमाणपत्र")} ({issued.length})</h2>
          {issued.length === 0 ? <p className="text-sm text-slate-600">{t("No certificates issued yet.", "अभी कोई प्रमाणपत्र जारी नहीं।")}</p> : (
            <div className="divide-y divide-slate-200">
              {issued.map((c) => <div key={c.id} className="py-2.5 flex justify-between text-sm"><span className="font-bold text-[#183451]">{c.serial_no} · {c.certificate_type}</span><span className="text-xs text-slate-600">{c.revoked_at ? t("Revoked", "रद्द") : c.issued_on}</span></div>)}
            </div>
          )}
        </div>
      </div>
    </DepartmentWorkspace>
  );
}
