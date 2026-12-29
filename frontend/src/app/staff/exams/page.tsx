"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Award, AlertCircle, CheckCircle2, FileDown, ArrowLeft } from "lucide-react";

const INPUT = "min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm";

export default function StaffExamsPage() {
  const [exams, setExams] = useState<Array<{ id: string; name: string; state: string; published_at: string | null }>>([]);
  const [gradingVersions, setGradingVersions] = useState<Array<{ id: string; code: string }>>([]);
  const [reports, setReports] = useState<Array<{ id: string; revision: number; state: string; snapshot: { studentName?: string; percentage?: number; grade?: string } }>>([]);
  const [reevals, setReevals] = useState<Array<{ id: string; status: string; reason: string; paper_id: string }>>([]);
  const [setup, setSetup] = useState<{ academicYears: Array<{ id: string; code: string }>; terms: Array<{ id: string; name: string }> } | null>(null);
  const [examForm, setExamForm] = useState({ academicYearId: "", termId: "", gradingVersionId: "", name: "" });
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [eR, sR] = await Promise.all([
      fetch("/api/v1/exams", { credentials: "same-origin", cache: "no-store" }),
      fetch("/api/v1/academics/setup", { credentials: "same-origin", cache: "no-store" }),
    ]);
    const e = await eR.json().catch(() => null) as any;
    const s = await sR.json().catch(() => null) as any;
    if (!eR.ok || !e?.success) { setError(e?.message || "Could not load examinations."); return; }
    setExams(e.examinations ?? []);
    setGradingVersions(e.gradingVersions ?? []);
    setReports(e.reports ?? []);
    setReevals(e.reEvaluations ?? []);
    setSetup(s);
    setExamForm((p) => ({
      ...p,
      academicYearId: p.academicYearId || s?.academicYears?.[0]?.id || "",
      termId: p.termId || s?.terms?.[0]?.id || "",
      gradingVersionId: p.gradingVersionId || e.gradingVersions?.[0]?.id || "",
    }));
  }, []);

  useEffect(() => { load(); }, [load]);

  const act = async (payload: Record<string, unknown>, okText: string) => {
    setError(""); setMsg("");
    const r = await fetch("/api/v1/exams", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const j = await r.json().catch(() => null) as any;
    if (!r.ok || !j?.success) { setError(j?.message || "Operation failed."); return; }
    setMsg(okText);
    load();
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link href="/dashboard" className="text-xs font-bold text-[#183451] inline-flex items-center gap-1 hover:underline"><ArrowLeft size={14} /> Back to Dashboard</Link>
            <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2 mt-1"><Award size={22} /> Examinations &amp; Report Publication</h1>
            <p className="text-sm text-slate-600">Publishing and issuing corrected report revisions require MFA (AAL2) and retain every prior revision untouched.</p>
          </div>
        </div>

        {error && <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2"><AlertCircle size={18} />{error}</div>}
        {msg && <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex gap-2"><CheckCircle2 size={18} />{msg}</div>}

        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-[#183451]">Schedule New Examination</h2>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <select className={INPUT} value={examForm.academicYearId} onChange={(e) => setExamForm({ ...examForm, academicYearId: e.target.value })}>
              {(setup?.academicYears ?? []).map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
            </select>
            <select className={INPUT} value={examForm.termId} onChange={(e) => setExamForm({ ...examForm, termId: e.target.value })}>
              {(setup?.terms ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <select className={INPUT} value={examForm.gradingVersionId} onChange={(e) => setExamForm({ ...examForm, gradingVersionId: e.target.value })}>
              {gradingVersions.map((g) => <option key={g.id} value={g.id}>{g.code}</option>)}
            </select>
            <input className={INPUT} placeholder="Exam Name (e.g. Term 1)" value={examForm.name} onChange={(e) => setExamForm({ ...examForm, name: e.target.value })} />
          </div>
          <button type="button" onClick={() => act({ action: "create_exam", ...examForm }, "Examination created.")} className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold">Create Examination</button>
        </section>

        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-[#183451]">Examinations ({exams.length})</h2>
          {exams.length === 0 ? <p className="text-sm text-slate-500">No examinations scheduled yet.</p> : exams.map((ex) => (
            <div key={ex.id} className="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span><strong>{ex.name}</strong> — <span className="uppercase text-xs font-bold text-slate-600">{ex.state}</span></span>
              <div className="flex flex-wrap gap-2">
                {ex.state !== "published" && ex.state !== "locked" && (
                  <button type="button" onClick={() => act({ action: "set_exam_state", examinationId: ex.id, state: "locked" }, "Examination locked for publication.")} className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold">Lock Marks</button>
                )}
                {ex.state !== "published" && (
                  <button type="button" onClick={() => act({ action: "publish_reports", examinationId: ex.id }, "Report cards published.")} className="px-3 py-1.5 rounded-lg bg-[#183451] text-white text-xs font-semibold">Publish Reports (MFA)</button>
                )}
              </div>
            </div>
          ))}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
            <h2 className="font-bold text-[#183451]">Published Report Revisions ({reports.length})</h2>
            {reports.length === 0 ? <p className="text-sm text-slate-500">No report snapshots released yet.</p> : reports.map((r) => (
              <div key={r.id} className="p-2.5 rounded-xl border border-slate-100 text-xs flex justify-between items-center gap-2">
                <span><strong>{r.snapshot.studentName}</strong> · Rev {r.revision} ({r.state}) · {r.snapshot.percentage}%</span>
                <a href={`/api/v1/reports/${r.id}/pdf`} className="text-[#183451] font-bold inline-flex items-center gap-1 underline"><FileDown size={13} /> PDF</a>
              </div>
            ))}
          </section>

          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
            <h2 className="font-bold text-[#183451]">Re-evaluation Requests ({reevals.length})</h2>
            {reevals.length === 0 ? <p className="text-sm text-slate-500">No re-evaluation requests open.</p> : reevals.map((rv) => (
              <div key={rv.id} className="p-2.5 rounded-xl border border-slate-100 text-xs">
                <strong className="uppercase">{rv.status}</strong> — {rv.reason}
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
