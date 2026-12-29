"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Award, AlertCircle, CheckCircle2, FileDown, ArrowLeft, Plus, RefreshCcw } from "lucide-react";

const INPUT = "min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm";

interface ExamRow { id: string; name: string; state: string; published_at: string | null }
interface GradingVersion { id: string; code: string; description?: string | null }
interface PaperRow { id: string; examination_id: string; component_code: string; component_type?: string; max_score: number; weight: number; subjects?: { name?: string }; sections?: { name?: string; classes?: { name?: string } } }
interface ReportRow { id: string; examination_id: string; revision: number; state: string; is_current: boolean; revision_reason?: string | null; released_at: string; snapshot: { studentName?: string; admissionNo?: string; percentage?: number; grade?: string; examinationName?: string } }
interface ReevalRow { id: string; status: string; reason: string; paper_id: string; examination_id: string; enrolment_id: string; new_score?: number | null; decision_note?: string | null }

export default function StaffExamsPage() {
  const [exams, setExams] = useState<ExamRow[]>([]);
  const [gradingVersions, setGradingVersions] = useState<GradingVersion[]>([]);
  const [papers, setPapers] = useState<PaperRow[]>([]);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [reevals, setReevals] = useState<ReevalRow[]>([]);
  const [setup, setSetup] = useState<{
    academicYears: Array<{ id: string; code: string }>;
    terms: Array<{ id: string; name: string }>;
    sections: Array<{ id: string; name: string; classes?: { name?: string } }>;
    subjects: Array<{ id: string; name: string }>;
  } | null>(null);

  const [gvForm, setGvForm] = useState({ code: "", description: "", effectiveFrom: "2026-04-01", absentCountsAsZero: true });
  const [examForm, setExamForm] = useState({ academicYearId: "", termId: "", gradingVersionId: "", name: "" });
  const [paperForm, setPaperForm] = useState({ examinationId: "", sectionId: "", subjectId: "", componentCode: "THEORY", componentType: "theory", maxScore: "100", weight: "100" });
  const [reissueDrafts, setReissueDrafts] = useState<Record<string, { score: string; reason: string; outcome: "scored" | "absent" | "exempt" }>>({});
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [eR, sR] = await Promise.all([
      fetch("/api/v1/exams", { credentials: "same-origin", cache: "no-store" }),
      fetch("/api/v1/academics/setup", { credentials: "same-origin", cache: "no-store" }),
    ]);
    const e = (await eR.json().catch(() => null)) as { success?: boolean; message?: string; examinations?: ExamRow[]; gradingVersions?: GradingVersion[]; papers?: PaperRow[]; reports?: ReportRow[]; reEvaluations?: ReevalRow[] } | null;
    const s = (await sR.json().catch(() => null)) as { academicYears?: Array<{ id: string; code: string }>; terms?: Array<{ id: string; name: string }>; sections?: Array<{ id: string; name: string; classes?: { name?: string } }>; subjects?: Array<{ id: string; name: string }> } | null;
    if (!eR.ok || !e?.success) {
      setError(e?.message || "Could not load examinations.");
      return;
    }
    setExams(e.examinations ?? []);
    setGradingVersions(e.gradingVersions ?? []);
    setPapers(e.papers ?? []);
    setReports(e.reports ?? []);
    setReevals(e.reEvaluations ?? []);
    setSetup({
      academicYears: s?.academicYears ?? [],
      terms: s?.terms ?? [],
      sections: s?.sections ?? [],
      subjects: s?.subjects ?? [],
    });
    setExamForm((p) => ({
      ...p,
      academicYearId: p.academicYearId || s?.academicYears?.[0]?.id || "",
      termId: p.termId || s?.terms?.[0]?.id || "",
      gradingVersionId: p.gradingVersionId || e.gradingVersions?.[0]?.id || "",
    }));
    setPaperForm((p) => ({
      ...p,
      examinationId: p.examinationId || e.examinations?.[0]?.id || "",
      sectionId: p.sectionId || s?.sections?.[0]?.id || "",
      subjectId: p.subjectId || s?.subjects?.[0]?.id || "",
    }));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (payload: Record<string, unknown>, okText: string) => {
    setError("");
    setMsg("");
    const r = await fetch("/api/v1/exams", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as { success?: boolean; message?: string } | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || "Operation failed. Check your role permissions and MFA status.");
      return;
    }
    setMsg(okText);
    await load();
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link href="/dashboard" className="text-xs font-bold text-[#183451] inline-flex items-center gap-1 hover:underline">
              <ArrowLeft size={14} aria-hidden="true" /> Back to Dashboard
            </Link>
            <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2 mt-1">
              <Award size={22} aria-hidden="true" /> Examinations &amp; Report Publication
            </h1>
            <p className="text-sm text-slate-600">
              Schedule papers, moderate marks, lock registers, publish report cards, and reissue corrected revisions with MFA. Prior revisions are always preserved.
            </p>
          </div>
          <Link href="/teacher/results" className="min-h-[40px] px-4 rounded-xl border border-[#183451] text-[#183451] bg-white text-xs font-semibold inline-flex items-center">
            Open Marks Grid
          </Link>
        </div>

        {error && <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2"><AlertCircle size={18} className="shrink-0" />{error}</div>}
        {msg && <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex gap-2"><CheckCircle2 size={18} className="shrink-0" />{msg}</div>}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-[#183451]">1. Grading Policy ({gradingVersions.length})</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input className={INPUT} placeholder="Policy name (e.g. Term-2026)" value={gvForm.code} onChange={(e) => setGvForm({ ...gvForm, code: e.target.value })} />
              <input type="date" className={INPUT} value={gvForm.effectiveFrom} onChange={(e) => setGvForm({ ...gvForm, effectiveFrom: e.target.value })} />
            </div>
            <input className={INPUT} placeholder="Description (optional)" value={gvForm.description} onChange={(e) => setGvForm({ ...gvForm, description: e.target.value })} />
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={gvForm.absentCountsAsZero} onChange={(e) => setGvForm({ ...gvForm, absentCountsAsZero: e.target.checked })} />
              Count absent marks as zero in overall percentage
            </label>
            <button
              type="button"
              onClick={() =>
                act(
                  {
                    action: "create_grading_version",
                    code: gvForm.code,
                    description: gvForm.description || undefined,
                    effectiveFrom: gvForm.effectiveFrom,
                    rules: {
                      absentCountsAsZero: gvForm.absentCountsAsZero,
                      roundingDecimals: 2,
                      gradeBands: [
                        { grade: "A+", minPercent: 90 },
                        { grade: "A", minPercent: 80 },
                        { grade: "B", minPercent: 65 },
                        { grade: "C", minPercent: 50 },
                        { grade: "D", minPercent: 33 },
                        { grade: "E", minPercent: 0 },
                      ],
                    },
                  },
                  "Grading policy saved."
                )
              }
              className="min-h-[40px] px-4 rounded-xl bg-[#183451] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus size={14} /> Add Grading Policy
            </button>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-[#183451]">2. Schedule Examination</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select className={INPUT} aria-label="Academic year" value={examForm.academicYearId} onChange={(e) => setExamForm({ ...examForm, academicYearId: e.target.value })}>
                {(setup?.academicYears ?? []).map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
              </select>
              <select className={INPUT} aria-label="Term" value={examForm.termId} onChange={(e) => setExamForm({ ...examForm, termId: e.target.value })}>
                {(setup?.terms ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <select className={INPUT} aria-label="Grading policy" value={examForm.gradingVersionId} onChange={(e) => setExamForm({ ...examForm, gradingVersionId: e.target.value })}>
                {gradingVersions.map((g) => <option key={g.id} value={g.id}>{g.code}</option>)}
              </select>
              <input className={INPUT} placeholder="Exam Name (e.g. Term 1)" value={examForm.name} onChange={(e) => setExamForm({ ...examForm, name: e.target.value })} />
            </div>
            <button type="button" onClick={() => act({ action: "create_exam", ...examForm }, "Examination created.")} className="min-h-[40px] px-4 rounded-xl bg-[#183451] text-white text-xs font-semibold">
              Create Examination
            </button>
          </section>
        </div>

        {/* 3. Add Paper */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-[#183451]">3. Add Exam Paper ({papers.length})</h2>
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
            <select className={INPUT} aria-label="Examination" value={paperForm.examinationId} onChange={(e) => setPaperForm({ ...paperForm, examinationId: e.target.value })}>
              {exams.map((ex) => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
            </select>
            <select className={INPUT} aria-label="Section" value={paperForm.sectionId} onChange={(e) => setPaperForm({ ...paperForm, sectionId: e.target.value })}>
              {(setup?.sections ?? []).map((s) => <option key={s.id} value={s.id}>{s.classes?.name} - {s.name}</option>)}
            </select>
            <select className={INPUT} aria-label="Subject" value={paperForm.subjectId} onChange={(e) => setPaperForm({ ...paperForm, subjectId: e.target.value })}>
              {(setup?.subjects ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <input className={INPUT} placeholder="Component" value={paperForm.componentCode} onChange={(e) => setPaperForm({ ...paperForm, componentCode: e.target.value })} />
            <input type="number" className={INPUT} placeholder="Max" value={paperForm.maxScore} onChange={(e) => setPaperForm({ ...paperForm, maxScore: e.target.value })} />
            <input type="number" className={INPUT} placeholder="Weight" value={paperForm.weight} onChange={(e) => setPaperForm({ ...paperForm, weight: e.target.value })} />
          </div>
          <button
            type="button"
            onClick={() =>
              act(
                {
                  action: "add_paper",
                  examinationId: paperForm.examinationId,
                  sectionId: paperForm.sectionId,
                  subjectId: paperForm.subjectId,
                  componentCode: paperForm.componentCode,
                  componentType: paperForm.componentType,
                  maxScore: Number(paperForm.maxScore),
                  weight: Number(paperForm.weight),
                },
                "Paper added to examination."
              )
            }
            className="min-h-[40px] px-4 rounded-xl bg-[#183451] text-white text-xs font-semibold"
          >
            Add Paper
          </button>
        </section>

        {/* 4. Examinations & Workflow Controls */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-[#183451]">4. Examination Status &amp; Publication ({exams.length})</h2>
          {exams.length === 0 ? (
            <p className="text-sm text-slate-500">No examinations scheduled yet.</p>
          ) : (
            exams.map((ex) => (
              <div key={ex.id} className="p-3.5 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <strong>{ex.name}</strong>
                  <span className="ml-2 px-2 py-0.5 rounded bg-slate-100 text-[11px] uppercase font-bold text-slate-700">{ex.state.replace(/_/g, " ")}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {ex.state !== "published" && ex.state !== "marks_open" && (
                    <button type="button" onClick={() => act({ action: "set_exam_state", examinationId: ex.id, state: "marks_open" }, "Returned to marks entry.")} className="min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs font-semibold">
                      Open / Return for Correction
                    </button>
                  )}
                  {ex.state !== "published" && ex.state !== "review" && (
                    <button type="button" onClick={() => act({ action: "set_exam_state", examinationId: ex.id, state: "review" }, "Moved to moderation review.")} className="min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs font-semibold">
                      Send to Review
                    </button>
                  )}
                  {ex.state !== "published" && ex.state !== "locked" && (
                    <button type="button" onClick={() => act({ action: "set_exam_state", examinationId: ex.id, state: "locked" }, "Examination locked for publication.")} className="min-h-[36px] px-3 rounded-lg border border-amber-400 text-amber-900 bg-amber-50 text-xs font-semibold">
                      Lock Marks
                    </button>
                  )}
                  {ex.state !== "published" && (
                    <button type="button" onClick={() => act({ action: "publish_reports", examinationId: ex.id }, "Report cards published.")} className="min-h-[36px] px-3 rounded-lg bg-[#183451] text-white text-xs font-semibold">
                      Publish Reports (MFA)
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5">
            <h2 className="font-bold text-[#183451]">Published Report Revisions ({reports.length})</h2>
            {reports.length === 0 ? (
              <p className="text-sm text-slate-500">No report snapshots released yet.</p>
            ) : (
              reports.map((r) => (
                <div key={r.id} className="p-3 rounded-xl border border-slate-200 text-xs flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <p className="font-semibold text-[#183451]">
                      {r.snapshot.studentName} · Rev {r.revision}{" "}
                      <span className={`ml-1 px-1.5 py-0.5 rounded uppercase text-[10px] font-bold ${r.is_current ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                        {r.is_current ? "Current" : "Prior"}
                      </span>
                    </p>
                    <p className="text-slate-600 mt-0.5">
                      {r.snapshot.percentage != null ? `${Number(r.snapshot.percentage).toFixed(2)}%` : "—"} {r.snapshot.grade ? `· Grade ${r.snapshot.grade}` : ""}
                      {r.revision_reason ? ` · Reason: ${r.revision_reason}` : ""}
                    </p>
                  </div>
                  <a href={`/api/v1/reports/${r.id}/pdf`} className="text-[#183451] font-bold inline-flex items-center gap-1 underline">
                    <FileDown size={14} aria-hidden="true" /> PDF
                  </a>
                </div>
              ))
            )}
          </section>

          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-[#183451] flex items-center gap-1.5">
              <RefreshCcw size={16} aria-hidden="true" /> Re-evaluation &amp; Corrected Reissue ({reevals.length})
            </h2>
            {reevals.length === 0 ? (
              <p className="text-sm text-slate-500">No re-evaluation requests open.</p>
            ) : (
              reevals.map((rv) => {
                const draft = reissueDrafts[rv.id] ?? { score: "", reason: "", outcome: "scored" as const };
                return (
                  <div key={rv.id} className="p-3 rounded-xl border border-slate-200 text-xs space-y-2">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-[#183451]">{rv.reason}</span>
                      <span className="uppercase font-bold text-slate-600">{rv.status}</span>
                    </div>
                    {rv.status !== "reissued" && rv.status !== "rejected" && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                        <select
                          aria-label="New outcome"
                          className="min-h-[36px] rounded-lg border border-slate-300 px-2"
                          value={draft.outcome}
                          onChange={(e) => setReissueDrafts((p) => ({ ...p, [rv.id]: { ...draft, outcome: e.target.value as "scored" | "absent" | "exempt" } }))}
                        >
                          <option value="scored">Scored</option>
                          <option value="absent">Absent</option>
                          <option value="exempt">Exempt</option>
                        </select>
                        <input
                          type="number"
                          step="0.5"
                          placeholder="Corrected score"
                          disabled={draft.outcome !== "scored"}
                          className="min-h-[36px] rounded-lg border border-slate-300 px-2"
                          value={draft.score}
                          onChange={(e) => setReissueDrafts((p) => ({ ...p, [rv.id]: { ...draft, score: e.target.value } }))}
                        />
                        <input
                          placeholder="Correction reason"
                          className="min-h-[36px] rounded-lg border border-slate-300 px-2"
                          value={draft.reason}
                          onChange={(e) => setReissueDrafts((p) => ({ ...p, [rv.id]: { ...draft, reason: e.target.value } }))}
                        />
                        <div className="sm:col-span-3 flex gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              act(
                                {
                                  action: "reissue_report",
                                  reevalId: rv.id,
                                  newOutcome: draft.outcome,
                                  newScore: draft.outcome === "scored" ? Number(draft.score) : null,
                                  reason: draft.reason,
                                },
                                "Corrected report card reissued (prior revision kept)."
                              )
                            }
                            className="min-h-[36px] px-3 rounded-lg bg-[#183451] text-white font-semibold"
                          >
                            Reissue Report (MFA)
                          </button>
                          <button
                            type="button"
                            onClick={() => act({ action: "decide_reeval", reevalId: rv.id, status: "rejected", decisionNote: draft.reason || "Reviewed, no change required." }, "Re-evaluation rejected.")}
                            className="min-h-[36px] px-3 rounded-lg border border-red-300 text-red-700 font-semibold"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
