"use client";

import { useCallback, useEffect, useState } from "react";
import { MessageSquare, AlertCircle, CheckCircle2 } from "lucide-react";

const INPUT = "min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm";

export default function TeacherNoticePage() {
  const [sections, setSections] = useState<Array<{ sectionId: string; label: string }>>([]);
  const [leaves, setLeaves] = useState<Array<{ id: string; starts_on: string; ends_on: string; reason: string; status: string; students?: { full_name?: string } }>>([]);
  const [ptmSlots, setPtmSlots] = useState<Array<{ id: string; slot_date: string; starts_at: string; ends_at: string; status: string }>>([]);
  const [notice, setNotice] = useState({ sectionId: "", title: "", body: "", replyHours: "Mon-Sat, 9 AM - 3 PM" });
  const [ptm, setPtm] = useState({ slotDate: "", startsAt: "10:00", endsAt: "10:15", roomLabel: "" });
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [aR, fR] = await Promise.all([
      fetch("/api/v1/attendance/sessions", { credentials: "same-origin", cache: "no-store" }),
      fetch("/api/v1/family?scope=staff", { credentials: "same-origin", cache: "no-store" }),
    ]);
    const a = await aR.json().catch(() => null) as any;
    const f = await fR.json().catch(() => null) as any;
    setSections(a?.sections ?? []);
    setLeaves(f?.leaves ?? []);
    setPtmSlots(f?.ptmSlots ?? []);
    setNotice((p) => ({ ...p, sectionId: p.sectionId || a?.sections?.[0]?.sectionId || "" }));
  }, []);

  useEffect(() => { load(); }, [load]);

  const send = async (payload: Record<string, unknown>, okText: string) => {
    setError(""); setMsg("");
    const r = await fetch("/api/v1/family", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const j = await r.json().catch(() => null) as any;
    if (!r.ok || !j?.success) { setError(j?.message || "Action failed."); return; }
    setMsg(okText);
    load();
  };

  return (
    <div className="space-y-6 pb-12">
      <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2"><MessageSquare size={22} /> Class Notices, Student Leave &amp; PTM</h1>
      {error && <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2"><AlertCircle size={18} />{error}</div>}
      {msg && <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex gap-2"><CheckCircle2 size={18} />{msg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-[#183451]">Publish Class Notice</h2>
          <select className={INPUT} value={notice.sectionId} onChange={(e) => setNotice({ ...notice, sectionId: e.target.value })}>
            {sections.map((s) => <option key={s.sectionId} value={s.sectionId}>{s.label}</option>)}
          </select>
          <input className={INPUT} placeholder="Notice title" value={notice.title} onChange={(e) => setNotice({ ...notice, title: e.target.value })} />
          <textarea className="w-full rounded-xl border border-slate-300 p-3 text-sm" rows={3} placeholder="Message for students and linked parents…" value={notice.body} onChange={(e) => setNotice({ ...notice, body: e.target.value })} />
          <button type="button" onClick={() => send({ action: "publish_class_notice", ...notice }, "Class notice published.")} className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold">Publish Notice</button>
        </section>

        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-[#183451]">Open PTM Slot ({ptmSlots.length})</h2>
          <div className="grid grid-cols-2 gap-2">
            <input type="date" className={INPUT} value={ptm.slotDate} onChange={(e) => setPtm({ ...ptm, slotDate: e.target.value })} />
            <input className={INPUT} placeholder="Room / Hall" value={ptm.roomLabel} onChange={(e) => setPtm({ ...ptm, roomLabel: e.target.value })} />
            <input type="time" className={INPUT} value={ptm.startsAt} onChange={(e) => setPtm({ ...ptm, startsAt: e.target.value })} />
            <input type="time" className={INPUT} value={ptm.endsAt} onChange={(e) => setPtm({ ...ptm, endsAt: e.target.value })} />
          </div>
          <button type="button" onClick={() => send({ action: "create_ptm_slot", ...ptm }, "PTM slot opened.")} className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold">Add PTM Slot</button>
        </section>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h2 className="font-bold text-[#183451]">Pending Student Leave Requests ({leaves.length})</h2>
        {leaves.length === 0 ? <p className="text-sm text-slate-500">No student leave requests.</p> : leaves.map((l) => (
          <div key={l.id} className="p-3 rounded-xl border border-slate-100 text-sm flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>{l.students?.full_name || "Student"}</strong> · {l.starts_on} → {l.ends_on} · {l.reason}
              <span className="ml-2 text-xs uppercase font-bold text-slate-500">[{l.status}]</span>
            </div>
            {l.status === "pending" && (
              <div className="flex gap-2">
                <button type="button" onClick={() => send({ action: "decide_leave", leaveId: l.id, decision: "approved" }, "Leave approved.")} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold">Approve</button>
                <button type="button" onClick={() => send({ action: "decide_leave", leaveId: l.id, decision: "rejected" }, "Leave declined.")} className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 text-xs font-semibold">Decline</button>
              </div>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
