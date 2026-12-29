"use client";

import { useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface EmpRow { id: string; employee_no: string; full_name: string; designation: string; status: string }
interface LeaveRow { id: string; starts_on: string; ends_on: string; reason: string; status: string }

export default function HrPage() {
  const { t } = useOfficeLocale();
  const [enabled, setEnabled] = useState(true);
  const [employees, setEmployees] = useState<EmpRow[]>([]);
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [fullName, setFullName] = useState("");
  const [designation, setDesignation] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/hr", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("HR permission is required.", "मानव संसाधन अधिकार आवश्यक हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setEmployees(j.employees ?? []);
      setLeaves(j.leaveRequests ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function addEmployee(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");
    const r = await fetch("/api/v1/staff/hr", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_employee", fullName, designation }),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Could not add employee (MFA required).", "कर्मचारी जोड़ा नहीं जा सका।"));
      return;
    }
    setFullName("");
    setDesignation("");
    setSuccess(t("Employee record created.", "कर्मचारी रिकॉर्ड जोड़ा गया।"));
    await load();
  }

  async function decideLeave(leaveId: string, decision: "approved" | "rejected") {
    const r = await fetch("/api/v1/staff/hr", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "decide_leave", leaveId, decision }),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Could not update leave request.", "अवकाश निर्णय सहेजा नहीं जा सका।"));
      return;
    }
    setSuccess(t("Leave decision recorded.", "अवकाश निर्णय सहेजा गया।"));
    await load();
  }

  return (
    <DepartmentWorkspace
      titleEn="HR, Staffing, Attendance & Exit"
      titleHi="मानव संसाधन, स्टाफ़, उपस्थिति व निकास"
      subtitleEn="Employee master, leave decisions, cover reconciliation, and safe exit checklists."
      subtitleHi="कर्मचारी रिकॉर्ड, अवकाश निर्णय, विकल्प समन्वय व सुरक्षित निकास सूची।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form onSubmit={addEmployee} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-bold text-[#183451]">{t("Add employee record", "नया कर्मचारी जोड़ें")}</h2>
          <label className="block text-xs font-semibold text-slate-700">{t("Full name", "पूरा नाम")}
            <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
          </label>
          <label className="block text-xs font-semibold text-slate-700">{t("Designation", "पद")}
            <input required value={designation} onChange={(e) => setDesignation(e.target.value)} className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
          </label>
          <button type="submit" className="w-full min-h-[44px] rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Save employee", "कर्मचारी सहेजें")}</button>
        </form>

        <div className="lg:col-span-2 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <h2 className="text-base font-bold text-[#183451] mb-3">{t("Employee directory", "कर्मचारी सूची")} ({employees.length})</h2>
            {employees.length === 0 ? <p className="text-sm text-slate-600">{t("No employee records yet.", "अभी कोई कर्मचारी रिकॉर्ड नहीं है।")}</p> : (
              <div className="divide-y divide-slate-200">
                {employees.map((e) => (
                  <div key={e.id} className="py-2.5 flex justify-between gap-3">
                    <div><p className="text-sm font-bold text-[#183451]">{e.full_name}</p><p className="text-xs text-slate-600">{e.designation} · {e.employee_no}</p></div>
                    <span className="text-xs font-semibold text-slate-700">{e.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <h2 className="text-base font-bold text-[#183451] mb-3">{t("Pending & recent staff leave", "स्टाफ़ अवकाश अनुरोध")}</h2>
            {leaves.length === 0 ? <p className="text-sm text-slate-600">{t("No leave requests recorded.", "कोई अवकाश अनुरोध नहीं।")}</p> : (
              <div className="divide-y divide-slate-200">
                {leaves.map((lv) => (
                  <div key={lv.id} className="py-2.5 flex flex-wrap justify-between items-center gap-2">
                    <div><p className="text-sm font-semibold text-[#183451]">{lv.starts_on} → {lv.ends_on}</p><p className="text-xs text-slate-600">{lv.reason} · {lv.status}</p></div>
                    {lv.status === "pending" && (
                      <div className="flex gap-2">
                        <button type="button" onClick={() => void decideLeave(lv.id, "approved")} className="min-h-[44px] px-3 rounded-lg bg-[#183451] text-white text-xs font-bold">{t("Approve", "मंज़ूर")}</button>
                        <button type="button" onClick={() => void decideLeave(lv.id, "rejected")} className="min-h-[44px] px-3 rounded-lg border border-red-300 text-red-700 text-xs font-bold">{t("Reject", "अस्वीकार")}</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </DepartmentWorkspace>
  );
}
