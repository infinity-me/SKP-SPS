"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface Policy { id: string; version_code: string; attendance_cutoff_day: number; rounding_unit_paise: number; status: string; approved_by_hr: string | null; approved_by_accounts: string | null }
interface Run { id: string; period_month: string; run_kind: string; revision_no: number; status: string; total_gross_paise: number; total_deductions_paise: number; total_net_paise: number; bank_settled: boolean }
interface Emp { id: string; employee_no: string; full_name: string; profile_id: string | null }

const inr = (p: number) => `₹${(Number(p || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;

export default function PayrollPage() {
  const { t } = useOfficeLocale();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [employees, setEmployees] = useState<Emp[]>([]);

  // Policy form
  const [polCode, setPolCode] = useState("POL-2026-V1");
  const [polCutoff, setPolCutoff] = useState(25);
  // Draft run form
  const [runPol, setRunPol] = useState("");
  const [runMonth, setRunMonth] = useState(new Date().toISOString().slice(0, 7));
  const [runEmp, setRunEmp] = useState("");
  const [baseInr, setBaseInr] = useState("15000");
  const [dedInr, setDedInr] = useState("500");
  // Supplementary form
  const [suppRunId, setSuppRunId] = useState("");
  const [suppEmpId, setSuppEmpId] = useState("");
  const [suppDeltaInr, setSuppDeltaInr] = useState("500");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/payroll", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Payroll requires segregated payroll permission and MFA.", "वेतन के लिए अलग अधिकार और MFA आवश्यक हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setPolicies(j.policies ?? []);
      setRuns(j.runs ?? []);
      setEmployees(j.employees ?? []);
      if (!runPol && j.policies?.[0]) setRunPol(j.policies[0].id);
    } finally {
      setLoading(false);
    }
  }, [runPol, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function post(payload: Record<string, unknown>, okMsg: string) {
    setError("");
    setSuccess("");
    const r = await fetch("/api/v1/staff/payroll", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Payroll action failed.", "वेतन कार्य विफल रहा।"));
      return false;
    }
    setSuccess(okMsg);
    await load();
    return true;
  }

  async function createDraft(e: FormEvent) {
    e.preventDefault();
    const emp = employees.find((x) => x.id === runEmp);
    await post(
      {
        action: "create_draft_run",
        policyId: runPol,
        periodMonth: runMonth,
        items: [
          {
            employeeId: runEmp,
            employeeProfileId: emp?.profile_id || undefined,
            basePayPaise: Math.round(Number(baseInr || 0) * 100),
            deductions: Number(dedInr || 0) > 0 ? [{ code: "PF", label: "Deduction", amountPaise: Math.round(Number(dedInr) * 100) }] : [],
          },
        ],
      },
      t("Draft payroll run created.", "ड्राफ़्ट वेतन रन बनाया गया।")
    );
  }

  return (
    <DepartmentWorkspace
      titleEn="Payroll & Payslips (Test Mode Only)"
      titleHi="वेतन और पेस्लिप (केवल परीक्षण मोड)"
      subtitleEn="No real bank payments are ever sent. Dual HR/Accounts policy approval and separate reviewer required."
      subtitleHi="कोई वास्तविक बैंक भुगतान नहीं भेजा जाता। HR/लेखा दोहरी नीति स्वीकृति और अलग समीक्षक अनिवार्य है।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-950">
        {t("TEST-ONLY: Bank export CSVs are strictly marked NOT SETTLED. No money leaves any account.", "केवल परीक्षण: बैंक CSV स्पष्ट रूप से 'भुगतान नहीं हुआ' चिह्नित होती हैं। कोई धन अंतरण नहीं होता।")}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-bold text-[#183451]">{t("Payroll policies (dual approval)", "वेतन नीतियाँ (दोहरी स्वीकृति)")}</h2>
          <div className="flex flex-wrap gap-2">
            <input value={polCode} onChange={(e) => setPolCode(e.target.value)} aria-label={t("Policy code", "नीति कोड")} className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" />
            <input type="number" min={1} max={31} value={polCutoff} onChange={(e) => setPolCutoff(Number(e.target.value))} aria-label={t("Cutoff day", "कटऑफ़ दिन")} className="w-20 min-h-[44px] rounded-xl border border-slate-300 px-2 text-sm" />
            <button type="button" onClick={() => void post({ action: "create_policy", versionCode: polCode, attendanceCutoffDay: polCutoff }, t("Draft policy saved.", "ड्राफ़्ट नीति सहेजी गई।"))} className="min-h-[44px] px-4 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Create", "बनाएँ")}</button>
          </div>
          {policies.map((p) => (
            <div key={p.id} className="border-t border-slate-100 pt-2.5 flex flex-wrap justify-between items-center gap-2 text-xs">
              <span><strong>{p.version_code}</strong> · {p.status} · HR: {p.approved_by_hr ? "✓" : "Pending"} · Accounts: {p.approved_by_accounts ? "✓" : "Pending"}</span>
              {p.status !== "approved" && (
                <div className="space-x-2">
                  {!p.approved_by_hr && <button type="button" onClick={() => void post({ action: "approve_policy", policyId: p.id, side: "hr" }, t("HR approval recorded.", "HR स्वीकृति दर्ज।"))} className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 font-bold">HR ✓</button>}
                  {!p.approved_by_accounts && <button type="button" onClick={() => void post({ action: "approve_policy", policyId: p.id, side: "accounts" }, t("Accounts approval recorded.", "लेखा स्वीकृति दर्ज।"))} className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 font-bold">Accounts ✓</button>}
                </div>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={createDraft} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-bold text-[#183451]">{t("Prepare draft run", "ड्राफ़्ट वेतन रन तैयार करें")}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-sm font-medium">{t("Approved policy", "स्वीकृत नीति")}
              <select required value={runPol} onChange={(e) => setRunPol(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3">
                <option value="">{t("Select policy", "नीति चुनें")}</option>
                {policies.map((p) => <option key={p.id} value={p.id}>{p.version_code} ({p.status})</option>)}
              </select>
            </label>
            <label className="text-sm font-medium">{t("Month", "माह")}
              <input required type="month" value={runMonth} onChange={(e) => setRunMonth(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3" />
            </label>
            <label className="text-sm font-medium sm:col-span-2">{t("Employee", "कर्मचारी")}
              <select required value={runEmp} onChange={(e) => setRunEmp(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3">
                <option value="">{t("Select employee", "कर्मचारी चुनें")}</option>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_no})</option>)}
              </select>
            </label>
            <label className="text-sm font-medium">{t("Base pay (INR)", "मूल वेतन (₹)")}
              <input type="number" min={0} value={baseInr} onChange={(e) => setBaseInr(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3" />
            </label>
            <label className="text-sm font-medium">{t("Deduction (INR)", "कटौती (₹)")}
              <input type="number" min={0} value={dedInr} onChange={(e) => setDedInr(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3" />
            </label>
          </div>
          <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Create draft run", "ड्राफ़्ट बनाएँ")}</button>
        </form>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-[#183451]">
            <tr>
              <th className="px-4 py-3">{t("Month", "माह")}</th>
              <th className="px-4 py-3">{t("Kind", "प्रकार")}</th>
              <th className="px-4 py-3">{t("Net total", "शुद्ध कुल")}</th>
              <th className="px-4 py-3">{t("Status", "स्थिति")}</th>
              <th className="px-4 py-3 text-right">{t("Actions", "कार्य")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {runs.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">{t("No payroll runs yet.", "अभी कोई वेतन रन नहीं।")}</td></tr>
            ) : runs.map((run) => (
              <tr key={run.id}>
                <td className="px-4 py-3 font-medium">{run.period_month} (v{run.revision_no})</td>
                <td className="px-4 py-3 capitalize">{run.run_kind}</td>
                <td className="px-4 py-3 font-semibold">{inr(run.total_net_paise)}</td>
                <td className="px-4 py-3 capitalize">{run.status}</td>
                <td className="px-4 py-3 text-right space-x-1.5">
                  {run.status === "draft" && <button type="button" onClick={() => void post({ action: "review", runId: run.id }, t("Run reviewed.", "रन समीक्षित।"))} className="min-h-[36px] px-3 rounded-lg bg-[#183451] text-white text-xs font-bold">{t("Review", "समीक्षा")}</button>}
                  {run.status === "reviewed" && <button type="button" onClick={() => void post({ action: "approve", runId: run.id }, t("Run approved.", "रन स्वीकृत।"))} className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold">{t("Approve", "स्वीकृत")}</button>}
                  {(run.status === "approved" || run.status === "locked") && <button type="button" onClick={() => void post({ action: "release", runId: run.id }, t("Payslips released (not bank settled).", "पेस्लिप जारी (बैंक भुगतान नहीं)।"))} className="min-h-[36px] px-3 rounded-lg bg-emerald-800 text-white text-xs font-bold">{t("Release slips", "स्लिप जारी")}</button>}
                  {["locked", "released"].includes(run.status) && <a href={`/api/v1/staff/payroll?format=test_bank_csv&runId=${encodeURIComponent(run.id)}`} className="inline-flex min-h-[36px] items-center px-3 rounded-lg border border-slate-300 text-xs font-bold">{t("Test CSV", "परीक्षण CSV")}</a>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {runs.some((r) => r.status === "released") && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-bold text-[#183451]">{t("Supplementary adjustment (keeps original unchanged)", "पूरक समायोजन (मूल रन अपरिवर्तित रहता है)")}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select value={suppRunId} onChange={(e) => setSuppRunId(e.target.value)} aria-label={t("Released run", "जारी रन")} className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm">
              <option value="">{t("Choose released run", "जारी रन चुनें")}</option>
              {runs.filter((r) => r.status === "released").map((r) => <option key={r.id} value={r.id}>{r.period_month} ({r.run_kind})</option>)}
            </select>
            <select value={suppEmpId} onChange={(e) => setSuppEmpId(e.target.value)} aria-label={t("Employee", "कर्मचारी")} className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm">
              <option value="">{t("Choose employee", "कर्मचारी चुनें")}</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
            </select>
            <input type="number" value={suppDeltaInr} onChange={(e) => setSuppDeltaInr(e.target.value)} aria-label={t("Adjustment INR", "राशि (₹)")} className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm" />
            <button type="button" onClick={() => void post({ action: "create_supplementary_run", sourceRunId: suppRunId, employeeId: suppEmpId, deltaPaise: Math.round(Number(suppDeltaInr || 0) * 100) }, t("Supplementary draft run created.", "पूरक ड्राफ़्ट रन बनाया गया।"))} className="min-h-[44px] rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Add adjustment", "समायोजन जोड़ें")}</button>
          </div>
        </div>
      )}
    </DepartmentWorkspace>
  );
}
