"use client";

import { useEffect, useState } from "react";
import { BookOpen, Bus, Award, Users, HeartPulse } from "lucide-react";

interface DeptPayload {
  requiresChildSelection?: boolean;
  studentId?: string;
  children?: Array<{ studentId: string; fullName: string; admissionNo: string }>;
  enabledModules: {
    library?: boolean;
    transport?: boolean;
    transportLocation?: boolean;
    certificates?: boolean;
    activities?: boolean;
    healthSummaries?: boolean;
  };
  moduleErrors?: Record<string, string>;
  data: {
    libraryLoans: Array<{ id: string; due_on: string; status: string; library_copies?: { accession_no?: string; library_titles?: { title?: string } } }> | null;
    transport: Array<{ id: string; direction: string; transport_routes?: { name?: string }; transport_stops?: { name?: string; landmark?: string | null } }> | null;
    clubs: Array<{ id: string; status: string; clubs?: { name?: string } }> | null;
    certificates: Array<{ id: string; certificate_type: string; serial_no: string; issued_on: string; pdf_status?: string; revoked_at: string | null }> | null;
    healthSummaries: Array<{ id: string; visit_date: string; family_summary_safe: string | null }> | null;
  } | null;
}

/**
 * Focused FamilyPortal extension rendering ONLY enabled department cards for the selected child.
 * Hostel and all disabled departments remain completely silent.
 * Prompts explicitly if >1 sibling exists and no child is chosen (zero silent sibling[0] fallback).
 * Distinguishes `unavailable` errors from genuinely empty records.
 * Aborts stale requests when switching siblings so wrong-child data never appears!
 */
export default function FamilyDepartmentsCard({
  childId,
  lang,
}: {
  childId?: string | null;
  lang: "en" | "hi";
}) {
  const [payload, setPayload] = useState<DeptPayload | null>(null);
  const [reqType, setReqType] = useState("bonafide");
  const [reqPurpose, setReqPurpose] = useState("");
  const [reqMsg, setReqMsg] = useState("");
  const [reqBusy, setReqBusy] = useState(false);
  const t = (en: string, hi: string) => (lang === "hi" ? hi : en);

  useEffect(() => {
    const ctrl = new AbortController();
    const qs = childId ? `?studentId=${encodeURIComponent(childId)}` : "";
    setPayload(null);
    setReqMsg("");
    (async () => {
      try {
        const r = await fetch(`/api/v1/me/departments${qs}`, {
          credentials: "same-origin",
          cache: "no-store",
          signal: ctrl.signal,
        });
        if (!r.ok) return;
        const j = (await r.json().catch(() => null)) as (DeptPayload & { success?: boolean }) | null;
        if (j?.success && !ctrl.signal.aborted) setPayload(j);
      } catch {
        /* aborted or unavailable */
      }
    })();
    return () => ctrl.abort();
  }, [childId]);

  async function requestCert() {
    setReqBusy(true);
    setReqMsg("");
    try {
      const r = await fetch("/api/v1/me/departments", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request_certificate",
          studentId: childId || payload?.studentId || undefined,
          certificateType: reqType,
          purpose: reqPurpose.trim() || "Official verification",
        }),
      });
      const j = (await r.json().catch(() => null)) as { success?: boolean; message?: string } | null;
      if (!r.ok || !j?.success) {
        setReqMsg(j?.message || t("Could not submit certificate request.", "प्रमाणपत्र अनुरोध भेजा नहीं जा सका।"));
      } else {
        setReqPurpose("");
        setReqMsg(t("Certificate request sent to school office for review.", "प्रमाणपत्र अनुरोध कार्यालय को समीक्षा हेतु भेजा गया।"));
      }
    } finally {
      setReqBusy(false);
    }
  }

  if (payload?.requiresChildSelection) {
    return (
      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        {t("Choose a child above to view library, transport, clubs, certificates, or health summaries.", "पुस्तकालय, परिवहन, क्लब, प्रमाणपत्र या स्वास्थ्य सारांश देखने के लिए ऊपर से एक बच्चा चुनें।")}
      </section>
    );
  }

  const em = payload?.enabledModules;
  const anyEnabled = Boolean(
    em && (em.library || em.transport || em.certificates || em.activities || em.healthSummaries)
  );
  if (!anyEnabled || !payload?.data) return null;

  const d = payload.data;
  const errs = payload.moduleErrors ?? {};
  return (
    <section className="space-y-3" aria-label={t("School services", "विद्यालय सेवाएँ")}>
      <h2 className="text-base font-bold text-[#183451]">{t("School Services", "विद्यालय सेवाएँ")}</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {em?.library && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1.5">
            <p className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5"><BookOpen size={14} /> {t("Library loans", "पुस्तकालय किताबें")}</p>
            {errs.library ? <p className="text-sm text-red-700">{t("Temporarily unavailable. Please retry.", "अस्थायी रूप से अनुपलब्ध। कृपया पुनः प्रयास करें।")}</p>
              : !d.libraryLoans || d.libraryLoans.length === 0 ? <p className="text-sm text-slate-600">{t("No active loans.", "कोई सक्रिय किताब नहीं।")}</p>
              : d.libraryLoans.map((l) => (
              <p key={l.id} className="text-sm text-[#183451]">{l.library_copies?.library_titles?.title || l.library_copies?.accession_no || "Book"} · {t("Due", "देय")} {l.due_on}</p>
            ))}
          </div>
        )}
        {em?.transport && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1.5">
            <p className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5"><Bus size={14} /> {t("Assigned transport", "निर्धारित परिवहन")}</p>
            {errs.transport ? <p className="text-sm text-red-700">{t("Temporarily unavailable. Please retry.", "अस्थायी रूप से अनुपलब्ध। कृपया पुनः प्रयास करें।")}</p>
              : !d.transport || d.transport.length === 0 ? <p className="text-sm text-slate-600">{t("No transport stop assigned.", "कोई बस स्टॉप आवंटित नहीं।")}</p>
              : d.transport.map((tr) => (
              <p key={tr.id} className="text-sm text-[#183451]">{tr.transport_routes?.name || "Route"} · {tr.transport_stops?.name || "Stop"} ({tr.direction})</p>
            ))}
            {!em.transportLocation && <p className="text-xs text-slate-500">{t("Manual verification only (location tracking off).", "केवल मैनुअल सत्यापन (लोकेशन ट्रैकिंग बंद)।")}</p>}
          </div>
        )}
        {em?.certificates && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <p className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5"><Award size={14} /> {t("Certificates", "प्रमाणपत्र")}</p>
            {errs.certificates ? <p className="text-sm text-red-700">{t("Temporarily unavailable. Please retry.", "अस्थायी रूप से अनुपलब्ध। कृपया पुनः प्रयास करें।")}</p>
              : !d.certificates || d.certificates.length === 0 ? <p className="text-sm text-slate-600">{t("No certificates issued yet.", "कोई प्रमाणपत्र जारी नहीं।")}</p>
              : d.certificates.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-sm text-[#183451]">
                <span>{c.certificate_type} · {c.serial_no} {c.revoked_at ? `(${t("Revoked", "रद्द")})` : ""}</span>
                {c.pdf_status === "ready" && (
                  <a href={`/api/v1/staff/certificates/${encodeURIComponent(c.id)}/pdf`} target="_blank" rel="noopener noreferrer" className="text-xs font-bold underline text-[#183451]">
                    {t("Download PDF", "PDF डाउनलोड")}
                  </a>
                )}
              </div>
            ))}
            <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-2">
              <select value={reqType} onChange={(e) => setReqType(e.target.value)} aria-label={t("Certificate type", "प्रमाणपत्र प्रकार")} className="min-h-[40px] rounded-lg border border-slate-300 px-2 text-xs">
                <option value="bonafide">{t("Bonafide", "बोनाफाइड")}</option>
                <option value="study">{t("Study certificate", "अध्ययन प्रमाणपत्र")}</option>
                <option value="character">{t("Character", "चरित्र")}</option>
                <option value="transfer">{t("Transfer (TC)", "स्थानांतरण (TC)")}</option>
              </select>
              <input value={reqPurpose} onChange={(e) => setReqPurpose(e.target.value)} placeholder={t("Purpose (e.g. bank)", "उद्देश्य")} className="flex-1 min-w-[120px] min-h-[40px] rounded-lg border border-slate-300 px-2 text-xs" />
              <button type="button" disabled={reqBusy} onClick={() => void requestCert()} className="min-h-[40px] px-3 rounded-lg bg-[#183451] text-white text-xs font-semibold">
                {t("Request", "अनुरोध करें")}
              </button>
            </div>
            {reqMsg && <p className="text-xs font-medium text-[#183451]">{reqMsg}</p>}
          </div>
        )}
        {em?.activities && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1.5">
            <p className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5"><Users size={14} /> {t("Clubs", "क्लब")}</p>
            {errs.activities ? <p className="text-sm text-red-700">{t("Temporarily unavailable. Please retry.", "अस्थायी रूप से अनुपलब्ध। कृपया पुनः प्रयास करें।")}</p>
              : !d.clubs || d.clubs.length === 0 ? <p className="text-sm text-slate-600">{t("No club memberships yet.", "कोई क्लब सदस्यता नहीं।")}</p>
              : d.clubs.map((cl) => (
              <p key={cl.id} className="text-sm text-[#183451]">{cl.clubs?.name || "Club"} · {cl.status}</p>
            ))}
          </div>
        )}
        {em?.healthSummaries && (errs.healthSummaries || (d.healthSummaries && d.healthSummaries.length > 0)) && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1.5">
            <p className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5"><HeartPulse size={14} /> {t("Shared health summaries", "साझा स्वास्थ्य सारांश")}</p>
            {errs.healthSummaries ? <p className="text-sm text-red-700">{t("Temporarily unavailable. Please retry.", "अस्थायी रूप से अनुपलब्ध। कृपया पुनः प्रयास करें।")}</p>
              : (d.healthSummaries ?? []).map((hs) => (
              <p key={hs.id} className="text-sm text-[#183451]">{hs.visit_date}: {hs.family_summary_safe}</p>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
