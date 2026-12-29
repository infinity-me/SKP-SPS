"use client";

import { useEffect, useState } from "react";
import { Users, AlertCircle } from "lucide-react";

interface RosterRow {
  id: string;
  student_id: string;
  roll_no: number | null;
  status: string;
  students?: { full_name?: string; admission_no?: string };
}

export default function TeacherStudentsPage() {
  const [sections, setSections] = useState<Array<{ sectionId: string; label: string; isSubstitute: boolean }>>([]);
  const [sectionId, setSectionId] = useState("");
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/v1/attendance/sessions", { credentials: "same-origin", cache: "no-store" });
        const j = await r.json().catch(() => null) as any;
        if (!r.ok || !j?.success) {
          setError(j?.message || "Unable to load assigned sections.");
          return;
        }
        setSections(j.sections ?? []);
        if (j.sections?.[0]?.sectionId) setSectionId(j.sections[0].sectionId);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!sectionId) return;
    (async () => {
      setError("");
      const r = await fetch(`/api/v1/attendance/sessions?sectionId=${encodeURIComponent(sectionId)}`, { credentials: "same-origin", cache: "no-store" });
      const j = await r.json().catch(() => null) as any;
      if (!r.ok || !j?.success) {
        setError(j?.message || "Could not load section roster.");
        setRoster([]);
        return;
      }
      setRoster(j.roster ?? []);
    })();
  }, [sectionId]);

  if (loading) return <div className="p-6 text-sm text-slate-600">Loading assigned students…</div>;

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2"><Users size={22} /> Class Roster</h1>
          <p className="text-sm text-slate-600 mt-1">Only students currently enrolled in your assigned or covered sections are shown.</p>
        </div>
        {sections.length > 0 && (
          <select className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
            {sections.map((s) => <option key={s.sectionId} value={s.sectionId}>{s.label}</option>)}
          </select>
        )}
      </div>
      {error && <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2"><AlertCircle size={18} />{error}</div>}
      {roster.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-600">
          {sections.length === 0 ? "No teaching sections are assigned to you yet." : "No active students enrolled in this section."}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600">
              <tr><th className="p-3">Roll</th><th className="p-3">Student Name</th><th className="p-3">Admission No.</th><th className="p-3">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {roster.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 font-semibold">{r.roll_no ?? "—"}</td>
                  <td className="p-3 font-semibold text-[#183451]">{r.students?.full_name || "Student"}</td>
                  <td className="p-3 font-mono text-xs">{r.students?.admission_no || "—"}</td>
                  <td className="p-3 capitalize">{r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
