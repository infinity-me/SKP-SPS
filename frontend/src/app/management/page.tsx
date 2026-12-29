"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, AlertCircle, BarChart3 } from "lucide-react";

interface MgmtData {
  asOfDate: string;
  registerCoverage: { ratePercent: number | null; finalisedCount: number; expectedCount: number };
  attendanceToday: { ratePercent: number | null; numerator: number; denominator: number };
  missingRegisters: Array<{ sectionId: string; label: string }>;
  publishedTimetable: { label: string; effective_from: string } | null;
  examinations: Array<{ id: string; name: string; state: string }>;
  pendingQueues: { reEvaluations: number; studentLeaves: number; teacherLeaves: number; familyCases: number | null };
}

export default function ManagementPage() {
  const [data, setData] = useState<MgmtData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/v1/management/academics", { credentials: "same-origin", cache: "no-store" });
        const j = await r.json().catch(() => null) as any;
        if (!r.ok || !j?.success) {
          setError(j?.message || "MFA verification and management permission are required.");
          return;
        }
        setData(j);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <div className="p-8 text-sm text-slate-600">Loading academic overview…</div>;

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <Link href="/admin" className="text-xs font-bold text-[#183451] inline-flex items-center gap-1 hover:underline"><ArrowLeft size={14} /> Back to Admin</Link>
          <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2 mt-1"><BarChart3 size={22} /> Management Academic Overview</h1>
          <p className="text-sm text-slate-600">Missing registers and unrecorded figures are never shown as zero.</p>
        </div>

        {error && <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2"><AlertCircle size={18} />{error}</div>}

        {data && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <p className="text-xs font-bold uppercase text-slate-500">Register Coverage</p>
                <p className="text-2xl font-black text-[#183451] mt-2">
                  {data.registerCoverage.ratePercent != null ? `${data.registerCoverage.ratePercent.toFixed(2)}%` : "Unavailable"}
                </p>
                <p className="text-xs text-slate-500 mt-1">{data.registerCoverage.finalisedCount} / {data.registerCoverage.expectedCount} sections finalised</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <p className="text-xs font-bold uppercase text-slate-500">Attendance Today</p>
                <p className="text-2xl font-black text-[#183451] mt-2">
                  {data.attendanceToday.ratePercent != null ? `${data.attendanceToday.ratePercent.toFixed(2)}%` : "Not recorded"}
                </p>
                <p className="text-xs text-slate-500 mt-1">{data.attendanceToday.numerator} / {data.attendanceToday.denominator} counted</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <p className="text-xs font-bold uppercase text-slate-500">Pending Reviews</p>
                <p className="text-sm font-semibold text-[#183451] mt-2 space-y-1">
                  <span className="block">Student leave: {data.pendingQueues.studentLeaves}</span>
                  <span className="block">Teacher leave: {data.pendingQueues.teacherLeaves}</span>
                  <span className="block">Re-evaluations: {data.pendingQueues.reEvaluations}</span>
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <p className="text-xs font-bold uppercase text-slate-500">Confidential Cases</p>
                <p className="text-2xl font-black text-[#183451] mt-2">
                  {data.pendingQueues.familyCases != null ? data.pendingQueues.familyCases : "Restricted"}
                </p>
                <p className="text-xs text-slate-500 mt-1">Principal handler role only</p>
              </div>
            </div>

            {data.missingRegisters.length > 0 && (
              <section className="bg-amber-50 border border-amber-200 rounded-2xl p-5">
                <h2 className="font-bold text-amber-900">Sections Missing Finalised Register ({data.asOfDate})</h2>
                <p className="text-xs text-amber-800 mt-1">{data.missingRegisters.map((m) => m.label).join(", ")}</p>
              </section>
            )}

            <div className="flex flex-wrap gap-3">
              <Link href="/staff/exams" className="min-h-[44px] inline-flex items-center px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold">Open Exams &amp; Publication</Link>
              <Link href="/admin/academics" className="min-h-[44px] inline-flex items-center px-5 rounded-xl border border-slate-300 bg-white text-[#183451] text-sm font-semibold">School Year &amp; Timetable</Link>
              <Link href="/staff/registry/transitions" className="min-h-[44px] inline-flex items-center px-5 rounded-xl border border-slate-300 bg-white text-[#183451] text-sm font-semibold">Year-End Promotion</Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
