"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckSquare, AlertCircle, CheckCircle2 } from "lucide-react";

interface RosterItem {
  id: string;
  roll_no: number | null;
  students?: { full_name?: string; admission_no?: string };
}

interface AttEntry {
  id: string;
  enrolment_id: string;
  status: "present" | "absent" | "late" | "leave";
  reason?: string | null;
}

export default function TeacherAttendancePage() {
  const [sections, setSections] = useState<Array<{ sectionId: string; label: string }>>([]);
  const [sectionId, setSectionId] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [session, setSession] = useState<{ id: string; state: string; version: number } | null>(null);
  const [rosterRevision, setRosterRevision] = useState<string | null>(null);
  const [roster, setRoster] = useState<RosterItem[]>([]);
  const [draft, setDraft] = useState<Record<string, "present" | "absent" | "late" | "leave">>({});
  const [entries, setEntries] = useState<AttEntry[]>([]);
  const [corrections, setCorrections] = useState<Array<{ id: string; prior_status: string; new_status: string; reason: string; recorded_at: string }>>([]);
  const [summary, setSummary] = useState<{ ratePercent: number | null; numerator: number; denominator: number } | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (secId: string, dt: string) => {
    setError("");
    const url = secId ? `/api/v1/attendance/sessions?sectionId=${encodeURIComponent(secId)}&date=${dt}` : "/api/v1/attendance/sessions";
    const r = await fetch(url, { credentials: "same-origin", cache: "no-store" });
    const j = await r.json().catch(() => null) as any;
    if (!r.ok || !j?.success) {
      setError(j?.message || "Unable to load attendance register.");
      return;
    }
    setSections(j.sections ?? []);
    if (!secId && j.sections?.[0]?.sectionId) {
      setSectionId(j.sections[0].sectionId);
      return;
    }
    setSession(j.session ?? null);
    setRosterRevision(typeof j.rosterRevision === "string" ? j.rosterRevision : null);
    setRoster(j.roster ?? []);
    setEntries(j.entries ?? []);
    setCorrections(j.corrections ?? []);
    setSummary(j.summary ?? null);
    const map: Record<string, "present" | "absent" | "late" | "leave"> = {};
    for (const e of (j.entries ?? []) as AttEntry[]) map[e.enrolment_id] = e.status;
    setDraft(map);
  }, []);

  useEffect(() => {
    load(sectionId, date);
  }, [sectionId, date, load]);

  const openAndAct = async (mode: "draft" | "finalise") => {
    if (!sectionId) return;
    setBusy(true);
    setError("");
    setMsg("");
    try {
      let sess = session;
      let rev = rosterRevision;
      if (!sess || !rev) {
        const oR = await fetch("/api/v1/attendance/sessions", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "open_session", sectionId, sessionDate: date, attendanceMode: "daily" }),
        });
        const oJ = await oR.json().catch(() => null) as any;
        if (!oR.ok || !oJ?.session || !oJ?.rosterRevision) {
          setError(oJ?.message || "Could not open register.");
          return;
        }
        sess = oJ.session;
        rev = oJ.rosterRevision;
        setSession(sess);
        setRosterRevision(rev);
      }

      const payloadEntries = roster
        .filter((r) => draft[r.id])
        .map((r) => ({ enrolmentId: r.id, status: draft[r.id] }));

      if (mode === "finalise" && payloadEntries.length < roster.length) {
        setError("Mark every student (Present, Absent, Late, or Approved Leave) before finalising. Unmarked rows are never auto-marked absent.");
        return;
      }

      const opId = `web-${sectionId.slice(0, 8)}-${date}-${mode}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const r = await fetch("/api/v1/attendance/sessions", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "draft"
            ? { action: "save_draft", sessionId: sess!.id, expectedVersion: sess!.version, expectedRosterRevision: rev, operationId: opId, entries: payloadEntries }
            : { action: "finalise", sessionId: sess!.id, expectedVersion: sess!.version, expectedRosterRevision: rev, operationId: opId, entries: payloadEntries }
        ),
      });
      const j = await r.json().catch(() => null) as any;
      if (!r.ok || !j?.success) {
        setError(j?.message || "Could not save attendance.");
        return;
      }
      setMsg(mode === "draft" ? "Draft register saved." : "Register finalised. Single in-app absence notice queued for linked guardians.");
      await load(sectionId, date);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2"><CheckSquare size={22} /> Attendance Register</h1>
          <p className="text-sm text-slate-600 mt-1">Finalise only when every student is marked. Corrections after finalisation stay logged forever.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
            {sections.map((s) => <option key={s.sectionId} value={s.sectionId}>{s.label}</option>)}
          </select>
          <input type="date" className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>

      {error && <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2"><AlertCircle size={18} />{error}</div>}
      {msg && <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex gap-2"><CheckCircle2 size={18} />{msg}</div>}

      {session && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-sm flex flex-wrap justify-between gap-3">
          <span>Register Status: <strong className="uppercase">{session.state}</strong></span>
          <span>Attendance Rate: <strong>{summary?.ratePercent != null ? `${summary.ratePercent.toFixed(2)}% (${summary.numerator}/${summary.denominator})` : "Not finalised yet"}</strong></span>
        </div>
      )}

      {roster.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-600">
          {sections.length === 0 ? "No assigned sections available." : "No active students enrolled on this date."}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600">
              <tr><th className="p-3">Roll</th><th className="p-3">Student</th><th className="p-3">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {roster.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 font-semibold">{r.roll_no ?? "—"}</td>
                  <td className="p-3">
                    <div className="font-semibold text-[#183451]">{r.students?.full_name}</div>
                    <div className="text-xs text-slate-500 font-mono">{r.students?.admission_no}</div>
                  </td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1.5">
                      {(["present", "absent", "late", "leave"] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={session?.state === "finalised" || session?.state === "corrected"}
                          onClick={() => setDraft((prev) => ({ ...prev, [r.id]: st }))}
                          className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold border capitalize ${
                            draft[r.id] === st
                              ? st === "absent"
                                ? "bg-red-600 text-white border-red-600"
                                : st === "leave"
                                ? "bg-blue-600 text-white border-blue-600"
                                : st === "late"
                                ? "bg-amber-600 text-white border-amber-600"
                                : "bg-emerald-600 text-white border-emerald-600"
                              : "bg-white text-slate-700 border-slate-300"
                          }`}
                        >
                          {st === "leave" ? "Approved Leave" : st}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {(!session || session.state === "draft") && (
            <div className="p-4 border-t border-slate-100 flex flex-wrap gap-3 justify-end">
              <button disabled={busy} onClick={() => openAndAct("draft")} className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700">Save Draft</button>
              <button disabled={busy} onClick={() => openAndAct("finalise")} className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold">Finalise Register</button>
            </div>
          )}
        </div>
      )}

      {corrections.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
          <h2 className="font-bold text-[#183451] text-sm">Logged Corrections ({corrections.length})</h2>
          {corrections.map((c) => (
            <p key={c.id} className="text-xs text-slate-600">
              {c.recorded_at.slice(0, 16).replace("T", " ")} — {c.prior_status} → <strong>{c.new_status}</strong> ({c.reason})
            </p>
          ))}
        </section>
      )}
      {entries.length > 0 && session?.state !== "draft" && (
        <p className="text-xs text-slate-500">To change a finalised entry, contact your Academic Coordinator or Principal so the correction reason stays audited.</p>
      )}
    </div>
  );
}
