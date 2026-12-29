"use client";

import { useCallback, useEffect, useState } from "react";
import { BookOpen, AlertCircle, CheckCircle2 } from "lucide-react";

const INPUT = "min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm";

export default function TeacherLearningPage() {
  const [sections, setSections] = useState<Array<{ sectionId: string; label: string }>>([]);
  const [subjects, setSubjects] = useState<Array<{ id: string; name: string }>>([]);
  const [assignments, setAssignments] = useState<Array<{ id: string; title: string; state: string; due_at: string | null }>>([]);
  const [submissions, setSubmissions] = useState<Array<{ id: string; assignment_id: string; revision_no: number; status: string; file_name: string | null; text_body: string | null; students?: { full_name?: string } }>>([]);
  const [quizzes, setQuizzes] = useState<Array<{ id: string; title: string; status: string; attempt_limit: number }>>([]);
  const [form, setForm] = useState({ sectionId: "", subjectId: "", title: "", instructions: "", dueAt: "" });
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const [attR, sR, lR] = await Promise.all([
      fetch("/api/v1/attendance/sessions", { credentials: "same-origin", cache: "no-store" }),
      fetch("/api/v1/academics/setup", { credentials: "same-origin", cache: "no-store" }),
      fetch("/api/v1/learning?scope=teacher", { credentials: "same-origin", cache: "no-store" }),
    ]);
    const att = await attR.json().catch(() => null) as any;
    const s = await sR.json().catch(() => null) as any;
    const l = await lR.json().catch(() => null) as any;
    setSections(att?.sections ?? []);
    setSubjects(s?.subjects ?? []);
    setAssignments(l?.assignments ?? []);
    setSubmissions(l?.submissions ?? []);
    setQuizzes(l?.quizzes ?? []);
    setForm((p) => ({
      ...p,
      sectionId: p.sectionId || att?.sections?.[0]?.sectionId || "",
      subjectId: p.subjectId || s?.subjects?.[0]?.id || "",
    }));
  }, []);

  useEffect(() => { load(); }, [load]);

  const createHomework = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setMsg("");
    const r = await fetch("/api/v1/learning", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_assignment", ...form, dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null, state: "published" }),
    });
    const j = await r.json().catch(() => null) as any;
    if (!r.ok || !j?.success) { setError(j?.message || "Could not publish assignment."); return; }
    setMsg("Homework published.");
    setForm((p) => ({ ...p, title: "", instructions: "" }));
    load();
  };

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2"><BookOpen size={22} /> Lessons, Homework &amp; Practice Quizzes</h1>
        <p className="text-sm text-slate-600 mt-1">All homework attachments are stored privately and served only to authorised class staff and linked families.</p>
      </div>
      {error && <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2"><AlertCircle size={18} />{error}</div>}
      {msg && <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex gap-2"><CheckCircle2 size={18} />{msg}</div>}

      <form onSubmit={createHomework} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h2 className="font-bold text-[#183451]">Publish New Assignment</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select className={INPUT} value={form.sectionId} onChange={(e) => setForm({ ...form, sectionId: e.target.value })}>
            {sections.map((s) => <option key={s.sectionId} value={s.sectionId}>{s.label}</option>)}
          </select>
          <select className={INPUT} value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })}>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input type="datetime-local" className={INPUT} value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} />
        </div>
        <input className={INPUT} required placeholder="Homework title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <textarea className="w-full rounded-xl border border-slate-300 p-3 text-sm" rows={3} placeholder="Instructions for students…" value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
        <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold">Publish Assignment</button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-[#183451]">Published Assignments ({assignments.length})</h2>
          {assignments.length === 0 ? <p className="text-sm text-slate-500">No assignments yet.</p> : assignments.map((a) => (
            <div key={a.id} className="p-3 rounded-xl border border-slate-100 text-sm flex justify-between gap-2">
              <span className="font-semibold text-[#183451]">{a.title}</span>
              <span className="text-xs uppercase font-bold text-slate-500">{a.state}</span>
            </div>
          ))}
        </section>

        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-[#183451]">Student Submissions ({submissions.length}) &amp; Quizzes ({quizzes.length})</h2>
          {submissions.length === 0 ? <p className="text-sm text-slate-500">No homework submissions received yet.</p> : submissions.map((s) => (
            <div key={s.id} className="p-3 rounded-xl border border-slate-100 text-sm flex flex-wrap justify-between gap-2">
              <span><strong>{s.students?.full_name || "Student"}</strong> (Rev {s.revision_no}) · {s.status}</span>
              {s.file_name && (
                <a className="text-xs font-semibold text-[#183451] underline" href={`/api/v1/learning?downloadSubmissionId=${s.id}`}>
                  Download {s.file_name}
                </a>
              )}
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
