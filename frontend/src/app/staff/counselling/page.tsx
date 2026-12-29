"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface CaseRow { id: string; case_ref: string; student_name?: string; intake_category: string; private_note: string; status: string; family_summary_safe: string | null; family_summary_released: boolean }
interface StudentRef { id: string; full_name: string; admission_no: string }

export default function CounsellingPage() {
  const { t } = useOfficeLocale();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [students, setStudents] = useState<StudentRef[]>([]);

  const [stuId, setStuId] = useState("");
  const [cat, setCat] = useState("guidance");
  const [note, setNote] = useState("");
  const [purpose, setPurpose] = useState("Student counselling session");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/counselling", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Counselling records are restricted strictly to the owning counsellor with MFA.", "परामर्श रिकॉर्ड केवल संबंधित परामर्शदाता (MFA) के लिए सीमित हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setCases(j.cases ?? []);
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
    const r = await fetch("/api/v1/staff/counselling", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Could not save counselling case.", "परामर्श रिकॉर्ड सहेजा नहीं जा सका।"));
      return false;
    }
    setSuccess(okMsg);
    await load();
    return true;
  }

  return (
    <DepartmentWorkspace
      titleEn="Counselling Desk (Owner Only)"
      titleHi="परामर्श डेस्क (केवल स्वामी)"
      subtitleEn="Zero override for admin, principal, HR, teachers, or nurse. Excluded from general analytics."
      subtitleHi="प्रशासक, प्रधानाचार्य, HR, शिक्षक या नर्स को कोई पहुँच नहीं। सामान्य रिपोर्ट से बाहर।"
      departmentEnabled={enabled}
      restricted
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      {!error && (
        <div className="space-y-5">
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_case", studentId: stuId, category: cat, privateNote: note, purpose }, t("Counselling note saved privately.", "परामर्श नोट निजी रूप से सहेजा गया।")).then((ok) => ok && setNote("")); }} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-base font-bold text-[#183451]">{t("Open counselling case", "नया परामर्श मामला")}</h2>
            <select required value={stuId} onChange={(e) => setStuId(e.target.value)} className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm">
              <option value="">{t("Choose student", "छात्र चुनें")}</option>
              {students.map((s) => <option key={s.id} value={s.id}>{s.full_name} ({s.admission_no})</option>)}
            </select>
            <input required value={cat} onChange={(e) => setCat(e.target.value)} placeholder={t("Category", "श्रेणी")} className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" />
            <textarea required value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("Private counselling note", "निजी परामर्श नोट")} rows={3} className="w-full rounded-xl border border-slate-300 p-3 text-sm" />
            <input required value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder={t("Purpose", "उद्देश्य")} className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" />
            <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Save case", "मामला सहेजें")}</button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
            <h2 className="text-base font-bold text-[#183451]">{t("My caseload", "मेरे मामले")} ({cases.length})</h2>
            {cases.map((c) => (
              <div key={c.id} className="border-t border-slate-100 pt-2 flex flex-wrap justify-between items-start gap-2 text-sm">
                <div>
                  <p className="font-semibold text-[#183451]">{c.case_ref} · {c.student_name} ({c.status})</p>
                  <p className="text-slate-700">{c.private_note}</p>
                </div>
                {c.status !== "closed" && (
                  <button type="button" onClick={() => void post({ action: "update_case", caseId: c.id, status: "closed" }, t("Case closed.", "मामला बंद किया गया।"))} className="min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs font-bold">{t("Close", "बंद करें")}</button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </DepartmentWorkspace>
  );
}
