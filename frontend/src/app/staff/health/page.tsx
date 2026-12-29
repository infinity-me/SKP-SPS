"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface Visit { id: string; student_name?: string; visit_date: string; complaint_category: string; clinical_note_private: string; family_summary_safe: string | null; family_summary_released: boolean }
interface Contact { id: string; student_name?: string; contact_name: string; relationship: string; phone_masked: string; action_instruction_safe: string | null }
interface StudentRef { id: string; full_name: string; admission_no: string }

export default function HealthPage() {
  const { t } = useOfficeLocale();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [visits, setVisits] = useState<Visit[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [students, setStudents] = useState<StudentRef[]>([]);

  const [vStu, setVStu] = useState("");
  const [vCat, setVCat] = useState("general");
  const [vNote, setVNote] = useState("");
  const [vPurpose, setVPurpose] = useState("Routine sick-bay visit");
  const [vFamSum, setVFamSum] = useState("");
  const [vRelease, setVRelease] = useState(false);

  const [cStu, setCStu] = useState("");
  const [cName, setCName] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cInstr, setCInstr] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/health", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Health notes are restricted exclusively to the assigned school nurse with MFA.", "स्वास्थ्य नोट्स केवल MFA-सत्यापित नर्स के लिए सीमित हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setVisits(j.visits ?? []);
      setContacts(j.contacts ?? []);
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
    const r = await fetch("/api/v1/staff/health", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Could not save health record.", "स्वास्थ्य रिकॉर्ड सहेजा नहीं जा सका।"));
      return false;
    }
    setSuccess(okMsg);
    await load();
    return true;
  }

  return (
    <DepartmentWorkspace
      titleEn="Health Desk (Nurse Only)"
      titleHi="स्वास्थ्य डेस्क (केवल नर्स)"
      subtitleEn="Administrators, principal, HR, teachers, and counsellors cannot read private clinical notes."
      subtitleHi="प्रशासक, प्रधानाचार्य, HR, शिक्षक और परामर्शदाता निजी स्वास्थ्य नोट्स नहीं पढ़ सकते।"
      departmentEnabled={enabled}
      restricted
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      {!error && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_visit", studentId: vStu, category: vCat, clinicalNote: vNote, purpose: vPurpose, familySummary: vFamSum || undefined, releaseSummaryToFamily: vRelease }, t("Health visit saved.", "स्वास्थ्य विज़िट दर्ज।")).then((ok) => { if (ok) { setVNote(""); setVFamSum(""); setVRelease(false); } }); }} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-[#183451]">{t("Record sick-bay visit", "विज़िट दर्ज करें")}</h2>
              <select required value={vStu} onChange={(e) => setVStu(e.target.value)} className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm">
                <option value="">{t("Choose student", "छात्र चुनें")}</option>
                {students.map((s) => <option key={s.id} value={s.id}>{s.full_name} ({s.admission_no})</option>)}
              </select>
              <input required value={vCat} onChange={(e) => setVCat(e.target.value)} placeholder={t("Category", "श्रेणी")} className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" />
              <textarea required value={vNote} onChange={(e) => setVNote(e.target.value)} placeholder={t("Private clinical note (never logged or shared)", "निजी क्लिनिकल नोट")} className="w-full rounded-xl border border-slate-300 p-3 text-sm" rows={3} />
              <input required value={vPurpose} onChange={(e) => setVPurpose(e.target.value)} placeholder={t("Access purpose (audit log)", "उद्देश्य")} className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" />
              <input value={vFamSum} onChange={(e) => setVFamSum(e.target.value)} placeholder={t("Optional safe summary for parents", "अभिभावकों हेतु सुरक्षित सारांश")} className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" />
              <label className="flex items-center gap-2 text-xs font-medium">
                <input type="checkbox" checked={vRelease} onChange={(e) => setVRelease(e.target.checked)} />
                {t("Release safe summary only to verified family", "केवल सुरक्षित सारांश परिवार को दिखाएँ")}
              </label>
              <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Save visit", "विज़िट सहेजें")}</button>
            </form>

            <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "save_emergency_contact", studentId: cStu, contactName: cName, phoneMasked: cPhone, actionInstructionSafe: cInstr || undefined }, t("Emergency contact saved.", "आपातकालीन संपर्क सहेजा गया।")).then((ok) => { if (ok) { setCName(""); setCPhone(""); setCInstr(""); } }); }} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-[#183451]">{t("Emergency contact card", "आपातकालीन संपर्क")}</h2>
              <select required value={cStu} onChange={(e) => setCStu(e.target.value)} className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm">
                <option value="">{t("Choose student", "छात्र चुनें")}</option>
                {students.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
              </select>
              <input required value={cName} onChange={(e) => setCName(e.target.value)} placeholder={t("Contact person", "संपर्क व्यक्ति")} className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" />
              <input required value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder={t("Masked phone (e.g. XXXXXX1234)", "मास्क किया फ़ोन")} className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" />
              <input value={cInstr} onChange={(e) => setCInstr(e.target.value)} placeholder={t("Safe emergency action instruction", "आपातकालीन निर्देश")} className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" />
              <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Save contact", "संपर्क सहेजें")}</button>
            </form>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
            <h2 className="text-base font-bold text-[#183451]">{t("Recorded visits", "दर्ज विज़िट")} ({visits.length})</h2>
            {visits.map((v) => (
              <div key={v.id} className="border-t border-slate-100 pt-2 text-sm space-y-1">
                <p className="font-semibold text-[#183451]">{v.visit_date} · {v.student_name} · {v.complaint_category}</p>
                <p className="text-slate-700">{v.clinical_note_private}</p>
                <p className="text-xs text-slate-500">{v.family_summary_released ? t(`Shared summary: ${v.family_summary_safe}`, `साझा सारांश: ${v.family_summary_safe}`) : t("Private (not shared with family)", "निजी (परिवार से साझा नहीं)")}</p>
              </div>
            ))}
          </div>
          {contacts.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 text-xs text-slate-700">
              <p className="font-bold text-[#183451] mb-1">{t("Emergency cards", "आपातकालीन कार्ड")}: {contacts.length}</p>
            </div>
          )}
        </div>
      )}
    </DepartmentWorkspace>
  );
}
