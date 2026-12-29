"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface StudentRef { id: string; full_name: string; admission_no: string }
interface ReqRow { id: string; student_name?: string; certificate_type: string; purpose: string; status: string }
interface IssuedRow { id: string; student_name?: string; certificate_type: string; serial_no: string; issued_on: string; pdf_status: string; pdf_error: string | null; revoked_at: string | null; revoke_reason: string | null }

export default function CertificatesPage() {
  const { t } = useOfficeLocale();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [onceCode, setOnceCode] = useState<string | null>(null);
  const [requests, setRequests] = useState<ReqRow[]>([]);
  const [issued, setIssued] = useState<IssuedRow[]>([]);
  const [students, setStudents] = useState<StudentRef[]>([]);

  const [stuId, setStuId] = useState("");
  const [certType, setCertType] = useState("bonafide");
  const [purpose, setPurpose] = useState("Official verification");
  const [revokeReason, setRevokeReason] = useState<Record<string, string>>({});
  const [retryCode, setRetryCode] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/certificates", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Certificate access denied.", "प्रमाणपत्र पहुँच अस्वीकृत।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setRequests(j.requests ?? []);
      setIssued(j.issued ?? []);
      setStudents(j.students ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function post(payload: Record<string, unknown>, okMsg: string) {
    setError("");
    setSuccess("");
    setOnceCode(null);
    const r = await fetch("/api/v1/staff/certificates", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Certificate action failed.", "प्रमाणपत्र कार्य विफल रहा।"));
      return false;
    }
    if (j.verificationCodeOnce) setOnceCode(String(j.verificationCodeOnce));
    if (payload.action === "approve_and_issue" && j.certificate?.pdf_status === "failed") {
      setError(t("Certificate issued. PDF preparation failed — use Retry PDF below with the shown code.", "प्रमाणपत्र जारी हुआ। PDF तैयार नहीं हुआ — नीचे दिए गए कोड से पुनः प्रयास करें।"));
      await load();
      return true;
    }
    setSuccess(okMsg);
    await load();
    return true;
  }

  return (
    <DepartmentWorkspace
      titleEn="Certificates & Verification"
      titleHi="प्रमाणपत्र और सत्यापन"
      subtitleEn="Separate requester and approver required. Issues printable A4 PDFs with opaque QR codes."
      subtitleHi="अनुरोधकर्ता और स्वीकृतिदाता अलग होने चाहिए। ओपेक QR सहित प्रिंट योग्य A4 PDF जारी होते हैं।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      {onceCode && (
        <div role="status" className="rounded-xl border border-emerald-400 bg-emerald-50 p-4 text-sm text-emerald-950 space-y-1">
          <p className="font-bold">{t("Verification code (shown once — share safely with the issued PDF):", "सत्यापन कोड (केवल एक बार दिखाया गया):")}</p>
          <p className="font-mono text-base break-all">{onceCode}</p>
          <a href={`/verify-certificate?code=${encodeURIComponent(onceCode)}`} target="_blank" rel="noopener noreferrer" className="underline text-xs font-bold">
            {t("Test public verification link", "सार्वजनिक सत्यापन लिंक जाँचें")}
          </a>
        </div>
      )}

      <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_request", studentId: stuId, certificateType: certType, purpose }, t("Certificate request created.", "प्रमाणपत्र अनुरोध बनाया गया।")); }} className="bg-white rounded-2xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
        <select required value={stuId} onChange={(e) => setStuId(e.target.value)} className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm">
          <option value="">{t("Choose student", "छात्र चुनें")}</option>
          {students.map((s) => <option key={s.id} value={s.id}>{s.full_name} ({s.admission_no})</option>)}
        </select>
        <select value={certType} onChange={(e) => setCertType(e.target.value)} className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm">
          <option value="bonafide">{t("Bonafide", "बोनाफाइड")}</option>
          <option value="study">{t("Study", "अध्ययन")}</option>
          <option value="character">{t("Character", "चरित्र")}</option>
          <option value="transfer">{t("Transfer (TC)", "स्थानांतरण (TC)")}</option>
          <option value="participation">{t("Participation", "सहभागिता")}</option>
        </select>
        <input required value={purpose} onChange={(e) => setPurpose(e.target.value)} aria-label={t("Purpose", "उद्देश्य")} className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" />
        <button type="submit" className="min-h-[44px] rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Draft request", "अनुरोध बनाएँ")}</button>
      </form>

      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
        <h2 className="text-base font-bold text-[#183451]">{t("Pending requests", "लंबित अनुरोध")}</h2>
        {requests.length === 0 ? <p className="text-sm text-slate-500">{t("No certificate requests yet.", "कोई अनुरोध नहीं।")}</p> : requests.map((rq) => (
          <div key={rq.id} className="border-t border-slate-100 pt-2 flex flex-wrap justify-between items-center gap-2 text-sm">
            <span><strong>{rq.student_name}</strong> · {rq.certificate_type} · {rq.purpose} ({rq.status})</span>
            {["requested", "under_review"].includes(rq.status) && (
              <button type="button" onClick={() => void post({ action: "approve_and_issue", requestId: rq.id }, t("Certificate issued with PDF.", "PDF सहित प्रमाणपत्र जारी।"))} className="min-h-[38px] px-4 rounded-lg bg-emerald-700 text-white text-xs font-bold">
                {t("Approve & issue PDF", "स्वीकृत व जारी करें")}
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-[#183451]">
            <tr>
              <th className="px-4 py-3">{t("Serial", "क्रमांक")}</th>
              <th className="px-4 py-3">{t("Student", "छात्र")}</th>
              <th className="px-4 py-3">{t("Type", "प्रकार")}</th>
              <th className="px-4 py-3">{t("PDF", "PDF")}</th>
              <th className="px-4 py-3">{t("Status / actions", "स्थिति / कार्य")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {issued.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">{t("No certificates issued yet.", "कोई प्रमाणपत्र जारी नहीं।")}</td></tr>
            ) : issued.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 font-mono text-xs font-bold">{c.serial_no}</td>
                <td className="px-4 py-3">{c.student_name}</td>
                <td className="px-4 py-3 capitalize">{c.certificate_type}</td>
                <td className="px-4 py-3">
                  {c.pdf_status === "ready" ? (
                    <a href={`/api/v1/staff/certificates/${encodeURIComponent(c.id)}/pdf`} target="_blank" rel="noopener noreferrer" className="text-xs font-bold underline text-[#183451]">
                      {c.revoked_at ? t("Open original (REVOKED)", "मूल खोलें (रद्द)") : t("Open A4 PDF", "PDF खोलें")}
                    </a>
                  ) : (
                    <div className="space-y-1.5">
                      <span className="block text-xs font-semibold text-red-700">{t("Certificate issued. PDF preparation failed", "प्रमाणपत्र जारी। PDF तैयार नहीं हुआ")} {c.pdf_error ? `(${c.pdf_error})` : ""}</span>
                      <div className="flex flex-wrap gap-1.5 items-center">
                        <input
                          value={retryCode[c.id] || ""}
                          onChange={(e) => setRetryCode((p) => ({ ...p, [c.id]: e.target.value }))}
                          placeholder={t("Original 48-char code", "मूल 48-अक्षर कोड")}
                          className="min-h-[34px] w-44 rounded-lg border border-slate-300 px-2 font-mono text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => void post({ action: "retry_pdf", certificateId: c.id, verificationCode: retryCode[c.id] || "" }, t("Certificate PDF ready.", "प्रमाणपत्र PDF तैयार है।")).then((ok) => ok && setRetryCode((p) => ({ ...p, [c.id]: "" })))}
                          className="min-h-[34px] px-2.5 rounded-lg bg-amber-600 text-white text-xs font-bold"
                        >
                          {t("Retry PDF", "PDF पुनः बनाएँ")}
                        </button>
                      </div>
                    </div>
                  )}
                </td>
                <td className="px-4 py-3">
                  {c.revoked_at ? (
                    <span className="text-xs font-semibold text-red-700">{t(`Revoked: ${c.revoke_reason || ""}`, `रद्द: ${c.revoke_reason || ""}`)}</span>
                  ) : (
                    <div className="flex flex-wrap gap-2 items-center">
                      <input value={revokeReason[c.id] || ""} onChange={(e) => setRevokeReason((p) => ({ ...p, [c.id]: e.target.value }))} placeholder={t("Reason", "कारण")} className="min-h-[36px] rounded-lg border border-slate-300 px-2 text-xs" />
                      <button type="button" onClick={() => void post({ action: "revoke", certificateId: c.id, reason: revokeReason[c.id] || "Issued in error" }, t("Certificate revoked.", "प्रमाणपत्र रद्द।"))} className="min-h-[36px] px-2.5 rounded-lg border border-red-300 text-red-700 text-xs font-bold">{t("Revoke", "रद्द")}</button>
                      <button type="button" onClick={() => void post({ action: "reissue", certificateId: c.id, reason: revokeReason[c.id] || "Replacement issued" }, t("Replacement certificate issued.", "नया प्रतिस्थापन प्रमाणपत्र जारी।"))} className="min-h-[36px] px-2.5 rounded-lg bg-[#183451] text-white text-xs font-bold">{t("Reissue", "पुनः जारी")}</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DepartmentWorkspace>
  );
}
