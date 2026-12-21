"use client";

import { useEffect, useState } from "react";
import { AlertCircle, ArrowRightLeft, CheckCircle2 } from "lucide-react";

interface OverviewMeta {
  academicYears: Array<{ id: string; code: string }>;
  classes: Array<{ id: string; name: string }>;
  sections: Array<{ id: string; class_id: string; name: string }>;
}

interface PreviewResult {
  dryRun: boolean;
  totalSubmitted: number;
  plannedCount?: number;
  appliedCount?: number;
  skippedIdempotentCount?: number;
  exceptionCount: number;
  exceptions: Array<{ studentId: string; decision: string; reason: string }>;
}

export default function SessionTransitionsPage() {
  const [meta, setMeta] = useState<OverviewMeta | null>(null);
  const [students, setStudents] = useState<Array<{ id: string; admission_no: string; full_name: string }>>([]);
  const [targetYearId, setTargetYearId] = useState("");
  const [targetClassId, setTargetClassId] = useState("");
  const [targetSectionId, setTargetSectionId] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [reason, setReason] = useState("Annual session review");
  const [selected, setSelected] = useState<Record<string, "promote" | "retain" | "transfer_out" | "graduate" | "withdraw">>({});
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [idemKey] = useState(() => `batch-${crypto.randomUUID()}`);

  useEffect(() => {
    Promise.all([
      fetch("/api/v1/registry/overview", { credentials: "same-origin", cache: "no-store" }).then((r) => r.json()),
      fetch("/api/v1/registry/students?status=active&pageSize=100", { credentials: "same-origin", cache: "no-store" }).then((r) => r.json()),
    ])
      .then(([mRaw, sRaw]) => {
        const m = mRaw as (OverviewMeta & { success?: boolean }) | null;
        const s = sRaw as { success?: boolean; items?: Array<{ id: string; admission_no: string; full_name: string }> } | null;
        if (m?.success) setMeta(m);
        if (s?.success) setStudents(s.items ?? []);
      })
      .catch(() => setError("Unable to load active students."));
  }, []);

  async function runTransition(dryRun: boolean) {
    const decisions = Object.entries(selected).map(([student_id, decision]) => ({
      student_id,
      decision,
      target_class_id: decision === "promote" || decision === "retain" ? targetClassId || null : null,
      target_section_id: decision === "promote" || decision === "retain" ? targetSectionId || null : null,
    }));
    if (decisions.length === 0) {
      setError("Select at least one student decision before running.");
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/v1/registry/transitions", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dry_run: dryRun,
          idempotency_key: idemKey,
          effective_from: effectiveFrom,
          target_academic_year_id: targetYearId || null,
          reason,
          decisions,
        }),
      });
      const json = (await res.json().catch(() => null)) as (PreviewResult & { success?: boolean; message?: string }) | null;
      if (!res.ok || !json?.success) {
        setError(json?.message || "Transition request failed.");
        return;
      }
      setResult(json);
    } catch {
      setError("Network error executing session transition.");
    } finally {
      setBusy(false);
    }
  }

  const targetSections = (meta?.sections ?? []).filter((s) => !targetClassId || s.class_id === targetClassId);

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <div>
          <h2 className="text-xl font-heading font-black text-primary flex items-center gap-2">
            <ArrowRightLeft size={20} /> Session Transition · वार्षिक प्रोन्नति
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Preview first (zero writes). Execution requires TOTP MFA (AAL2), preserves every prior enrolment, uses idempotency protection, and never triggers automatic billing or grading changes.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <select value={targetYearId} onChange={(e) => setTargetYearId(e.target.value)} className="px-3 py-2 border rounded-xl bg-white">
            <option value="">Target Session…</option>
            {(meta?.academicYears ?? []).map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
          </select>
          <select value={targetClassId} onChange={(e) => { setTargetClassId(e.target.value); setTargetSectionId(""); }} className="px-3 py-2 border rounded-xl bg-white">
            <option value="">Target Class…</option>
            {(meta?.classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={targetSectionId} onChange={(e) => setTargetSectionId(e.target.value)} className="px-3 py-2 border rounded-xl bg-white">
            <option value="">Target Section…</option>
            {targetSections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input type="date" aria-label="Effective date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className="px-3 py-2 border rounded-xl" />
        </div>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reviewed reason" className="w-full px-3 py-2 text-xs border rounded-xl" />

        {error && (
          <div role="alert" className="flex items-center gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
            <AlertCircle size={15} /> {error}
          </div>
        )}
        {result && (
          <div role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs space-y-1">
            <p className="font-bold flex items-center gap-1.5"><CheckCircle2 size={15} /> {result.dryRun ? "Dry-Run Preview (Zero Writes)" : "Transition Applied"}</p>
            <p>
              Submitted: {result.totalSubmitted} · {result.dryRun ? `Planned: ${result.plannedCount}` : `Applied: ${result.appliedCount} · Replayed/Skipped: ${result.skippedIdempotentCount}`} · Exceptions: {result.exceptionCount}
            </p>
            {result.exceptions.length > 0 && (
              <ul className="list-disc pl-5 text-amber-800">
                {result.exceptions.map((ex, i) => <li key={i}>{ex.studentId}: {ex.reason}</li>)}
              </ul>
            )}
          </div>
        )}

        <div className="flex gap-2">
          <button disabled={busy || !effectiveFrom} onClick={() => runTransition(true)} className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-bold disabled:opacity-40">
            Preview (Zero Writes)
          </button>
          <button disabled={busy || !effectiveFrom} onClick={() => runTransition(false)} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold disabled:opacity-40">
            Execute Reviewed Batch (AAL2)
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {students.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">No active students available for transition yet.</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-[10px] text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Admission No</th>
                <th className="px-4 py-2.5">Student</th>
                <th className="px-4 py-2.5">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {students.map((st) => (
                <tr key={st.id}>
                  <td className="px-4 py-2 font-mono">{st.admission_no}</td>
                  <td className="px-4 py-2 font-bold">{st.full_name}</td>
                  <td className="px-4 py-2">
                    <select
                      aria-label={`Decision for ${st.full_name}`}
                      value={selected[st.id] || ""}
                      onChange={(e) => {
                        const val = e.target.value as "promote" | "retain" | "transfer_out" | "graduate" | "withdraw" | "";
                        setSelected((prev) => {
                          const next = { ...prev };
                          if (!val) delete next[st.id];
                          else next[st.id] = val;
                          return next;
                        });
                      }}
                      className="px-2 py-1 border rounded-lg bg-white"
                    >
                      <option value="">Skip</option>
                      <option value="promote">Promote</option>
                      <option value="retain">Retain</option>
                      <option value="transfer_out">Transfer Out</option>
                      <option value="graduate">Graduate</option>
                      <option value="withdraw">Withdraw</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
