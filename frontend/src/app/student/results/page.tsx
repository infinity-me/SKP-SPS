"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FileDown, ArrowLeft, AlertCircle, BookOpen } from "lucide-react";

interface ReportItem {
  id: string;
  revision: number;
  state: string;
  is_current: boolean;
  revision_reason: string | null;
  released_at: string;
  snapshot: {
    examinationName?: string;
    studentName?: string;
    admissionNo?: string;
    className?: string;
    sectionName?: string;
    percentage?: number;
    grade?: string;
    components?: Array<{
      subjectName?: string;
      componentCode?: string;
      maxScore?: number;
      weight?: number;
      outcome?: string;
      score?: number | null;
    }>;
  };
}

export default function StudentResultsPage() {
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const sid = params.get("studentId");
        const r = await fetch(`/api/v1/me/reports${sid ? `?studentId=${encodeURIComponent(sid)}` : ""}`, {
          credentials: "same-origin",
          cache: "no-store",
        });
        const j = await r.json().catch(() => null) as any;
        if (!r.ok || !j?.success) {
          setError(j?.message || "Could not load published report cards.");
          return;
        }
        setReports(j.reports ?? []);
      } catch {
        setError("Network error loading results.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <div className="p-8 text-sm text-slate-600">Loading published report cards…</div>;

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-8 space-y-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/student" className="text-xs font-bold text-[#183451] inline-flex items-center gap-1 hover:underline">
            <ArrowLeft size={14} /> Back to Portal
          </Link>
          <h1 className="text-2xl font-heading font-black text-[#183451] mt-1">Published Report Cards</h1>
          <p className="text-sm text-slate-600">Official immutable snapshots released by the school examination controller.</p>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2">
          <AlertCircle size={18} /> {error}
        </div>
      )}

      {reports.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <BookOpen size={40} className="mx-auto text-slate-300" />
          <p className="font-bold text-slate-700">No published report cards yet</p>
          <p className="text-sm text-slate-500">Official results appear here only after school review and publication.</p>
        </div>
      ) : (
        <div className="space-y-5">
          {reports.map((rep) => (
            <article key={rep.id} className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
              <div className="p-5 bg-[#183451] text-white flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-heading font-bold text-lg">
                    {rep.snapshot.examinationName || "Term Examination"} — Revision {rep.revision}
                  </h2>
                  <p className="text-xs text-white/80">
                    {rep.snapshot.studentName} · Adm. {rep.snapshot.admissionNo} · {rep.snapshot.className} - {rep.snapshot.sectionName}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {rep.state === "superseded" && (
                    <span className="px-2.5 py-1 rounded-lg bg-amber-300 text-amber-950 text-xs font-bold">Superseded</span>
                  )}
                  <a
                    href={`/api/v1/reports/${rep.id}/pdf`}
                    className="min-h-[40px] px-4 rounded-xl bg-[#D4AF37] text-[#183451] text-xs font-black inline-flex items-center gap-1.5"
                  >
                    <FileDown size={15} /> Download A4 PDF
                  </a>
                </div>
              </div>

              <div className="p-5 space-y-4">
                {rep.revision_reason && (
                  <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                    Revision note: {rep.revision_reason}
                  </p>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                      <tr><th className="p-2.5">Subject</th><th className="p-2.5">Component</th><th className="p-2.5">Weight</th><th className="p-2.5">Max</th><th className="p-2.5">Result</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(rep.snapshot.components ?? []).map((c, idx) => (
                        <tr key={idx}>
                          <td className="p-2.5 font-semibold text-[#183451]">{c.subjectName}</td>
                          <td className="p-2.5 text-slate-600">{c.componentCode}</td>
                          <td className="p-2.5">{c.weight}%</td>
                          <td className="p-2.5">{c.maxScore}</td>
                          <td className="p-2.5 font-bold uppercase">{c.outcome === "scored" ? c.score : c.outcome}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap justify-between items-center p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm">
                  <span>Weighted Percentage: <strong className="text-lg text-[#183451]">{rep.snapshot.percentage != null ? `${Number(rep.snapshot.percentage).toFixed(2)}%` : "—"}</strong></span>
                  <span>Grade: <strong className="text-lg text-[#183451]">{rep.snapshot.grade || "Not configured"}</strong></span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
