"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, Layers, BookOpen, Plus, AlertCircle, CheckCircle2, ShieldAlert } from "lucide-react";

interface AcademicYear { id: string; code: string; starts_on: string; ends_on: string; is_active: boolean }
interface SectionItem { id: string; name: string; capacity: number }
interface ClassItem { id: string; code: string; name: string; sort_order: number; sections: SectionItem[] }
interface SubjectItem { id: string; code: string; name: string }

export default function AdminAcademicsPage() {
  const [tab, setTab] = useState<"years" | "classes" | "subjects">("years");
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);
  const [success, setSuccess] = useState("");

  const [newYear, setNewYear] = useState({ code: "", starts_on: "", ends_on: "", is_active: true });
  const [newClass, setNewClass] = useState({ code: "", name: "", sort_order: 1 });
  const [newSection, setNewSection] = useState({ class_id: "", name: "A", capacity: 40 });
  const [newSubject, setNewSubject] = useState({ code: "", name: "" });

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [yRes, cRes, sRes] = await Promise.all([
        fetch("/api/v1/admin/academic-years", { credentials: "same-origin", cache: "no-store" }),
        fetch("/api/v1/admin/classes", { credentials: "same-origin", cache: "no-store" }),
        fetch("/api/v1/admin/subjects", { credentials: "same-origin", cache: "no-store" }),
      ]);
      const y = (await yRes.json().catch(() => null)) as { success?: boolean; code?: string; message?: string; items?: AcademicYear[] } | null;
      if (!yRes.ok || !y?.success) {
        setError({ code: y?.code, message: y?.message || "Unable to load academic structure." });
        return;
      }
      const c = (await cRes.json().catch(() => null)) as { items?: ClassItem[] } | null;
      const s = (await sRes.json().catch(() => null)) as { items?: SubjectItem[] } | null;
      setYears(y.items ?? []);
      setClasses(c?.items ?? []);
      setSubjects(s?.items ?? []);
      const firstClassId = c?.items?.[0]?.id;
      if (firstClassId && !newSection.class_id) {
        setNewSection((prev) => ({ ...prev, class_id: firstClassId }));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submitYear = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null); setSuccess("");
    const res = await fetch("/api/v1/admin/academic-years", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newYear),
    });
    const j = (await res.json().catch(() => null)) as { success?: boolean; message?: string; item?: { code: string } } | null;
    if (!res.ok || !j?.success || !j.item) return setError({ message: j?.message || "Failed to add academic session." });
    setNewYear({ code: "", starts_on: "", ends_on: "", is_active: false });
    setSuccess(`Academic session "${j.item.code}" saved.`);
    loadAll();
  };

  const activateYear = async (id: string) => {
    setError(null); setSuccess("");
    const res = await fetch("/api/v1/admin/academic-years", {
      method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, is_active: true }),
    });
    const j = (await res.json().catch(() => null)) as { success?: boolean; message?: string; item?: { code: string } } | null;
    if (!res.ok || !j?.success || !j.item) return setError({ message: j?.message || "Failed to activate session." });
    setSuccess(`Session "${j.item.code}" set as active.`);
    loadAll();
  };

  const submitClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null); setSuccess("");
    const res = await fetch("/api/v1/admin/classes", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "class", ...newClass, sort_order: Number(newClass.sort_order) }),
    });
    const j = (await res.json().catch(() => null)) as { success?: boolean; message?: string; item?: { name: string } } | null;
    if (!res.ok || !j?.success || !j.item) return setError({ message: j?.message || "Failed to add class." });
    setNewClass({ code: "", name: "", sort_order: classes.length + 1 });
    setSuccess(`Class "${j.item.name}" created.`);
    loadAll();
  };

  const submitSection = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null); setSuccess("");
    const res = await fetch("/api/v1/admin/classes", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "section", ...newSection, capacity: Number(newSection.capacity) }),
    });
    const j = (await res.json().catch(() => null)) as { success?: boolean; message?: string; item?: { name: string } } | null;
    if (!res.ok || !j?.success || !j.item) return setError({ message: j?.message || "Failed to add section." });
    setSuccess(`Section "${j.item.name}" added.`);
    loadAll();
  };

  const submitSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null); setSuccess("");
    const res = await fetch("/api/v1/admin/subjects", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newSubject),
    });
    const j = (await res.json().catch(() => null)) as { success?: boolean; message?: string; item?: { name: string } } | null;
    if (!res.ok || !j?.success || !j.item) return setError({ message: j?.message || "Failed to add subject." });
    setNewSubject({ code: "", name: "" });
    setSuccess(`Subject "${j.item.name}" created.`);
    loadAll();
  };

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading academic configuration…</div>;
  if (error?.code === "MFA_AAL2_REQUIRED" || error?.code === "AUTH_REQUIRED" || error?.code === "FORBIDDEN") {
    return (
      <div className="max-w-2xl bg-white p-8 rounded-2xl border border-slate-100 shadow-sm space-y-4">
        <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
          <ShieldAlert size={20} className="shrink-0 mt-0.5" />
          <p>{error.message}</p>
        </div>
        {error.code === "MFA_AAL2_REQUIRED" && (
          <Link href="/auth/mfa?next=/admin/academics" className="inline-flex px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-bold">
            Complete Authenticator Verification
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-16">
      <div>
        <h1 className="text-2xl font-heading font-black text-primary tracking-tight">Academic Structure</h1>
        <p className="text-sm text-slate-500">Manage sessions, classes, sections, and subjects persisted directly in Supabase.</p>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">
          <AlertCircle size={16} /> {error.message}
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-700 text-sm">
          <CheckCircle2 size={16} /> {success}
        </div>
      )}

      <div className="flex gap-2 flex-wrap">
        {[
          { id: "years" as const, label: `Academic Sessions (${years.length})`, icon: <CalendarDays size={15} /> },
          { id: "classes" as const, label: `Classes & Sections (${classes.length})`, icon: <Layers size={15} /> },
          { id: "subjects" as const, label: `Subjects (${subjects.length})`, icon: <BookOpen size={15} /> },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold ${
              tab === t.id ? "bg-primary text-white" : "bg-white border border-slate-200 text-slate-600"
            }`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {tab === "years" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={submitYear} className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-4">
            <h2 className="text-base font-bold text-primary flex items-center gap-2"><Plus size={16} /> New Academic Session</h2>
            <input required placeholder="Code (e.g., 2026-27)" value={newYear.code} onChange={(e) => setNewYear({ ...newYear, code: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm" />
            <input required type="date" value={newYear.starts_on} onChange={(e) => setNewYear({ ...newYear, starts_on: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm" />
            <input required type="date" value={newYear.ends_on} onChange={(e) => setNewYear({ ...newYear, ends_on: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm" />
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              <input type="checkbox" checked={newYear.is_active} onChange={(e) => setNewYear({ ...newYear, is_active: e.target.checked })} /> Set as active session
            </label>
            <button className="w-full py-2.5 bg-primary text-white rounded-xl text-sm font-bold">Create Session</button>
          </form>

          <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-3">
            <h2 className="text-base font-bold text-primary">Configured Sessions</h2>
            {years.length === 0 ? (
              <p className="text-sm text-slate-500">No academic sessions configured yet. Create your first session to unlock enrolment.</p>
            ) : (
              years.map((y) => (
                <div key={y.id} className="p-4 bg-slate-50 rounded-xl flex items-center justify-between gap-4">
                  <div>
                    <p className="font-bold text-primary text-sm">{y.code}</p>
                    <p className="text-xs text-slate-500">{y.starts_on} → {y.ends_on}</p>
                  </div>
                  {y.is_active ? (
                    <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold uppercase">Active</span>
                  ) : (
                    <button onClick={() => activateYear(y.id)} className="px-3 py-1 rounded-xl border border-slate-200 bg-white text-xs font-bold text-primary hover:bg-primary hover:text-white">
                      Activate
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "classes" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="space-y-4">
            <form onSubmit={submitClass} className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-3">
              <h2 className="text-base font-bold text-primary flex items-center gap-2"><Plus size={16} /> Add Class</h2>
              <input required placeholder="Code (e.g., CLASS_I)" value={newClass.code} onChange={(e) => setNewClass({ ...newClass, code: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm" />
              <input required placeholder="Name (e.g., Class I)" value={newClass.name} onChange={(e) => setNewClass({ ...newClass, name: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm" />
              <input required type="number" min={0} value={newClass.sort_order} onChange={(e) => setNewClass({ ...newClass, sort_order: Number(e.target.value) })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm" />
              <button className="w-full py-2.5 bg-primary text-white rounded-xl text-sm font-bold">Create Class</button>
            </form>

            {classes.length > 0 && (
              <form onSubmit={submitSection} className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-3">
                <h2 className="text-base font-bold text-primary flex items-center gap-2"><Plus size={16} /> Add Section</h2>
                <select required value={newSection.class_id} onChange={(e) => setNewSection({ ...newSection, class_id: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm">
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <input required placeholder="Section (e.g., A)" value={newSection.name} onChange={(e) => setNewSection({ ...newSection, name: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm" />
                <input required type="number" min={1} max={200} value={newSection.capacity} onChange={(e) => setNewSection({ ...newSection, capacity: Number(e.target.value) })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm" />
                <button className="w-full py-2.5 bg-primary text-white rounded-xl text-sm font-bold">Add Section</button>
              </form>
            )}
          </div>

          <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-3">
            <h2 className="text-base font-bold text-primary">Configured Classes & Sections</h2>
            {classes.length === 0 ? (
              <p className="text-sm text-slate-500">No classes configured yet.</p>
            ) : (
              classes.map((c) => (
                <div key={c.id} className="p-4 bg-slate-50 rounded-xl space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="font-bold text-primary text-sm">{c.name}</p>
                    <span className="text-[11px] font-mono text-slate-400">{c.code}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {c.sections.length === 0 ? (
                      <span className="text-xs text-slate-400">No sections yet</span>
                    ) : (
                      c.sections.map((s) => (
                        <span key={s.id} className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold text-primary">
                          Sec {s.name} · cap {s.capacity}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "subjects" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={submitSubject} className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-3">
            <h2 className="text-base font-bold text-primary flex items-center gap-2"><Plus size={16} /> Add Subject</h2>
            <input required placeholder="Code (e.g., MATH)" value={newSubject.code} onChange={(e) => setNewSubject({ ...newSubject, code: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm" />
            <input required placeholder="Name (e.g., Mathematics)" value={newSubject.name} onChange={(e) => setNewSubject({ ...newSubject, name: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm" />
            <button className="w-full py-2.5 bg-primary text-white rounded-xl text-sm font-bold">Create Subject</button>
          </form>

          <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-3">
            <h2 className="text-base font-bold text-primary">Configured Subjects</h2>
            {subjects.length === 0 ? (
              <p className="text-sm text-slate-500">No subjects configured yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {subjects.map((s) => (
                  <div key={s.id} className="p-3 bg-slate-50 rounded-xl flex items-center justify-between text-sm">
                    <span className="font-bold text-primary">{s.name}</span>
                    <span className="text-xs font-mono text-slate-400">{s.code}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
