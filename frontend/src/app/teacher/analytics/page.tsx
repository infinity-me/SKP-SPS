"use client";

import { useEffect, useState } from "react";
import { BarChart3 } from "lucide-react";

export default function TeacherAnalyticsPage() {
  const [sections, setSections] = useState<Array<{ sectionId: string; label: string }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/v1/attendance/sessions", { credentials: "same-origin", cache: "no-store" });
        const j = await r.json().catch(() => null) as any;
        setSections(j?.sections ?? []);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <div className="p-6 text-sm text-slate-600">Loading class insights…</div>;

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2"><BarChart3 size={22} /> Class Analytics</h1>
        <p className="text-sm text-slate-600 mt-1">All percentages always display their exact numerator and denominator. Missing registers never appear as zero.</p>
      </div>
      <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-600">
        {sections.length === 0
          ? "No assigned classes yet. Class attendance and term mark summaries will appear automatically after registers are finalised."
          : `Monitoring ${sections.length} assigned section(s). Open Attendance or Results to inspect finalised session totals.`}
      </div>
    </div>
  );
}
