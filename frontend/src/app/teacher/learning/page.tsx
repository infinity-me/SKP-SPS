"use client";

import { useCallback, useEffect, useState } from "react";
import { BookOpen, AlertCircle, CheckCircle2, HelpCircle } from "lucide-react";

const INPUT = "min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm";

export default function TeacherLearningPage() {
  const [sections, setSections] = useState<Array<{ sectionId: string; label: string }>>([]);
  const [subjects, setSubjects] = useState<Array<{ id: string; name: string }>>([]);
  const [classes, setClasses] = useState<Array<{ id: string; name: string }>>([]);
  const [academicYears, setAcademicYears] = useState<Array<{ id: string; code: string }>>([]);
  const [topics, setTopics] = useState<Array<{ id: string; code: string; title: string; is_covered: boolean }>>([]);
  const [assignments, setAssignments] = useState<Array<{ id: string; title: string; state: string; due_at: string | null }>>([]);
  const [submissions, setSubmissions] = useState<Array<{ id: string; assignment_id: string; revision_no: number; status: string; score: number | null; feedback: string | null; file_name: string | null; text_body: string | null; students?: { full_name?: string } }>>([]);
  const [questions, setQuestions] = useState<Array<{ id: string; prompt: string; question_type: string; max_marks: number }>>([]);
  const [quizzes, setQuizzes] = useState<Array<{ id: string; title: string; status: string; attempt_limit: number }>>([]);

  const [topicForm, setTopicForm] = useState({ academicYearId: "", classId: "", subjectId: "", code: "", title: "" });
  const [form, setForm] = useState({ sectionId: "", subjectId: "", title: "", instructions: "", dueAt: "", maxScore: "20" });
  const [qForm, setQForm] = useState({ classId: "", subjectId: "", prompt: "", optionsText: "", correctAnswer: "", maxMarks: "1" });
  const [quizForm, setQuizForm] = useState({ sectionId: "", subjectId: "", title: "", attemptLimit: "2", questionIds: [] as string[], releaseNow: true });
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, { score: string; feedback: string }>>({});
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const [attR, sR, lR] = await Promise.all([
      fetch("/api/v1/attendance/sessions", { credentials: "same-origin", cache: "no-store" }),
      fetch("/api/v1/academics/setup", { credentials: "same-origin", cache: "no-store" }),
      fetch("/api/v1/learning?scope=teacher", { credentials: "same-origin", cache: "no-store" }),
    ]);
    const att = (await attR.json().catch(() => null)) as { sections?: Array<{ sectionId: string; label: string }> } | null;
    const s = (await sR.json().catch(() => null)) as { subjects?: Array<{ id: string; name: string }>; classes?: Array<{ id: string; name: string }>; academicYears?: Array<{ id: string; code: string }> } | null;
    const l = (await lR.json().catch(() => null)) as { topics?: typeof topics; assignments?: typeof assignments; submissions?: typeof submissions; questions?: typeof questions; quizzes?: typeof quizzes } | null;
    setSections(att?.sections ?? []);
    setSubjects(s?.subjects ?? []);
    setClasses(s?.classes ?? []);
    setAcademicYears(s?.academicYears ?? []);
    setTopics(l?.topics ?? []);
    setAssignments(l?.assignments ?? []);
    setSubmissions(l?.submissions ?? []);
    setQuestions(l?.questions ?? []);
    setQuizzes(l?.quizzes ?? []);
    setForm((p) => ({
      ...p,
      sectionId: p.sectionId || att?.sections?.[0]?.sectionId || "",
      subjectId: p.subjectId || s?.subjects?.[0]?.id || "",
    }));
    setTopicForm((p) => ({
      ...p,
      academicYearId: p.academicYearId || s?.academicYears?.[0]?.id || "",
      classId: p.classId || s?.classes?.[0]?.id || "",
      subjectId: p.subjectId || s?.subjects?.[0]?.id || "",
    }));
    setQForm((p) => ({
      ...p,
      classId: p.classId || s?.classes?.[0]?.id || "",
      subjectId: p.subjectId || s?.subjects?.[0]?.id || "",
    }));
    setQuizForm((p) => ({
      ...p,
      sectionId: p.sectionId || att?.sections?.[0]?.sectionId || "",
      subjectId: p.subjectId || s?.subjects?.[0]?.id || "",
    }));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const send = async (payload: Record<string, unknown>, okText: string) => {
    setError("");
    setMsg("");
    const r = await fetch("/api/v1/learning", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as { success?: boolean; message?: string } | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || "Action could not be saved.");
      return false;
    }
    setMsg(okText);
    await load();
    return true;
  };

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2">
          <BookOpen size={22} aria-hidden="true" /> Lessons, Homework &amp; Practice Quizzes
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Author syllabus topics, publish assignments, grade private student submissions, and build practice quizzes with controlled answer release.
        </p>
      </div>

      {error && <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2"><AlertCircle size={18} />{error}</div>}
      {msg && <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex gap-2"><CheckCircle2 size={18} />{msg}</div>}

      {/* Syllabus Topics */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h2 className="font-bold text-[#183451]">Syllabus Topics ({topics.filter((t) => t.is_covered).length}/{topics.length} covered)</h2>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          <select className={INPUT} aria-label="Topic year" value={topicForm.academicYearId} onChange={(e) => setTopicForm({ ...topicForm, academicYearId: e.target.value })}>
            {academicYears.map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
          </select>
          <select className={INPUT} aria-label="Topic class" value={topicForm.classId} onChange={(e) => setTopicForm({ ...topicForm, classId: e.target.value })}>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className={INPUT} aria-label="Topic subject" value={topicForm.subjectId} onChange={(e) => setTopicForm({ ...topicForm, subjectId: e.target.value })}>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input className={INPUT} placeholder="Code (e.g. CH-1)" value={topicForm.code} onChange={(e) => setTopicForm({ ...topicForm, code: e.target.value })} />
          <input className={INPUT} placeholder="Topic title" value={topicForm.title} onChange={(e) => setTopicForm({ ...topicForm, title: e.target.value })} />
        </div>
        <button type="button" onClick={() => send({ action: "create_topic", ...topicForm }, "Topic added.")} className="min-h-[40px] px-4 rounded-xl bg-[#183451] text-white text-xs font-semibold">Add Topic</button>
        {topics.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {topics.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => send({ action: "mark_topic_covered", topicId: t.id, coveredOn: new Date().toISOString().slice(0, 10), isCovered: !t.is_covered }, t.is_covered ? "Topic unmarked." : "Topic marked covered.")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${t.is_covered ? "bg-emerald-50 border-emerald-300 text-emerald-800" : "bg-slate-50 border-slate-300 text-slate-700"}`}
              >
                {t.code}: {t.title} {t.is_covered ? "✓" : ""}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Publish Homework */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await send(
            {
              action: "create_assignment",
              sectionId: form.sectionId,
              subjectId: form.subjectId,
              title: form.title,
              instructions: form.instructions,
              maxScore: form.maxScore ? Number(form.maxScore) : null,
              dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null,
              state: "published",
            },
            "Homework published."
          );
          if (ok) setForm((p) => ({ ...p, title: "", instructions: "" }));
        }}
        className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3"
      >
        <h2 className="font-bold text-[#183451]">Publish New Assignment</h2>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <select className={INPUT} aria-label="Section" value={form.sectionId} onChange={(e) => setForm({ ...form, sectionId: e.target.value })}>
            {sections.map((s) => <option key={s.sectionId} value={s.sectionId}>{s.label}</option>)}
          </select>
          <select className={INPUT} aria-label="Subject" value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })}>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input type="datetime-local" aria-label="Due date" className={INPUT} value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} />
          <input type="number" aria-label="Max marks" className={INPUT} placeholder="Max marks" value={form.maxScore} onChange={(e) => setForm({ ...form, maxScore: e.target.value })} />
        </div>
        <input className={INPUT} required placeholder="Homework title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <textarea className="w-full rounded-xl border border-slate-300 p-3 text-sm" rows={3} placeholder="Instructions for students…" value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
        <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold">Publish Assignment</button>
      </form>

      {/* Review Student Submissions */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h2 className="font-bold text-[#183451]">Student Submissions ({submissions.length}) &amp; Published Assignments ({assignments.length})</h2>
        {submissions.length === 0 ? (
          <p className="text-sm text-slate-500">No homework submissions received yet.</p>
        ) : (
          submissions.map((s) => {
            const draft = reviewDrafts[s.id] ?? { score: s.score != null ? String(s.score) : "", feedback: s.feedback || "" };
            return (
              <div key={s.id} className="p-3.5 rounded-xl border border-slate-200 text-sm space-y-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <span>
                    <strong>{s.students?.full_name || "Student"}</strong> (Rev {s.revision_no}) · <span className="uppercase text-xs font-bold text-slate-600">{s.status}</span>
                  </span>
                  {s.file_name && (
                    <a className="text-xs font-semibold text-[#183451] underline" href={`/api/v1/learning?downloadSubmissionId=${s.id}`}>
                      Download {s.file_name}
                    </a>
                  )}
                </div>
                {s.text_body && <p className="text-xs text-slate-700 bg-slate-50 p-2 rounded-lg">{s.text_body}</p>}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
                  <input type="number" step="0.5" placeholder="Score" className="min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs" value={draft.score} onChange={(e) => setReviewDrafts((p) => ({ ...p, [s.id]: { ...draft, score: e.target.value } }))} />
                  <input placeholder="Feedback for student" className="min-h-[38px] sm:col-span-2 rounded-lg border border-slate-300 px-2.5 text-xs" value={draft.feedback} onChange={(e) => setReviewDrafts((p) => ({ ...p, [s.id]: { ...draft, feedback: e.target.value } }))} />
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => send({ action: "review_submission", submissionId: s.id, score: draft.score ? Number(draft.score) : null, feedback: draft.feedback || "Reviewed", status: "reviewed", releaseNow: true }, "Feedback released.")} className="min-h-[38px] px-3 rounded-lg bg-[#183451] text-white text-xs font-semibold">Release</button>
                    <button type="button" onClick={() => send({ action: "review_submission", submissionId: s.id, score: null, feedback: draft.feedback || "Please revise and resubmit.", status: "returned", releaseNow: true }, "Returned for resubmission.")} className="min-h-[38px] px-3 rounded-lg border border-amber-400 text-amber-900 bg-amber-50 text-xs font-semibold">Return</button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Practice Question Bank & Quiz Publisher */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-[#183451] flex items-center gap-1.5"><HelpCircle size={17} /> Add Quiz Question ({questions.length})</h2>
          <div className="grid grid-cols-2 gap-2">
            <select className={INPUT} aria-label="Question class" value={qForm.classId} onChange={(e) => setQForm({ ...qForm, classId: e.target.value })}>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select className={INPUT} aria-label="Question subject" value={qForm.subjectId} onChange={(e) => setQForm({ ...qForm, subjectId: e.target.value })}>
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <input className={INPUT} placeholder="Question prompt" value={qForm.prompt} onChange={(e) => setQForm({ ...qForm, prompt: e.target.value })} />
          <input className={INPUT} placeholder="Options (comma-separated, e.g. 2, 4, 6, 8)" value={qForm.optionsText} onChange={(e) => setQForm({ ...qForm, optionsText: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <input className={INPUT} placeholder="Correct answer (kept private)" value={qForm.correctAnswer} onChange={(e) => setQForm({ ...qForm, correctAnswer: e.target.value })} />
            <input type="number" className={INPUT} placeholder="Marks" value={qForm.maxMarks} onChange={(e) => setQForm({ ...qForm, maxMarks: e.target.value })} />
          </div>
          <button
            type="button"
            onClick={async () => {
              const ok = await send(
                {
                  action: "create_question",
                  classId: qForm.classId,
                  subjectId: qForm.subjectId,
                  questionType: "mcq",
                  prompt: qForm.prompt,
                  options: qForm.optionsText.split(",").map((x) => x.trim()).filter(Boolean),
                  correctAnswer: qForm.correctAnswer,
                  maxMarks: Number(qForm.maxMarks || 1),
                  status: "approved",
                },
                "Question saved to private bank."
              );
              if (ok) setQForm((p) => ({ ...p, prompt: "", optionsText: "", correctAnswer: "" }));
            }}
            className="min-h-[40px] px-4 rounded-xl bg-[#183451] text-white text-xs font-semibold"
          >
            Save Question
          </button>
        </section>

        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-[#183451]">Publish Practice Quiz ({quizzes.length})</h2>
          <div className="grid grid-cols-2 gap-2">
            <select className={INPUT} aria-label="Quiz section" value={quizForm.sectionId} onChange={(e) => setQuizForm({ ...quizForm, sectionId: e.target.value })}>
              {sections.map((s) => <option key={s.sectionId} value={s.sectionId}>{s.label}</option>)}
            </select>
            <input type="number" min={1} max={5} className={INPUT} placeholder="Max attempts" value={quizForm.attemptLimit} onChange={(e) => setQuizForm({ ...quizForm, attemptLimit: e.target.value })} />
          </div>
          <input className={INPUT} placeholder="Quiz title" value={quizForm.title} onChange={(e) => setQuizForm({ ...quizForm, title: e.target.value })} />
          <div className="max-h-32 overflow-y-auto space-y-1 border border-slate-200 rounded-xl p-2">
            {questions.map((q) => (
              <label key={q.id} className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={quizForm.questionIds.includes(q.id)}
                  onChange={(e) =>
                    setQuizForm((p) => ({
                      ...p,
                      questionIds: e.target.checked ? [...p.questionIds, q.id] : p.questionIds.filter((id) => id !== q.id),
                    }))
                  }
                />
                <span className="truncate">{q.prompt}</span>
              </label>
            ))}
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={quizForm.releaseNow} onChange={(e) => setQuizForm({ ...quizForm, releaseNow: e.target.checked })} />
            Release answers immediately after submission
          </label>
          <button
            type="button"
            disabled={quizForm.questionIds.length === 0 || !quizForm.title.trim()}
            onClick={() =>
              send(
                {
                  action: "create_quiz",
                  sectionId: quizForm.sectionId,
                  subjectId: quizForm.subjectId,
                  title: quizForm.title,
                  questionIds: quizForm.questionIds,
                  attemptLimit: Number(quizForm.attemptLimit || 1),
                  releaseAnswersAt: quizForm.releaseNow ? new Date(Date.now() - 60_000).toISOString() : null,
                  status: "published",
                },
                "Practice quiz published."
              )
            }
            className="min-h-[40px] px-4 rounded-xl bg-[#183451] text-white text-xs font-semibold disabled:opacity-40"
          >
            Publish Quiz
          </button>
        </section>
      </div>
    </div>
  );
}
