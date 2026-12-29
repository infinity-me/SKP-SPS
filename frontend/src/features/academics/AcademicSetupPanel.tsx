"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";

interface SetupState {
  academicYears: Array<{ id: string; code: string; is_active: boolean }>;
  terms: Array<{ id: string; academic_year_id: string; name: string; starts_on: string; ends_on: string }>;
  classes: Array<{ id: string; name: string; sections: Array<{ id: string; name: string }> }>;
  subjects: Array<{ id: string; code: string; name: string }>;
  policies: Array<{ id: string; kind: string; code: string; label: string; status: string; effective_from: string }>;
  rooms: Array<{ id: string; code: string; name: string; kind: string; capacity: number }>;
  periodSlots: Array<{ id: string; day_of_week: number; slot_order: number; label: string; kind: string; starts_at: string; ends_at: string }>;
  teachingAssignments: Array<{ id: string; section_id: string; subject_id: string; teacher_profile_id: string; valid_from: string; status: string }>;
  teachers: Array<{ profileId: string; displayName: string; role: string }>;
  teacherLeaves: Array<{ id: string; teacher_profile_id: string; starts_on: string; ends_on: string; reason: string; status: string }>;
}

const INPUT = "min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B40]";
const BTN = "min-h-[44px] rounded-xl bg-[#183451] text-white px-4 py-2 text-sm font-semibold hover:bg-[#10253A] disabled:opacity-60";

export default function AcademicSetupPanel() {
  const [data, setData] = useState<SetupState | null>(null);
  const [versions, setVersions] = useState<Array<{ id: string; version_no: number; label: string; status: string }>>([]);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const [term, setTerm] = useState({ academicYearId: "", name: "", startsOn: "", endsOn: "" });
  const [room, setRoom] = useState({ code: "", name: "", kind: "classroom", capacity: 40 });
  const [slot, setSlot] = useState({ academicYearId: "", dayOfWeek: 1, slotOrder: 1, label: "Period 1", kind: "period", startsAt: "08:00", endsAt: "08:45" });
  const [assign, setAssign] = useState({ academicYearId: "", sectionId: "", subjectId: "", teacherProfileId: "", validFrom: "2026-04-01" });
  const [ttLabel, setTtLabel] = useState("Main Term Timetable");

  const load = useCallback(async () => {
    setError("");
    const [sR, tR] = await Promise.all([
      fetch("/api/v1/academics/setup", { credentials: "same-origin", cache: "no-store" }),
      fetch("/api/v1/timetables", { credentials: "same-origin", cache: "no-store" }),
    ]);
    const s = await sR.json().catch(() => null) as any;
    const t = await tR.json().catch(() => null) as any;
    if (!sR.ok || !s?.success) {
      setError(s?.message || "Could not load academic setup.");
      return;
    }
    setData(s);
    setVersions(t?.versions ?? []);
    const ayId = s.academicYears?.[0]?.id || "";
    const firstSec = s.classes?.[0]?.sections?.[0]?.id || "";
    setTerm((p) => ({ ...p, academicYearId: p.academicYearId || ayId }));
    setSlot((p) => ({ ...p, academicYearId: p.academicYearId || ayId }));
    setAssign((p) => ({
      ...p,
      academicYearId: p.academicYearId || ayId,
      sectionId: p.sectionId || firstSec,
      subjectId: p.subjectId || s.subjects?.[0]?.id || "",
      teacherProfileId: p.teacherProfileId || s.teachers?.[0]?.profileId || "",
    }));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const postSetup = async (payload: Record<string, unknown>, successText: string) => {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const r = await fetch("/api/v1/academics/setup", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = await r.json().catch(() => null) as any;
      if (!r.ok || !j?.success) {
        setError(j?.message || "Action failed.");
        return;
      }
      setMsg(successText);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const postTimetable = async (payload: Record<string, unknown>, successText: string) => {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const r = await fetch("/api/v1/timetables", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = await r.json().catch(() => null) as any;
      if (!r.ok || !j?.success) {
        setError(j?.message || "Timetable update failed.");
        return;
      }
      setMsg(successText);
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <div className="p-4 text-sm text-slate-600">Loading school year setup…</div>;

  const allSections = data.classes.flatMap((c) => c.sections.map((s) => ({ id: s.id, label: `${c.name} - ${s.name}` })));

  return (
    <div className="space-y-6 mt-8 pt-6 border-t border-slate-200">
      <div>
        <h2 className="text-xl font-heading font-bold text-[#183451]">Set up school year</h2>
        <p className="text-sm text-slate-600 mt-1">
          Configure terms, classrooms, period slots, teacher assignments, and timetable drafts. Nothing publishes until approved.
        </p>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2 items-center">
          <AlertCircle size={16} /> {error}
        </div>
      )}
      {msg && (
        <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex gap-2 items-center">
          <CheckCircle2 size={16} /> {msg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
          <h3 className="font-bold text-[#183451]">1. Terms ({data.terms.length})</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select className={INPUT} value={term.academicYearId} onChange={(e) => setTerm({ ...term, academicYearId: e.target.value })}>
              {data.academicYears.map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
            </select>
            <input className={INPUT} placeholder="Term 1" value={term.name} onChange={(e) => setTerm({ ...term, name: e.target.value })} />
            <input type="date" className={INPUT} value={term.startsOn} onChange={(e) => setTerm({ ...term, startsOn: e.target.value })} />
            <input type="date" className={INPUT} value={term.endsOn} onChange={(e) => setTerm({ ...term, endsOn: e.target.value })} />
          </div>
          <button disabled={busy} className={BTN} onClick={() => postSetup({ action: "create_term", ...term }, "Term saved.")}>
            Add Term
          </button>
          <ul className="text-xs text-slate-600 space-y-1">
            {data.terms.map((t) => <li key={t.id}>{t.name}: {t.starts_on} → {t.ends_on}</li>)}
          </ul>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
          <h3 className="font-bold text-[#183451]">2. Rooms &amp; Labs ({data.rooms.length})</h3>
          <div className="grid grid-cols-2 gap-2">
            <input className={INPUT} placeholder="R-101" value={room.code} onChange={(e) => setRoom({ ...room, code: e.target.value })} />
            <input className={INPUT} placeholder="Room Name" value={room.name} onChange={(e) => setRoom({ ...room, name: e.target.value })} />
            <select className={INPUT} value={room.kind} onChange={(e) => setRoom({ ...room, kind: e.target.value })}>
              <option value="classroom">Classroom</option>
              <option value="lab">Lab</option>
              <option value="hall">Hall</option>
              <option value="ground">Ground</option>
            </select>
            <input type="number" className={INPUT} min={1} value={room.capacity} onChange={(e) => setRoom({ ...room, capacity: Number(e.target.value) })} />
          </div>
          <button disabled={busy} className={BTN} onClick={() => postSetup({ action: "create_room", ...room }, "Room added.")}>
            Add Room
          </button>
          <ul className="text-xs text-slate-600 space-y-1">
            {data.rooms.map((r) => <li key={r.id}>{r.code} — {r.name} ({r.kind}, cap {r.capacity})</li>)}
          </ul>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
          <h3 className="font-bold text-[#183451]">3. Period Grid ({data.periodSlots.length})</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <input type="number" min={1} max={7} className={INPUT} placeholder="Day 1-7" value={slot.dayOfWeek} onChange={(e) => setSlot({ ...slot, dayOfWeek: Number(e.target.value) })} />
            <input type="number" min={1} className={INPUT} placeholder="Order" value={slot.slotOrder} onChange={(e) => setSlot({ ...slot, slotOrder: Number(e.target.value) })} />
            <input className={INPUT} placeholder="Period 1" value={slot.label} onChange={(e) => setSlot({ ...slot, label: e.target.value })} />
            <input type="time" className={INPUT} value={slot.startsAt} onChange={(e) => setSlot({ ...slot, startsAt: e.target.value })} />
            <input type="time" className={INPUT} value={slot.endsAt} onChange={(e) => setSlot({ ...slot, endsAt: e.target.value })} />
            <select className={INPUT} value={slot.kind} onChange={(e) => setSlot({ ...slot, kind: e.target.value })}>
              <option value="period">Period</option>
              <option value="assembly">Assembly</option>
              <option value="break">Break</option>
              <option value="lunch">Lunch</option>
            </select>
          </div>
          <button disabled={busy} className={BTN} onClick={() => postSetup({ action: "create_period_slot", ...slot }, "Period slot saved.")}>
            Add Slot
          </button>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
          <h3 className="font-bold text-[#183451]">4. Teacher Assignments ({data.teachingAssignments.length})</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select className={INPUT} value={assign.sectionId} onChange={(e) => setAssign({ ...assign, sectionId: e.target.value })}>
              {allSections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            <select className={INPUT} value={assign.subjectId} onChange={(e) => setAssign({ ...assign, subjectId: e.target.value })}>
              {data.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <select className={INPUT} value={assign.teacherProfileId} onChange={(e) => setAssign({ ...assign, teacherProfileId: e.target.value })}>
              {data.teachers.map((t) => <option key={t.profileId} value={t.profileId}>{t.displayName} ({t.role})</option>)}
            </select>
            <input type="date" className={INPUT} value={assign.validFrom} onChange={(e) => setAssign({ ...assign, validFrom: e.target.value })} />
          </div>
          <button disabled={busy} className={BTN} onClick={() => postSetup({ action: "create_teaching_assignment", ...assign }, "Teacher assigned.")}>
            Assign Teacher
          </button>
        </div>
      </div>

      <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
        <h3 className="font-bold text-[#183451]">5. Timetable Versions ({versions.length})</h3>
        <div className="flex flex-wrap gap-2">
          <input className={`${INPUT} max-w-xs`} value={ttLabel} onChange={(e) => setTtLabel(e.target.value)} />
          <button
            disabled={busy || !term.academicYearId}
            className={BTN}
            onClick={() =>
              postTimetable(
                { action: "create_version", academicYearId: term.academicYearId, label: ttLabel, effectiveFrom: new Date().toISOString().slice(0, 10) },
                "Draft timetable created."
              )
            }
          >
            Create Draft Timetable
          </button>
        </div>
        <div className="space-y-2">
          {versions.map((v) => (
            <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 text-sm">
              <span><strong>v{v.version_no}</strong> {v.label} — <span className="uppercase text-xs font-bold text-slate-600">{v.status}</span></span>
              <div className="flex gap-2">
                {v.status === "draft" && (
                  <button
                    type="button"
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold"
                    onClick={() => postTimetable({ action: "generate_draft", versionId: v.id, sectionIds: allSections.map((s) => s.id) }, "Draft timetable auto-filled.")}
                  >
                    Auto-fill Draft
                  </button>
                )}
                {v.status !== "published" && (
                  <button
                    type="button"
                    className="px-3 py-1.5 rounded-lg bg-[#183451] text-white text-xs font-semibold"
                    onClick={() => postTimetable({ action: "set_status", versionId: v.id, status: "published" }, "Timetable published.")}
                  >
                    Publish
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
