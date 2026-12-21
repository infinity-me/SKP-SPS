"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AlertCircle, ArrowLeft, CheckCircle2, FileText, History, ShieldCheck, ArrowRightLeft } from "lucide-react";

interface StudentDetailResponse {
  success: boolean;
  student: {
    id: string;
    admission_no: string;
    sr_no: string | null;
    full_name: string;
    dob: string | null;
    gender: string | null;
    admission_date: string | null;
    admission_source: string | null;
    leaving_date: string | null;
    leaving_reason: string | null;
    status: string;
    version: number;
    profile_id: string | null;
    contacts_json: Record<string, unknown>;
    address_json: Record<string, unknown> | null;
  };
  enrolments: Array<{
    id: string;
    academic_year_id: string;
    class_id: string | null;
    section_id: string;
    roll_no: number | null;
    effective_from: string;
    effective_to: string | null;
    status: string;
    exit_reason: string | null;
    version: number;
  }>;
  guardianLinks: Array<{
    id: string;
    relationship: string;
    scopes: string[];
    starts_at: string;
    ends_at: string | null;
    revoked_at: string | null;
    guardian: { full_name: string; verification_status: string; phone_candidate: string | null } | null;
  }>;
  documents: Array<{ id: string; doc_type: string; file_name: string; byte_size: number; scan_status: string }>;
  timeline: Array<{ id: string; event_type: string; reason: string | null; effective_date: string | null; occurred_at: string }>;
}

interface Meta {
  academicYears: Array<{ id: string; code: string }>;
  classes: Array<{ id: string; name: string }>;
  sections: Array<{ id: string; class_id: string; name: string }>;
}

export default function StudentDetailPage() {
  const params = useParams<{ id: string }>();
  const studentId = params?.id;
  const [data, setData] = useState<StudentDetailResponse | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [editName, setEditName] = useState("");
  const [editReason, setEditReason] = useState("");
  const [moveForm, setMoveForm] = useState({ academic_year_id: "", class_id: "", section_id: "", roll_no: "", effective_from: "", reason: "" });
  const [exitStatus, setExitStatus] = useState("");
  const [exitReason, setExitReason] = useState("");

  const load = useCallback(async () => {
    if (!studentId) return;
    setLoading(true);
    try {
      const [sRes, mRes] = await Promise.all([
        fetch(`/api/v1/registry/students/${studentId}`, { credentials: "same-origin", cache: "no-store" }),
        fetch("/api/v1/registry/overview", { credentials: "same-origin", cache: "no-store" }),
      ]);
      const sJson = (await sRes.json().catch(() => null)) as (StudentDetailResponse & { message?: string }) | null;
      const mJson = (await mRes.json().catch(() => null)) as (Meta & { success?: boolean }) | null;
      if (!sRes.ok || !sJson?.success) {
        setMsg({ kind: "err", text: sJson?.message || "Student record unavailable or access denied." });
        setData(null);
      } else {
        setData(sJson);
        setEditName(sJson.student.full_name);
        const activeEn = sJson.enrolments.find((e) => e.status === "active");
        if (activeEn) {
          setMoveForm((f) => ({
            ...f,
            academic_year_id: activeEn.academic_year_id,
            class_id: activeEn.class_id || "",
            section_id: activeEn.section_id,
          }));
        }
      }
      if (mJson?.success) setMeta(mJson);
    } catch {
      setMsg({ kind: "err", text: "Network error loading student record." });
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveCorrection(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    const res = await fetch(`/api/v1/registry/students/${studentId}`, {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        version: data.student.version,
        full_name: editName,
        reason: editReason,
      }),
    });
    const json = (await res.json().catch(() => null)) as { success?: boolean; message?: string } | null;
    setMsg({ kind: res.ok && json?.success ? "ok" : "err", text: json?.message || (res.ok ? "Correction saved." : "Update failed.") });
    if (res.ok) { setEditReason(""); load(); }
  }

  async function changeSection(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/v1/registry/students/${studentId}/placement`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        academic_year_id: moveForm.academic_year_id,
        class_id: moveForm.class_id,
        section_id: moveForm.section_id,
        roll_no: moveForm.roll_no ? Number.parseInt(moveForm.roll_no, 10) : null,
        effective_from: moveForm.effective_from,
        reason: moveForm.reason,
      }),
    });
    const json = (await res.json().catch(() => null)) as { success?: boolean; message?: string } | null;
    setMsg({ kind: res.ok && json?.success ? "ok" : "err", text: json?.message || (res.ok ? "Placement updated; prior history preserved." : "Move failed.") });
    if (res.ok) { setMoveForm((f) => ({ ...f, reason: "", roll_no: "" })); load(); }
  }

  async function applyLifecycle(e: React.FormEvent) {
    e.preventDefault();
    if (!data || !exitStatus) return;
    const res = await fetch(`/api/v1/registry/students/${studentId}`, {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        version: data.student.version,
        status: exitStatus,
        reason: exitReason,
      }),
    });
    const json = (await res.json().catch(() => null)) as { success?: boolean; message?: string } | null;
    setMsg({ kind: res.ok && json?.success ? "ok" : "err", text: json?.message || (res.ok ? `Status updated to ${exitStatus}.` : "Lifecycle update failed.") });
    if (res.ok) { setExitStatus(""); setExitReason(""); load(); }
  }

  if (loading) return <div className="p-6 text-sm text-slate-500">Loading student record…</div>;
  if (!data) {
    return (
      <div className="space-y-4">
        <Link href="/staff/registry" className="inline-flex items-center gap-1 text-xs font-bold text-slate-600"><ArrowLeft size={14} /> Registry</Link>
        <div className="bg-white rounded-2xl border border-red-200 p-6 text-sm text-red-700">{msg?.text || "Not found."}</div>
      </div>
    );
  }

  const s = data.student;
  const className = (id: string | null) => meta?.classes.find((c) => c.id === id)?.name || "—";
  const sectionName = (id: string) => meta?.sections.find((sec) => sec.id === id)?.name || "—";
  const yearCode = (id: string) => meta?.academicYears.find((y) => y.id === id)?.code || "—";
  const moveSections = (meta?.sections ?? []).filter((sec) => !moveForm.class_id || sec.class_id === moveForm.class_id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/staff/registry" className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-primary">
          <ArrowLeft size={14} /> Back to Registry
        </Link>
        <span className="font-mono text-xs text-slate-500">v{s.version} · Auth linked: {s.profile_id ? "Yes" : "No (registry-only)"}</span>
      </div>

      {msg && (
        <div role="status" className={`flex items-center gap-2 rounded-xl border p-3 text-xs ${
          msg.kind === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-red-50 border-red-200 text-red-800"
        }`}>
          {msg.kind === "ok" ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          <span>{msg.text}</span>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="font-mono text-xs text-slate-500">Adm No: {s.admission_no}{s.sr_no ? ` · SR: ${s.sr_no}` : ""}</p>
          <h2 className="text-2xl font-heading font-black text-primary mt-1">{s.full_name}</h2>
          <p className="text-xs text-slate-500 mt-1">
            DOB: {s.dob || "—"} · Gender: {s.gender || "—"} · Source: {s.admission_source || "—"} · Attendance/fees/marks are tracked in P4/P5 (not fabricated here).
          </p>
        </div>
        <span className={`self-start px-3 py-1 rounded-full text-xs font-bold uppercase ${
          s.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
        }`}>{s.status}</span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Placement History */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h3 className="text-sm font-black text-primary flex items-center gap-2"><ArrowRightLeft size={16} /> Placement History</h3>
          <div className="space-y-2 text-xs">
            {data.enrolments.map((en) => (
              <div key={en.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50 flex items-center justify-between">
                <div>
                  <p className="font-bold text-slate-800">{yearCode(en.academic_year_id)} · {className(en.class_id)} – {sectionName(en.section_id)} {en.roll_no ? `(Roll ${en.roll_no})` : ""}</p>
                  <p className="text-slate-500">{en.effective_from} → {en.effective_to || "present"}</p>
                  {en.exit_reason && <p className="text-slate-400">{en.exit_reason}</p>}
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white border border-slate-200">{en.status}</span>
              </div>
            ))}
          </div>

          <form onSubmit={changeSection} className="border-t border-slate-100 pt-3 space-y-2">
            <p className="text-[11px] font-bold uppercase text-slate-400">Move Section / Roll (preserves prior roster)</p>
            <div className="grid grid-cols-2 gap-2">
              <select required value={moveForm.class_id} onChange={(e) => setMoveForm({ ...moveForm, class_id: e.target.value, section_id: "" })} className="px-2 py-1.5 text-xs border rounded-lg bg-white">
                <option value="">Class…</option>
                {(meta?.classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <select required value={moveForm.section_id} onChange={(e) => setMoveForm({ ...moveForm, section_id: e.target.value })} className="px-2 py-1.5 text-xs border rounded-lg bg-white">
                <option value="">Section…</option>
                {moveSections.map((sec) => <option key={sec.id} value={sec.id}>{sec.name}</option>)}
              </select>
              <input type="date" required value={moveForm.effective_from} onChange={(e) => setMoveForm({ ...moveForm, effective_from: e.target.value })} className="px-2 py-1.5 text-xs border rounded-lg" />
              <input type="number" min={1} placeholder="Roll (optional)" value={moveForm.roll_no} onChange={(e) => setMoveForm({ ...moveForm, roll_no: e.target.value })} className="px-2 py-1.5 text-xs border rounded-lg" />
            </div>
            <input required placeholder="Reason for section / roll change" value={moveForm.reason} onChange={(e) => setMoveForm({ ...moveForm, reason: e.target.value })} className="w-full px-2 py-1.5 text-xs border rounded-lg" />
            <button type="submit" className="px-3 py-1.5 bg-primary text-white rounded-lg text-xs font-bold">Apply Placement Change</button>
          </form>
        </section>

        {/* Correction & Lifecycle */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <form onSubmit={saveCorrection} className="space-y-2">
            <h3 className="text-sm font-black text-primary">Authorised Identity Correction</h3>
            <input required value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full px-3 py-2 text-xs border rounded-lg" />
            <input required placeholder="Correction reason (required for audit)" value={editReason} onChange={(e) => setEditReason(e.target.value)} className="w-full px-3 py-2 text-xs border rounded-lg" />
            <button type="submit" className="px-3 py-1.5 bg-primary text-white rounded-lg text-xs font-bold">Save Correction</button>
          </form>

          <form onSubmit={applyLifecycle} className="border-t border-slate-100 pt-3 space-y-2">
            <h3 className="text-xs font-black uppercase text-slate-400">Lifecycle Action (Requires AAL2, never hard-deletes)</h3>
            <select value={exitStatus} onChange={(e) => setExitStatus(e.target.value)} className="w-full px-2 py-1.5 text-xs border rounded-lg bg-white">
              <option value="">Choose lifecycle change…</option>
              <option value="withdrawn">Withdraw</option>
              <option value="transferred">Transfer Out</option>
              <option value="graduated">Graduate</option>
              <option value="archived">Archive</option>
              <option value="active">Re-enter (Active)</option>
            </select>
            <input required placeholder="Reason" value={exitReason} onChange={(e) => setExitReason(e.target.value)} className="w-full px-2 py-1.5 text-xs border rounded-lg" />
            <button type="submit" disabled={!exitStatus} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-bold disabled:opacity-40">Apply Status Change</button>
          </form>
        </section>

        {/* Guardians & Private Docs */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-primary flex items-center gap-2"><ShieldCheck size={16} /> Guardian Links</h3>
            <Link href="/staff/registry/guardians" className="text-xs font-bold text-primary underline">Manage Queue</Link>
          </div>
          {data.guardianLinks.length === 0 ? (
            <p className="text-xs text-slate-500">No verified guardian links yet. Unverified contacts never grant access.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {data.guardianLinks.map((gl) => (
                <div key={gl.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                  <p className="font-bold">{gl.guardian?.full_name || "Guardian"} ({gl.relationship})</p>
                  <p className="text-slate-500">Scopes: {gl.scopes.join(", ") || "none"} · {gl.revoked_at ? "REVOKED" : "ACTIVE"}</p>
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-slate-100 pt-3 space-y-2">
            <h3 className="text-sm font-black text-primary flex items-center gap-2"><FileText size={16} /> Private Documents</h3>
            {data.documents.length === 0 ? (
              <p className="text-xs text-slate-500">No private documents registered (stored in private `student-documents` bucket only).</p>
            ) : (
              <ul className="space-y-1 text-xs">
                {data.documents.map((d) => (
                  <li key={d.id} className="flex justify-between border-b border-slate-50 py-1">
                    <span>{d.file_name} ({d.doc_type})</span>
                    <span className="text-slate-400">{Math.round(d.byte_size / 1024)} KB · {d.scan_status}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Timeline */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h3 className="text-sm font-black text-primary flex items-center gap-2"><History size={16} /> Append-Only Timeline</h3>
          <div className="space-y-2 text-xs max-h-72 overflow-y-auto">
            {data.timeline.length === 0 ? (
              <p className="text-slate-500">No lifecycle events visible in your scope.</p>
            ) : (
              data.timeline.map((ev) => (
                <div key={ev.id} className="p-2.5 rounded-lg border border-slate-100">
                  <p className="font-bold text-slate-800">{ev.event_type}</p>
                  <p className="text-slate-500">{ev.reason || "—"}</p>
                  <p className="text-[10px] text-slate-400">{ev.occurred_at}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
