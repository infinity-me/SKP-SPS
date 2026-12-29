"use client";

import { useState } from "react";
import { UserCheck, AlertCircle, CheckCircle2 } from "lucide-react";

export default function TeacherSelfPage() {
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const submitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(""); setError("");
    const r = await fetch("/api/v1/academics/setup", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "request_teacher_leave", startsOn, endsOn, reason }),
    });
    const j = await r.json().catch(() => null) as any;
    if (!r.ok || !j?.success) { setError(j?.message || "Could not submit leave request."); return; }
    setMsg("Leave request sent to your coordinator for cover planning.");
    setReason("");
  };

  return (
    <div className="space-y-6 pb-12 max-w-xl">
      <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2"><UserCheck size={22} /> Availability &amp; Leave Request</h1>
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
    </div>
  );
}
