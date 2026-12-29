"use client";

import { useEffect, useState } from "react";
import { Calendar, AlertCircle } from "lucide-react";

const DAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

interface TTItem {
  id: string;
  day_of_week: number;
  status: string;
  sections?: { name?: string; classes?: { name?: string } };
  subjects?: { name?: string };
  rooms?: { code?: string };
  period_slots?: { label?: string; starts_at?: string; ends_at?: string; slot_order?: number };
}

export default function TeacherSchedulePage() {
  const [entries, setEntries] = useState<TTItem[]>([]);
  const [subs, setSubs] = useState<Array<{ id: string; substitute_date: string; reason?: string; timetable_entries?: TTItem }>>([]);
  const [version, setVersion] = useState<{ label?: string; effective_from?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/v1/me/timetable?scope=teacher", { credentials: "same-origin", cache: "no-store" });
        const j = await r.json().catch(() => null) as any;
        if (!r.ok || !j?.success) {
          setError(j?.message || "Unable to load schedule.");
          return;
        }
        setVersion(j.version ?? null);
        setEntries(j.entries ?? []);
        setSubs(j.substitutions ?? []);
      } catch {
        setError("Network error loading timetable.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <div className="p-6 text-sm text-slate-600">Loading timetable…</div>;
  if (error) return <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2"><AlertCircle size={18} />{error}</div>;

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2">
          <Calendar size={22} /> My Timetable
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          {version ? `${version.label} (effective ${version.effective_from})` : "No timetable published yet."}
        </p>
      </div>

      {entries.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-600">
          No published teaching periods are assigned to you right now.
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="p-3">Day</th>
                <th className="p-3">Period</th>
                <th className="p-3">Time</th>
                <th className="p-3">Class</th>
                <th className="p-3">Subject</th>
                <th className="p-3">Room</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="p-3 font-semibold">{DAYS[e.day_of_week] || e.day_of_week}</td>
                  <td className="p-3">{e.period_slots?.label || "—"}</td>
                  <td className="p-3 text-slate-600">{e.period_slots?.starts_at?.slice(0, 5)} – {e.period_slots?.ends_at?.slice(0, 5)}</td>
                  <td className="p-3">{e.sections?.classes?.name} - {e.sections?.name}</td>
                  <td className="p-3">{e.subjects?.name}</td>
                  <td className="p-3">{e.rooms?.code || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subs.length > 0 && (
        <section className="bg-amber-50 border border-amber-200 rounded-2xl p-5 space-y-2">
          <h2 className="font-bold text-amber-900">Active Substitute Covers</h2>
          {subs.map((s) => (
            <div key={s.id} className="bg-white rounded-xl p-3 text-sm border border-amber-100 flex justify-between flex-wrap gap-2">
              <span className="font-semibold">{s.substitute_date}: {s.timetable_entries?.sections?.classes?.name} - {s.timetable_entries?.sections?.name} ({s.timetable_entries?.subjects?.name})</span>
              <span className="text-slate-600">{s.reason || "Assigned cover"}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
