"use client";

import { useCallback, useEffect, useState } from "react";
import { Award, AlertCircle, CheckCircle2 } from "lucide-react";

interface PaperRow {
  id: string;
  examination_id: string;
  section_id: string;
  component_code: string;
  max_score: number;
  weight: number;
  subjects?: { name?: string };
  sections?: { name?: string; classes?: { name?: string } };
}

export default function TeacherResultsPage() {
  const [papers, setPapers] = useState<PaperRow[]>([]);
  const [paperId, setPaperId] = useState("");
  const [csvText, setCsvText] = useState("");
  const [preview, setPreview] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/v1/exams", { credentials: "same-origin", cache: "no-store" });
    const j = await r.json().catch(() => null) as any;
    if (!r.ok || !j?.success) {
      setError(j?.message || "Unable to load examination papers.");
      return;
    }
    setPapers(j.papers ?? []);
    if (j.papers?.[0]?.id) setPaperId((p) => p || j.papers[0].id);
  }, []);

  useEffect(() => { load(); }, [load]);

  const previewCsv = async () => {
    if (!paperId || !csvText.trim()) return;
    setError(""); setMsg("");
    const r = await fetch("/api/v1/exams", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "preview_marks_csv", paperId, csvText }),
    });
    const j = await r.json().catch(() => null) as any;
    if (!r.ok || !j?.success) { setError(j?.message || "CSV preview failed."); return; }
    setPreview(j.preview);
    setMsg("CSV validated (zero changes written yet). Blank marks stay missing, never zero.");
  };

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2"><Award size={22} /> Marks Entry &amp; CSV Preview</h1>
        <p className="text-sm text-slate-600 mt-1">Teachers enter draft marks only. Publication requires Coordinator/Principal review with MFA.</p>
      </div>
      {error && <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2"><AlertCircle size={18} />{error}</div>}
      {msg && <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex gap-2"><CheckCircle2 size={18} />{msg}</div>}

      {papers.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-600">
          No exam papers are configured yet. Your Academic Coordinator will schedule them in Exams.
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <select className="min-h-[44px] w-full max-w-lg rounded-xl border border-slate-300 bg-white px-3 text-sm" value={paperId} onChange={(e) => setPaperId(e.target.value)}>
            {papers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sections?.classes?.name} - {p.sections?.name} · {p.subjects?.name} ({p.component_code}, max {p.max_score}, wt {p.weight})
              </option>
            ))}
          </select>
          <textarea
            className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs"
            rows={5}
            placeholder={"admission_no,outcome,score,reason\n00123,scored,40,\n00124,absent,,Medical"}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
          />
          <button type="button" onClick={previewCsv} className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold">
            Preview Marks CSV
          </button>
          {preview && (
            <pre className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs overflow-x-auto">{JSON.stringify(preview, null, 2)}</pre>
          )}
        </div>
      )}
    </div>
  );
}
