"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface Emp { id: string; employee_no: string; full_name: string; designation: string; status: string; department_id: string | null; branch_id: string | null }
interface AppRef { id: string; reference_code: string; applicant_name: string; status: string }
interface DeptRef { id: string; code: string; name: string }
interface BranchRef { id: string; code: string; name: string }
interface LeaveReq { id: string; starts_on: string; ends_on: string; reason: string; status: string }
interface ExitPreview {
  employee: { id: string; full_name: string };
  memberships: {
    revoke: Array<{ id: string; role_name: string }>;
    preserve: Array<{ id: string; role_name: string; reason: string }>;
    ambiguous: Array<{ id: string; role_name: string }>;
  };
  obligations: { openLoans: number; openAssets: number; openCases: number; openApprovals: number; openClasses: number };
}

export default function HrPage() {
  const { t } = useOfficeLocale();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [departments, setDepartments] = useState<DeptRef[]>([]);
  const [branches, setBranches] = useState<BranchRef[]>([]);
  const [employees, setEmployees] = useState<Emp[]>([]);
  const [applications, setApplications] = useState<AppRef[]>([]);
  const [leaves, setLeaves] = useState<LeaveReq[]>([]);
  const [exitPreview, setExitPreview] = useState<ExitPreview | null>(null);
  const [selectedRevokeIds, setSelectedRevokeIds] = useState<string[]>([]);
  const [exitReason, setExitReason] = useState("Resignation");
  const [allowOpen, setAllowOpen] = useState(false);

  // Forms
  const [deptName, setDeptName] = useState("");
  const [shiftName, setShiftName] = useState("");
  const [empName, setEmpName] = useState("");
  const [empDesig, setEmpDesig] = useState("Teacher");
  const [empDept, setEmpDept] = useState("");
  const [empBranch, setEmpBranch] = useState("");
  const [attEmp, setAttEmp] = useState("");
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [attStatus, setAttStatus] = useState("present");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/hr", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("HR access requires permission and MFA.", "HR पहुँच के लिए अधिकार और MFA आवश्यक हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setDepartments(j.departments ?? []);
      setBranches(j.branches ?? []);
      setEmployees(j.employees ?? []);
      setApplications(j.applications ?? []);
      setLeaves(j.leaveRequests ?? []);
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
    const r = await fetch("/api/v1/staff/hr", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("HR action failed. Confirm MFA is verified.", "HR कार्य विफल रहा। MFA सत्यापित करें।"));
      return false;
    }
    setSuccess(okMsg);
    await load();
    return true;
  }

  async function previewExit(employeeId: string) {
    setError("");
    const r = await fetch(`/api/v1/staff/hr?previewExitEmployeeId=${encodeURIComponent(employeeId)}`, { credentials: "same-origin", cache: "no-store" });
    const j = (await r.json().catch(() => null)) as (ExitPreview & { success?: boolean; message?: string }) | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Could not preview exit.", "निकासी पूर्वावलोकन लोड नहीं हो सका।"));
      return;
    }
    setExitPreview(j);
    setSelectedRevokeIds(j.memberships.revoke.map((m) => m.id));
  }

  async function createEmp(e: FormEvent) {
    e.preventDefault();
    const ok = await post(
      { action: "create_employee", fullName: empName, designation: empDesig, departmentId: empDept || undefined, branchId: empBranch || undefined },
      t("Employee added.", "कर्मचारी जोड़ा गया।")
    );
    if (ok) setEmpName("");
  }

  return (
    <DepartmentWorkspace
      titleEn="HR & Staff Records"
      titleHi="मानव संसाधन और स्टाफ़ रिकॉर्ड"
      subtitleEn="Hire applicants without duplicates, track attendance and leave, and complete safe staff exits."
      subtitleHi="बिना दोहराव आवेदकों की नियुक्ति, उपस्थिति, अवकाश और सुरक्षित स्टाफ़ निकासी।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form onSubmit={(e) => { e.preventDefault(); void post({ action: "create_department", name: deptName }, t("Department added.", "विभाग जोड़ा गया।")).then((ok) => ok && setDeptName("")); }} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-bold text-[#183451]">{t("Departments & shifts", "विभाग और शिफ़्ट")}</h2>
          <div className="flex gap-2">
            <input required value={deptName} onChange={(e) => setDeptName(e.target.value)} placeholder={t("New department name", "नया विभाग नाम")} className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" />
            <button type="submit" className="min-h-[44px] px-4 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Add", "जोड़ें")}</button>
          </div>
          <div className="flex gap-2">
            <input value={shiftName} onChange={(e) => setShiftName(e.target.value)} placeholder={t("New shift name (e.g. Morning)", "नई शिफ़्ट नाम")} className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" />
            <button type="button" onClick={() => shiftName.trim() && void post({ action: "create_shift", name: shiftName }, t("Shift added.", "शिफ़्ट जोड़ी गई।")).then((ok) => ok && setShiftName(""))} className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-[#183451] text-sm font-bold">{t("Add shift", "शिफ़्ट जोड़ें")}</button>
          </div>
        </form>

        <form onSubmit={createEmp} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-bold text-[#183451]">{t("Add employee", "कर्मचारी जोड़ें")}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-sm font-medium">{t("Full name", "पूरा नाम")}
              <input required value={empName} onChange={(e) => setEmpName(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3" />
            </label>
            <label className="text-sm font-medium">{t("Designation", "पदनाम")}
              <input required value={empDesig} onChange={(e) => setEmpDesig(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3" />
            </label>
            <label className="text-sm font-medium">{t("Department", "विभाग")}
              <select value={empDept} onChange={(e) => setEmpDept(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3">
                <option value="">{t("None", "कोई नहीं")}</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium">{t("Branch", "शाखा")}
              <select value={empBranch} onChange={(e) => setEmpBranch(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3">
                <option value="">{t("School-wide", "सभी शाखाएँ")}</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
          </div>
          <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Save employee", "कर्मचारी सहेजें")}</button>
        </form>
      </div>

      {applications.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-bold text-[#183451]">{t("Job applicants", "नौकरी आवेदक")}</h2>
          <div className="divide-y divide-slate-100">
            {applications.map((a) => (
              <div key={a.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span><strong>{a.applicant_name}</strong> · {a.reference_code} · <span className="capitalize">{a.status.replace(/_/g, " ")}</span></span>
                {a.status !== "hired" && (
                  <button type="button" onClick={() => void post({ action: "convert_application", applicationId: a.id, designation: "Teacher" }, t("Applicant converted to employee.", "आवेदक को कर्मचारी बनाया गया।"))} className="min-h-[40px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold">
                    {t("Hire employee", "नियुक्त करें")}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h2 className="text-base font-bold text-[#183451]">{t("Staff directory & exit preview", "स्टाफ़ सूची व निकासी पूर्वावलोकन")}</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-[#183451]">
              <tr>
                <th className="px-4 py-3">{t("Code", "कोड")}</th>
                <th className="px-4 py-3">{t("Name", "नाम")}</th>
                <th className="px-4 py-3">{t("Designation", "पद")}</th>
                <th className="px-4 py-3">{t("Status", "स्थिति")}</th>
                <th className="px-4 py-3 text-right">{t("Actions", "कार्य")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">{t("No employees recorded yet.", "अभी कोई कर्मचारी दर्ज नहीं।")}</td></tr>
              ) : employees.map((emp) => (
                <tr key={emp.id}>
                  <td className="px-4 py-3 font-mono text-xs">{emp.employee_no}</td>
                  <td className="px-4 py-3 font-medium">{emp.full_name}</td>
                  <td className="px-4 py-3">{emp.designation}</td>
                  <td className="px-4 py-3 capitalize">{emp.status.replace(/_/g, " ")}</td>
                  <td className="px-4 py-3 text-right">
                    {emp.status !== "exited" && (
                      <button type="button" onClick={() => void previewExit(emp.id)} className="min-h-[38px] px-3 rounded-lg border border-amber-400 text-amber-900 text-xs font-bold">
                        {t("Review exit", "निकासी समीक्षा")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {exitPreview && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3 text-sm">
            <h3 className="font-bold text-amber-950">{t(`Exit preview: ${exitPreview.employee.full_name}`, `निकासी पूर्वावलोकन: ${exitPreview.employee.full_name}`)}</h3>
            <p className="text-xs text-amber-900">
              {t(
                `Open obligations — Classes: ${exitPreview.obligations.openClasses}, Loans: ${exitPreview.obligations.openLoans}, Assets: ${exitPreview.obligations.openAssets}, Cases: ${exitPreview.obligations.openCases}, Approvals: ${exitPreview.obligations.openApprovals}`,
                `लंबित दायित्व — कक्षाएँ: ${exitPreview.obligations.openClasses}, किताबें: ${exitPreview.obligations.openLoans}, संपत्ति: ${exitPreview.obligations.openAssets}, मामले: ${exitPreview.obligations.openCases}, स्वीकृतियाँ: ${exitPreview.obligations.openApprovals}`
              )}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-lg bg-white p-3 border border-red-200">
                <p className="text-xs font-bold text-red-800">{t("Staff roles to end", "समाप्त होने वाले स्टाफ़ अधिकार")}</p>
                {[...exitPreview.memberships.revoke, ...exitPreview.memberships.ambiguous].map((m) => (
                  <label key={m.id} className="flex items-center gap-2 mt-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={selectedRevokeIds.includes(m.id)}
                      onChange={(e) =>
                        setSelectedRevokeIds((prev) =>
                          e.target.checked ? [...prev, m.id] : prev.filter((id) => id !== m.id)
                        )
                      }
                    />
                    {m.role_name}
                  </label>
                ))}
              </div>
              <div className="rounded-lg bg-white p-3 border border-emerald-200">
                <p className="text-xs font-bold text-emerald-800">{t("Preserved roles (never removed)", "सुरक्षित भूमिकाएँ (कभी नहीं हटाई जातीं)")}</p>
                {exitPreview.memberships.preserve.length === 0 ? (
                  <p className="text-xs text-slate-500 mt-1">{t("None", "कोई नहीं")}</p>
                ) : exitPreview.memberships.preserve.map((m) => (
                  <p key={m.id} className="text-xs text-emerald-900 mt-1">{m.role_name}</p>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-3 items-center">
              <input value={exitReason} onChange={(e) => setExitReason(e.target.value)} placeholder={t("Exit reason", "कारण")} className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs" />
              <label className="flex items-center gap-1.5 text-xs font-medium">
                <input type="checkbox" checked={allowOpen} onChange={(e) => setAllowOpen(e.target.checked)} />
                {t("Complete despite open obligations", "लंबित कार्यों के बावजूद पूरा करें")}
              </label>
              <button
                type="button"
                onClick={() =>
                  void post(
                    { action: "complete_exit", employeeId: exitPreview.employee.id, staffMembershipIds: selectedRevokeIds, allowWithOpenObligations: allowOpen, exitReason },
                    t("Staff exit completed. Protected family roles preserved.", "स्टाफ़ निकासी पूर्ण। पारिवारिक भूमिकाएँ सुरक्षित रहीं।")
                  ).then((ok) => ok && setExitPreview(null))
                }
                className="min-h-[40px] px-4 rounded-lg bg-red-700 text-white text-xs font-bold"
              >
                {t("Complete exit", "निकासी पूर्ण करें")}
              </button>
              <button type="button" onClick={() => setExitPreview(null)} className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold">{t("Cancel", "रद्द करें")}</button>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form onSubmit={(e) => { e.preventDefault(); void post({ action: "mark_attendance", employeeId: attEmp, workDate: attDate, status: attStatus }, t("Attendance saved.", "उपस्थिति सहेजी गई।")); }} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-bold text-[#183451]">{t("Mark staff attendance", "स्टाफ़ उपस्थिति दर्ज करें")}</h2>
          <label className="block text-sm font-medium">{t("Employee", "कर्मचारी")}
            <select required value={attEmp} onChange={(e) => setAttEmp(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3">
              <option value="">{t("Choose employee", "कर्मचारी चुनें")}</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_no})</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <input type="date" value={attDate} onChange={(e) => setAttDate(e.target.value)} aria-label={t("Date", "दिनांक")} className="min-h-[44px] rounded-xl border border-slate-300 px-3" />
            <select value={attStatus} onChange={(e) => setAttStatus(e.target.value)} aria-label={t("Status", "स्थिति")} className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3">
              <option value="present">{t("Present", "उपस्थित")}</option>
              <option value="absent">{t("Absent", "अनुपस्थित")}</option>
              <option value="half_day">{t("Half day", "आधा दिन")}</option>
              <option value="leave">{t("Leave", "अवकाश")}</option>
            </select>
          </div>
          <button type="submit" className="min-h-[44px] px-4 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Save attendance", "उपस्थिति सहेजें")}</button>
        </form>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-bold text-[#183451]">{t("Leave requests", "अवकाश अनुरोध")}</h2>
          {leaves.length === 0 ? (
            <p className="text-sm text-slate-500">{t("No leave requests waiting.", "कोई अवकाश अनुरोध लंबित नहीं।")}</p>
          ) : leaves.map((lv) => (
            <div key={lv.id} className="border-t border-slate-100 pt-2.5 flex flex-wrap justify-between gap-2 text-sm">
              <span>{lv.starts_on} → {lv.ends_on} · {lv.reason} ({lv.status})</span>
              {lv.status === "pending" && (
                <div className="space-x-2">
                  <button type="button" onClick={() => void post({ action: "decide_leave", leaveId: lv.id, decision: "approved" }, t("Leave approved.", "अवकाश स्वीकृत।"))} className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold">{t("Approve", "स्वीकृत")}</button>
                  <button type="button" onClick={() => void post({ action: "decide_leave", leaveId: lv.id, decision: "rejected" }, t("Leave rejected.", "अवकाश अस्वीकृत।"))} className="min-h-[36px] px-3 rounded-lg border border-red-300 text-red-700 text-xs font-bold">{t("Reject", "अस्वीकृत")}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </DepartmentWorkspace>
  );
}
