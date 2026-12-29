"use client";

import { useEffect, useState } from "react";
import { UserCheck, AlertCircle, CheckCircle2, FileText } from "lucide-react";

interface SelfSlip {
  id: string;
  gross_paise: number;
  deduction_total_paise: number;
  net_paise: number;
  payroll_runs?: { period_month: string; run_kind: string; revision_no: number; bank_settled: boolean } | Array<{ period_month: string; run_kind: string; revision_no: number; bank_settled: boolean }>;
}

export default function TeacherSelfPage() {
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [slips, setSlips] = useState<SelfSlip[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/v1/staff/payroll?scope=self", { credentials: "same-origin", cache: "no-store" });
        const j = (await r.json().catch(() => null)) as Record<string, any> | null;
        if (r.ok && j?.success) setSlips(j.slips ?? []);
      } catch {
        /* ignore if payroll inactive */
      }
    })();
  }, []);

  const submitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(""); setError("");
    const r = await fetch("/api/v1/academics/setup", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "request_teacher_leave", startsOn, endsOn, reason }),
    });
    const j = (await r.json().catch(() => null)) as { success?: boolean; message?: string } | null;
    if (!r.ok || !j?.success) { setError(j?.message || "Could not submit leave request."); return; }
    setMsg("Leave request sent to your coordinator for cover planning.");
    setReason("");
  };

  return (
    <div className="space-y-6 pb-12 max-w-xl">
      <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2"><UserCheck size={22} /> Availability, Leave &amp; Payslips</h1>
      {error && <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2"><AlertCircle size={18} />{error}</div>}
      {msg && <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex gap-2"><CheckCircle2 size={18} />{msg}</div>}

      <form onSubmit={submitLeave} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h2 className="font-bold text-[#183451]">Request Leave</h2>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-slate-600">From
            <input type="date" required className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
          </label>
          <label className="text-xs font-semibold text-slate-600">To
            <input type="date" required className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
          </label>
        </div>
        <textarea required className="w-full rounded-xl border border-slate-300 p-3 text-sm" rows={3} placeholder="Brief reason…" value={reason} onChange={(e) => setReason(e.target.value)} />
        <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold">Submit Leave Request</button>
      </form>

      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
        <h2 className="font-bold text-[#183451] flex items-center gap-2"><FileText size={18} /> My Released Payslips</h2>
        {slips.length === 0 ? (
          <p className="text-sm text-slate-600">No payslips have been released for your account yet.</p>
        ) : (
          <div className="divide-y divide-slate-200">
            {slips.map((s) => {
              const run = Array.isArray(s.payroll_runs) ? s.payroll_runs[0] : s.payroll_runs;
              return (
                <div key={s.id} className="py-2.5 flex justify-between text-sm">
                  <span className="font-semibold text-[#183451]">{run?.period_month || "—"} · {run?.run_kind || "regular"} #{run?.revision_no || 1}</span>
                  <span>₹{(s.net_paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })} ({run?.bank_settled ? "Settled" : "Not settled"})</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
