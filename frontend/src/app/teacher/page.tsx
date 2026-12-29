"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Calendar, CheckSquare, BookOpen, Award, AlertCircle, ArrowRight } from "lucide-react";

interface TimetableEntry {
  id: string;
  day_of_week: number;
  status: string;
  sections?: { name?: string; classes?: { name?: string } };
  subjects?: { name?: string; code?: string };
  rooms?: { code?: string; name?: string };
  period_slots?: { label?: string; starts_at?: string; ends_at?: string };
}

interface SubEntry {
  id: string;
  substitute_date: string;
  reason?: string;
  timetable_entries?: TimetableEntry;
}

export default function TeacherDashboard() {
  const [name, setName] = useState("");
  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [subs, setSubs] = useState<SubEntry[]>([]);
  const [sectionCount, setSectionCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [meR, ttR, attR] = await Promise.all([
          fetch("/api/v1/me", { credentials: "same-origin", cache: "no-store" }),
          fetch("/api/v1/me/timetable?scope=teacher", { credentials: "same-origin", cache: "no-store" }),
          fetch("/api/v1/attendance/sessions", { credentials: "same-origin", cache: "no-store" }),
        ]);
        if (!active) return;
        const me = await meR.json().catch(() => null) as any;
        const tt = await ttR.json().catch(() => null) as any;
        const att = await attR.json().catch(() => null) as any;
        if (!meR.ok) {
          setError(me?.message || "Please sign in as an authorised teacher.");
          return;
        }
        setName(me?.profile?.displayName || "Teacher");
        setEntries(tt?.entries ?? []);
        setSubs(tt?.substitutions ?? []);
        setSectionCount((att?.sections ?? []).length);
      } catch {
        if (active) setError("Could not load your teacher workspace.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <div className="p-6 text-sm text-slate-600">Loading today&apos;s workspace…</div>;
  if (error) {
    return (
      <div role="alert" className="p-5 bg-red-50 border border-red-200 rounded-2xl text-red-800 flex items-center gap-3 text-sm">
        <AlertCircle size={18} /> {error}
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-2xl font-heading font-black text-[#183451]">Welcome, {name}</h1>
        <p className="text-sm text-slate-600 mt-1">
          Your assigned classes, published timetable periods, and today&apos;s substitute covers.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link href="/teacher/attendance" className="bg-white p-5 rounded-2xl border border-slate-200 hover:border-[#183451] transition-colors">
          <div className="flex items-center justify-between text-[#183451]">
            <CheckSquare size={20} />
            <ArrowRight size={16} className="text-slate-400" />
          </div>
          <p className="text-2xl font-black text-[#183451] mt-3">{sectionCount}</p>
          <p className="text-xs font-semibold text-slate-500 mt-1">Assigned Sections (Mark Attendance)</p>
        </Link>

        <Link href="/teacher/schedule" className="bg-white p-5 rounded-2xl border border-slate-200 hover:border-[#183451] transition-colors">
          <div className="flex items-center justify-between text-[#183451]">
            <Calendar size={20} />
            <ArrowRight size={16} className="text-slate-400" />
          </div>
          <p className="text-2xl font-black text-[#183451] mt-3">{entries.length}</p>
          <p className="text-xs font-semibold text-slate-500 mt-1">Published Weekly Periods</p>
        </Link>

        <Link href="/teacher/learning" className="bg-white p-5 rounded-2xl border border-slate-200 hover:border-[#183451] transition-colors">
          <div className="flex items-center justify-between text-[#183451]">
            <BookOpen size={20} />
            <ArrowRight size={16} className="text-slate-400" />
          </div>
          <p className="text-base font-bold text-[#183451] mt-3">Learning &amp; Homework</p>
          <p className="text-xs text-slate-500 mt-1">Lessons, assignments &amp; quizzes</p>
        </Link>

        <Link href="/teacher/results" className="bg-white p-5 rounded-2xl border border-slate-200 hover:border-[#183451] transition-colors">
          <div className="flex items-center justify-between text-[#183451]">
            <Award size={20} />
            <ArrowRight size={16} className="text-slate-400" />
          </div>
          <p className="text-base font-bold text-[#183451] mt-3">Exam Marks Entry</p>
          <p className="text-xs text-slate-500 mt-1">Enter draft marks &amp; CSV preview</p>
        </Link>
      </div>

      {subs.length > 0 && (
        <section className="bg-amber-50 border border-amber-200 rounded-2xl p-5 space-y-3">
          <h2 className="font-heading font-bold text-amber-900">Today&apos;s Cover / Substitute Classes ({subs.length})</h2>
          <div className="space-y-2">
            {subs.map((s) => (
              <div key={s.id} className="bg-white rounded-xl p-3 border border-amber-100 text-sm flex flex-wrap justify-between gap-2">
                <span className="font-semibold text-[#183451]">
                  {s.timetable_entries?.sections?.classes?.name} - {s.timetable_entries?.sections?.name} · {s.timetable_entries?.subjects?.name}
                </span>
                <span className="text-slate-600">
                  {s.timetable_entries?.period_slots?.label} ({s.timetable_entries?.period_slots?.starts_at?.slice(0, 5)}) · {s.reason || "Cover"}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
