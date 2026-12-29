"use client";

import { useEffect, useState } from "react";
import { BookOpen, Bus, Award, Users, HeartPulse } from "lucide-react";

interface DeptPayload {
  enabledModules: {
    library?: boolean;
    transport?: boolean;
    transportLocation?: boolean;
    certificates?: boolean;
    activities?: boolean;
    healthSummaries?: boolean;
  };
  data: {
    libraryLoans: Array<{ id: string; due_on: string; status: string; library_copies?: { accession_no?: string; library_titles?: { title?: string } } }>;
    transport: Array<{ id: string; direction: string; transport_routes?: { name?: string }; transport_stops?: { name?: string; landmark?: string | null } }>;
    clubs: Array<{ id: string; status: string; clubs?: { name?: string } }>;
    certificates: Array<{ id: string; certificate_type: string; serial_no: string; issued_on: string; revoked_at: string | null }>;
    healthSummaries: Array<{ id: string; visit_date: string; family_summary_safe: string | null }>;
  } | null;
}

/**
 * Focused FamilyPortal extension rendering ONLY enabled department cards for the selected child.
 * Hostel and all disabled departments remain completely silent.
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
  const t = (en: string, hi: string) => (lang === "hi" ? hi : en);

  useEffect(() => {
    const ctrl = new AbortController();
    const qs = childId ? `?childId=${encodeURIComponent(childId)}` : "";
    setPayload(null);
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

  const em = payload?.enabledModules;
  const anyEnabled = Boolean(
    em && (em.library || em.transport || em.certificates || em.activities || em.healthSummaries)
  );
  if (!anyEnabled || !payload?.data) return null;

  const d = payload.data;
  return (
    <section className="space-y-3" aria-label={t("School services", "विद्यालय सेवाएँ")}>
      <h2 className="text-base font-bold text-[#183451]">{t("School Services", "विद्यालय सेवाएँ")}</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {em?.library && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1.5">
            <p className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5"><BookOpen size={14} /> {t("Library loans", "पुस्तकालय किताबें")}</p>
            {d.libraryLoans.length === 0 ? <p className="text-sm text-slate-600">{t("No active loans.", "कोई सक्रिय किताब नहीं।")}</p> : d.libraryLoans.map((l) => (
              <p key={l.id} className="text-sm text-[#183451]">{l.library_copies?.library_titles?.title || l.library_copies?.accession_no || "Book"} · {t("Due", "देय")} {l.due_on}</p>
            ))}
          </div>
        )}
        {em?.transport && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1.5">
            <p className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5"><Bus size={14} /> {t("Assigned transport", "निर्धारित परिवहन")}</p>
            {d.transport.length === 0 ? <p className="text-sm text-slate-600">{t("No transport stop assigned.", "कोई बस स्टॉप आवंटित नहीं।")}</p> : d.transport.map((tr) => (
              <p key={tr.id} className="text-sm text-[#183451]">{tr.transport_routes?.name || "Route"} · {tr.transport_stops?.name || "Stop"} ({tr.direction})</p>
            ))}
            {!em.transportLocation && <p className="text-xs text-slate-500">{t("Manual verification only (location tracking off).", "केवल मैनुअल सत्यापन (लोकेशन ट्रैकिंग बंद)।")}</p>}
          </div>
        )}
        {em?.certificates && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1.5">
            <p className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5"><Award size={14} /> {t("Certificates", "प्रमाणपत्र")}</p>
            {d.certificates.length === 0 ? <p className="text-sm text-slate-600">{t("No certificates issued yet.", "कोई प्रमाणपत्र जारी नहीं।")}</p> : d.certificates.map((c) => (
              <p key={c.id} className="text-sm text-[#183451]">{c.certificate_type} · {c.serial_no} {c.revoked_at ? `(${t("Revoked", "रद्द")})` : ""}</p>
            ))}
          </div>
        )}
        {em?.activities && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1.5">
            <p className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5"><Users size={14} /> {t("Clubs", "क्लब")}</p>
            {d.clubs.length === 0 ? <p className="text-sm text-slate-600">{t("No club memberships yet.", "कोई क्लब सदस्यता नहीं।")}</p> : d.clubs.map((cl) => (
              <p key={cl.id} className="text-sm text-[#183451]">{cl.clubs?.name || "Club"} · {cl.status}</p>
            ))}
          </div>
        )}
        {em?.healthSummaries && d.healthSummaries.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1.5">
            <p className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5"><HeartPulse size={14} /> {t("Shared health summaries", "साझा स्वास्थ्य सारांश")}</p>
            {d.healthSummaries.map((hs) => (
              <p key={hs.id} className="text-sm text-[#183451]">{hs.visit_date}: {hs.family_summary_safe}</p>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
