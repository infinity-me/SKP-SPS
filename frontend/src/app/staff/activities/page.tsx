"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface Club { id: string; code: string; name: string; capacity: number }
interface Mem { id: string; club_name?: string; student_name?: string; status: string; publicity_consent: boolean; photo_consent_withdrawn_at: string | null }
interface EvRow { id: string; club_name?: string; title: string; event_date: string }
interface AlumniRow { id: string; full_name: string; graduation_year: number | null; status: string; consent_public_listing: boolean; possible_duplicate?: boolean }
interface StudentRef { id: string; full_name: string; admission_no: string }

export default function ActivitiesPage() {
  const { t } = useOfficeLocale();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [clubs, setClubs] = useState<Club[]>([]);
  const [memberships, setMemberships] = useState<Mem[]>([]);
  const [events, setEvents] = useState<EvRow[]>([]);
  const [alumni, setAlumni] = useState<AlumniRow[]>([]);
  const [students, setStudents] = useState<StudentRef[]>([]);

  const [clubName, setClubName] = useState("");
  const [clubCap, setClubCap] = useState("20");
  const [enClub, setEnClub] = useState("");
  const [enStu, setEnStu] = useState("");
  const [enPhoto, setEnPhoto] = useState(false);
  const [evClub, setEvClub] = useState("");
  const [evTitle, setEvTitle] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/activities", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Activities access denied.", "गतिविधि पहुँच अस्वीकृत।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setClubs(j.clubs ?? []);
      setMemberships(j.memberships ?? []);
      setEvents(j.events ?? []);
      setAlumni(j.alumni ?? []);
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
    const r = await fetch("/api/v1/staff/activities", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Action failed.", "कार्य विफल रहा।"));
      return false;
    }
    setSuccess(okMsg);
    await load();
    return true;
  }

  return (
    <DepartmentWorkspace
      titleEn="Clubs, Events & Alumni"
      titleHi="क्लब, कार्यक्रम और पूर्व छात्र"
      subtitleEn="Manage club capacity and waitlists, photo-consent withdrawals, events, and moderated alumni listings."
      subtitleHi="क्लब क्षमता व प्रतीक्षा सूची, फ़ोटो सहमति वापसी, कार्यक्रम और पूर्व छात्र समीक्षा।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_club", name: clubName, capacity: Number(clubCap) }, t("Club created.", "क्लब बनाया गया।")).then((ok) => ok && setClubName("")); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <h2 className="text-sm font-bold text-[#183451]">{t("Create club", "क्लब बनाएँ")}</h2>
          <input required value={clubName} onChange={(e) => setClubName(e.target.value)} placeholder={t("Club name", "क्लब नाम")} className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <input type="number" min={1} value={clubCap} onChange={(e) => setClubCap(e.target.value)} aria-label={t("Capacity", "क्षमता")} className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-xs font-bold">{t("Save club", "सहेजें")}</button>
        </form>

        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "enrol_club", clubId: enClub, studentId: enStu, participationConsent: true, publicityConsent: enPhoto }, t("Enrolment updated.", "नामांकन सहेजा गया।")); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <h2 className="text-sm font-bold text-[#183451]">{t("Enrol student", "छात्र जोड़ें")}</h2>
          <select required value={enClub} onChange={(e) => setEnClub(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
            <option value="">{t("Club", "क्लब")}</option>
            {clubs.map((c) => <option key={c.id} value={c.id}>{c.name} (cap {c.capacity})</option>)}
          </select>
          <select required value={enStu} onChange={(e) => setEnStu(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
            <option value="">{t("Student", "छात्र")}</option>
            {students.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
          </select>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={enPhoto} onChange={(e) => setEnPhoto(e.target.checked)} /> {t("Publicity / photo consent", "फ़ोटो सहमति")}</label>
          <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-bold">{t("Enrol", "जोड़ें")}</button>
        </form>

        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_event", clubId: evClub, title: evTitle }, t("Event added.", "कार्यक्रम जोड़ा गया।")).then((ok) => ok && setEvTitle("")); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <h2 className="text-sm font-bold text-[#183451]">{t("Plan event", "कार्यक्रम जोड़ें")}</h2>
          <select required value={evClub} onChange={(e) => setEvClub(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
            <option value="">{t("Club", "क्लब")}</option>
            {clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input required value={evTitle} onChange={(e) => setEvTitle(e.target.value)} placeholder={t("Event title", "शीर्षक")} className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-xs font-bold">{t("Create event", "बनाएँ")}</button>
        </form>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
        <h2 className="text-sm font-bold text-[#183451]">{t("Club memberships", "क्लब सदस्य")} ({memberships.length})</h2>
        {memberships.map((m) => (
          <div key={m.id} className="border-t border-slate-100 pt-2 flex flex-wrap justify-between items-center gap-2 text-sm">
            <span>{m.student_name} · {m.club_name} · {m.status} {m.publicity_consent ? "· Photo OK" : "· No photo"}</span>
            <div className="space-x-2">
              {m.status === "waitlisted" && <button type="button" onClick={() => void post({ action: "promote_waitlist", membershipId: m.id }, t("Promoted from waitlist.", "प्रतीक्षा सूची से सक्रिय किया गया।"))} className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold">{t("Promote", "आगे बढ़ाएँ")}</button>}
              {m.publicity_consent && <button type="button" onClick={() => void post({ action: "withdraw_photo_consent", membershipId: m.id }, t("Photo consent withdrawn.", "फ़ोटो सहमति वापस ली गई।"))} className="min-h-[36px] px-3 rounded-lg border border-amber-400 text-amber-900 text-xs font-bold">{t("Withdraw photo consent", "फ़ोटो सहमति हटाएँ")}</button>}
            </div>
          </div>
        ))}
      </div>

      {events.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 text-xs text-slate-700">
          <p className="font-bold text-[#183451] mb-1">{t("Planned events", "कार्यक्रम")}: {events.map((e) => `${e.title} (${e.event_date})`).join(" · ")}</p>
        </div>
      )}

      {alumni.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <h2 className="text-sm font-bold text-[#183451]">{t("Alumni review queue", "पूर्व छात्र समीक्षा")}</h2>
          {alumni.map((al) => (
            <div key={al.id} className="border-t border-slate-100 pt-2 flex flex-wrap justify-between items-center gap-2 text-sm">
              <span>{al.full_name} ({al.graduation_year || "—"}) · {al.status} {al.possible_duplicate && <strong className="text-amber-800">[Possible duplicate]</strong>}</span>
              <div className="space-x-2">
                <button type="button" onClick={() => void post({ action: "review_alumni", alumniId: al.id, status: "approved", consentPublicListing: false }, t("Approved (private only).", "स्वीकृत (निजी)।"))} className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold">{t("Approve private", "निजी स्वीकृत")}</button>
                <button type="button" onClick={() => void post({ action: "review_alumni", alumniId: al.id, status: "rejected", consentPublicListing: false }, t("Rejected.", "अस्वीकृत।"))} className="min-h-[36px] px-3 rounded-lg border border-red-300 text-red-700 text-xs font-bold">{t("Reject", "अस्वीकृत")}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </DepartmentWorkspace>
  );
}
