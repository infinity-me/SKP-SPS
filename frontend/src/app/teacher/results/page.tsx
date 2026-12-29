"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Award, AlertCircle, CheckCircle2, Upload, Eye, Save } from "lucide-react";

interface PaperRow {
  id: string;
  examination_id: string;
  section_id: string;
  component_code: string;
  component_type?: string;
  max_score: number;
  weight: number;
  subjects?: { name?: string };
  sections?: { name?: string; classes?: { name?: string } };
}

interface RosterRow {
  enrolmentId: string;
  studentId: string;
  admissionNo: string;
  fullName: string;
  rollNo: number | null;
  outcome: "missing" | "scored" | "absent" | "exempt";
  score: string; // string preserves blank vs "0" cleanly!
  reason: string;
  revision: number;
}

interface PreviewSummaryRow {
  lineNumber: number;
  admissionNo: string;
  outcome: string;
  score: number | null;
  status: string;
  error?: string;
}

export default function TeacherResultsPage() {
  const [papers, setPapers] = useState<PaperRow[]>([]);
  const [paperId, setPaperId] = useState("");
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [csvSummary, setCsvSummary] = useState<{
    validCount: number;
    invalidCount: number;
    blankCount: number;
    rows: PreviewSummaryRow[];
  } | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const activePaper = useMemo(() => papers.find((p) => p.id === paperId) ?? null, [papers, paperId]);

  const loadPapers = useCallback(async () => {
    setLoading(true);
    const r = await fetch("/api/v1/exams", { credentials: "same-origin", cache: "no-store" });
    const j = (await r.json().catch(() => null)) as { success?: boolean; message?: string; papers?: PaperRow[] } | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || "Unable to load examination papers right now.");
      setLoading(false);
      return;
    }
    const list = j.papers ?? [];
    setPapers(list);
    if (list[0]?.id) setPaperId((prev) => prev || list[0].id);
    setLoading(false);
  }, []);

  const loadRoster = useCallback(async (pid: string) => {
    if (!pid) return;
    setError("");
    setReviewOpen(false);
    setCsvSummary(null);
    const r = await fetch(`/api/v1/exams?paperId=${encodeURIComponent(pid)}`, {
      credentials: "same-origin",
      cache: "no-store",
    });
    const j = (await r.json().catch(() => null)) as {
      success?: boolean;
      message?: string;
      paperRoster?: Array<{
        enrolmentId: string;
        studentId: string;
        admissionNo: string;
        fullName: string;
        rollNo: number | null;
        outcome: string;
        score: number | null;
        reason: string;
        revision: number;
      }>;
    } | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || "Could not load student roster for this paper.");
      return;
    }
    setRoster(
      (j.paperRoster ?? []).map((row) => ({
        enrolmentId: row.enrolmentId,
        studentId: row.studentId,
        admissionNo: row.admissionNo,
        fullName: row.fullName,
        rollNo: row.rollNo,
        outcome: (["missing", "scored", "absent", "exempt"].includes(row.outcome)
          ? row.outcome
          : "missing") as RosterRow["outcome"],
        score: row.outcome === "scored" && row.score !== null ? String(row.score) : "",
        reason: row.reason || "",
        revision: row.revision || 0,
      }))
    );
  }, []);

  useEffect(() => {
    loadPapers();
  }, [loadPapers]);

  useEffect(() => {
    if (paperId) loadRoster(paperId);
  }, [paperId, loadRoster]);

  const maxScore = Number(activePaper?.max_score ?? 100);

  const rowErrors = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of roster) {
      if (row.outcome === "scored") {
        if (row.score.trim() === "") map.set(row.enrolmentId, "Enter a score or mark Missing/Absent/Exempt.");
        else {
          const num = Number(row.score);
          if (!Number.isFinite(num) || num < 0 || num > maxScore) {
            map.set(row.enrolmentId, `Score must be between 0 and ${maxScore}.`);
          }
        }
      }
      if ((row.outcome === "absent" || row.outcome === "exempt") && !row.reason.trim()) {
        // Reason is optional for absent/exempt, recommended for audit clarity
      }
    }
    return map;
  }, [roster, maxScore]);

  const counts = useMemo(() => {
    let scored = 0;
    let zero = 0;
    let absent = 0;
    let exempt = 0;
    let blank = 0;
    for (const r of roster) {
      if (r.outcome === "missing") blank++;
      else if (r.outcome === "absent") absent++;
      else if (r.outcome === "exempt") exempt++;
      else {
        scored++;
        if (r.score.trim() === "0") zero++;
      }
    }
    return { total: roster.length, scored, zero, absent, exempt, blank, invalid: rowErrors.size };
  }, [roster, rowErrors]);

  const updateRow = (enrolmentId: string, patch: Partial<RosterRow>) => {
    setRoster((prev) => prev.map((r) => (r.enrolmentId === enrolmentId ? { ...r, ...patch } : r)));
  };

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
  };

  const previewCsv = async () => {
    if (!paperId || !csvText.trim()) return;
    setError("");
    setMsg("");
    const r = await fetch("/api/v1/exams", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "preview_marks_csv", paperId, csvText }),
    });
    const j = (await r.json().catch(() => null)) as {
      success?: boolean;
      message?: string;
      preview?: {
        rows?: Array<{ lineNumber?: number; admissionNo?: string; outcome?: string; score?: number | null; error?: string; valid?: boolean }>;
        validCount?: number;
        invalidCount?: number;
        blankCount?: number;
      };
    } | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || "Could not preview the CSV file. Check column headings and try again.");
      return;
    }
    const rawRows = j.preview?.rows ?? [];
    const mapped: PreviewSummaryRow[] = rawRows.map((item, idx) => ({
      lineNumber: item.lineNumber ?? idx + 2,
      admissionNo: String(item.admissionNo ?? ""),
      outcome: String(item.outcome ?? "missing"),
      score: item.score ?? null,
      status: item.error ? "Error" : item.outcome === "missing" ? "Blank (Missing)" : "Ready",
      error: item.error,
    }));
    const invalidCount = j.preview?.invalidCount ?? mapped.filter((m) => Boolean(m.error)).length;
    const blankCount = j.preview?.blankCount ?? mapped.filter((m) => !m.error && m.outcome === "missing").length;
    const validCount = j.preview?.validCount ?? mapped.filter((m) => !m.error).length;
    setCsvSummary({ validCount, invalidCount, blankCount, rows: mapped });
    setMsg("CSV checked with zero records saved yet. Review the counts below or apply valid rows to the grid.");
  };

  const applyCsvToGrid = () => {
    if (!csvSummary) return;
    const byAdm = new Map<string, PreviewSummaryRow>();
    for (const row of csvSummary.rows) {
      if (!row.error && row.admissionNo) byAdm.set(row.admissionNo, row);
    }
    setRoster((prev) =>
      prev.map((r) => {
        const hit = byAdm.get(r.admissionNo);
        if (!hit) return r;
        const nextOutcome = (["scored", "absent", "exempt", "missing"].includes(hit.outcome)
          ? hit.outcome
          : "missing") as RosterRow["outcome"];
        return {
          ...r,
          outcome: nextOutcome,
          score: nextOutcome === "scored" && hit.score !== null ? String(hit.score) : "",
        };
      })
    );
    setMsg("Valid CSV rows copied into the editable grid. Save Draft Marks to persist.");
  };

  const saveDraftMarks = async () => {
    if (!paperId || roster.length === 0 || counts.invalid > 0) return;
    setSaving(true);
    setError("");
    setMsg("");
    try {
      const entries = roster.map((r) => ({
        enrolmentId: r.enrolmentId,
        outcome: r.outcome,
        score: r.outcome === "scored" ? Number(r.score) : null,
        reason: r.reason.trim() || undefined,
      }));
      const res = await fetch("/api/v1/exams", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "enter_marks", paperId, entries }),
      });
      const j = (await res.json().catch(() => null)) as { success?: boolean; message?: string; savedCount?: number } | null;
      if (!res.ok || !j?.success) {
        setError(j?.message || "Could not save marks. If this paper was locked, request a correction through your coordinator.");
        return;
      }
      setMsg(`Saved draft marks for ${j.savedCount ?? entries.length} students. Blank entries remain Missing (never zero).`);
      setReviewOpen(false);
      await loadRoster(paperId);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2">
          <Award size={22} aria-hidden="true" /> Marks Entry Grid
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Enter draft marks directly in the roster or preview a CSV file first. Blank cells stay <strong>Missing</strong>, never zero. Final publication requires your Coordinator or Principal with MFA.
        </p>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2 items-start">
          <AlertCircle size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {msg && (
        <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex gap-2 items-start">
          <CheckCircle2 size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
          <span>{msg}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-sm text-slate-600">Loading assigned papers…</div>
      ) : papers.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-600">
          No examination papers are assigned yet. Your Academic Coordinator will configure papers under Exams.
        </div>
      ) : (
        <>
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex-1 max-w-xl">
              <label htmlFor="paper-select" className="block text-xs font-bold uppercase text-slate-500 mb-1.5">
                Select Examination Paper
              </label>
              <select
                id="paper-select"
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium"
                value={paperId}
                onChange={(e) => setPaperId(e.target.value)}
              >
                {papers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sections?.classes?.name} - {p.sections?.name} · {p.subjects?.name} ({p.component_code})
                  </option>
                ))}
              </select>
            </div>
            {activePaper && (
              <div className="flex flex-wrap gap-2 text-xs font-semibold">
                <span className="px-3 py-1.5 rounded-lg bg-slate-100 text-[#183451]">Max marks: {activePaper.max_score}</span>
                <span className="px-3 py-1.5 rounded-lg bg-slate-100 text-[#183451]">Weight: {activePaper.weight}</span>
                <span className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 capitalize">{activePaper.component_type || "Overall"}</span>
              </div>
            )}
          </div>

          {/* Live Counts Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-center">
            {[
              { label: "Students", value: counts.total, cls: "text-[#183451]" },
              { label: "Scored", value: counts.scored, cls: "text-emerald-700" },
              { label: "Zero (0)", value: counts.zero, cls: "text-slate-800" },
              { label: "Absent", value: counts.absent, cls: "text-amber-700" },
              { label: "Exempt", value: counts.exempt, cls: "text-sky-700" },
              { label: "Blank / Invalid", value: `${counts.blank} / ${counts.invalid}`, cls: counts.invalid > 0 ? "text-red-700" : "text-slate-600" },
            ].map((item) => (
              <div key={item.label} className="bg-white rounded-xl border border-slate-200 p-3">
                <p className="text-[11px] font-bold uppercase text-slate-500">{item.label}</p>
                <p className={`text-lg font-black mt-0.5 ${item.cls}`}>{item.value}</p>
              </div>
            ))}
          </div>

          {/* Accessible Editable Marks Grid */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th scope="col" className="px-4 py-3">Roll</th>
                    <th scope="col" className="px-4 py-3">Admission No.</th>
                    <th scope="col" className="px-4 py-3">Student Name</th>
                    <th scope="col" className="px-4 py-3">Status</th>
                    <th scope="col" className="px-4 py-3">Score (0–{maxScore})</th>
                    <th scope="col" className="px-4 py-3">Note / Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {roster.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No active students are enrolled in this paper&apos;s section yet.
                      </td>
                    </tr>
                  ) : (
                    roster.map((row) => {
                      const err = rowErrors.get(row.enrolmentId);
                      return (
                        <tr key={row.enrolmentId} className={err ? "bg-red-50/40" : ""}>
                          <td className="px-4 py-3 font-medium text-slate-600">{row.rollNo ?? "—"}</td>
                          <td className="px-4 py-3 font-mono text-xs text-[#183451]">{row.admissionNo}</td>
                          <td className="px-4 py-3 font-semibold text-[#183451]">
                            {row.fullName}
                            {row.revision > 0 && <span className="ml-2 text-[11px] font-normal text-slate-500">(Rev {row.revision})</span>}
                          </td>
                          <td className="px-4 py-3">
                            <label className="sr-only" htmlFor={`status-${row.enrolmentId}`}>Status for {row.fullName}</label>
                            <select
                              id={`status-${row.enrolmentId}`}
                              value={row.outcome}
                              onChange={(e) => {
                                const next = e.target.value as RosterRow["outcome"];
                                updateRow(row.enrolmentId, { outcome: next, score: next === "scored" ? row.score : "" });
                              }}
                              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                            >
                              <option value="missing">Blank (Missing)</option>
                              <option value="scored">Scored</option>
                              <option value="absent">Absent</option>
                              <option value="exempt">Exempt</option>
                            </select>
                          </td>
                          <td className="px-4 py-3">
                            <label className="sr-only" htmlFor={`score-${row.enrolmentId}`}>Score for {row.fullName}</label>
                            <input
                              id={`score-${row.enrolmentId}`}
                              type="number"
                              inputMode="decimal"
                              step="0.5"
                              min={0}
                              max={maxScore}
                              disabled={row.outcome !== "scored"}
                              value={row.outcome === "scored" ? row.score : ""}
                              placeholder={row.outcome === "scored" ? "0–" + maxScore : row.outcome}
                              onChange={(e) => updateRow(row.enrolmentId, { score: e.target.value })}
                              className="min-h-[40px] w-28 rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-100 disabled:text-slate-400"
                            />
                            {err && <p className="text-[11px] text-red-700 mt-1">{err}</p>}
                          </td>
                          <td className="px-4 py-3">
                            <label className="sr-only" htmlFor={`note-${row.enrolmentId}`}>Reason for {row.fullName}</label>
                            <input
                              id={`note-${row.enrolmentId}`}
                              type="text"
                              value={row.reason}
                              placeholder={row.outcome === "absent" ? "e.g. Medical leave" : "Optional note"}
                              onChange={(e) => updateRow(row.enrolmentId, { reason: e.target.value })}
                              className="min-h-[40px] w-full min-w-[150px] rounded-lg border border-slate-300 px-3 text-xs"
                            />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {roster.length > 0 && (
              <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-600">
                  {counts.invalid > 0
                    ? `Fix ${counts.invalid} row error(s) before saving.`
                    : "Review entries before saving draft marks."}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={counts.invalid > 0}
                    onClick={() => setReviewOpen((v) => !v)}
                    className="min-h-[44px] px-4 rounded-xl border border-[#183451] text-[#183451] bg-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <Eye size={16} aria-hidden="true" /> {reviewOpen ? "Hide Review" : "Review Summary"}
                  </button>
                  <button
                    type="button"
                    disabled={saving || counts.invalid > 0}
                    onClick={saveDraftMarks}
                    className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <Save size={16} aria-hidden="true" /> {saving ? "Saving…" : "Save Draft Marks"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {reviewOpen && (
            <section className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2 text-sm text-amber-950">
              <h2 className="font-bold">Ready to save draft marks?</h2>
              <p>
                {counts.scored} scored ({counts.zero} marked as 0), {counts.absent} absent, {counts.exempt} exempt, and {counts.blank} left blank (Missing). Blank records will NOT be converted to zero.
              </p>
            </section>
          )}

          {/* Optional CSV Upload & Human-Readable Preview Table (Zero Raw JSON!) */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-[#183451] flex items-center gap-2 text-base">
              <Upload size={18} aria-hidden="true" /> Import Marks from CSV (Preview Only)
            </h2>
            <p className="text-xs text-slate-600">
              Leading zeros in admission numbers (such as 00123) are preserved. Preview writes nothing to the database.
            </p>
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label="Choose marks CSV file"
              onChange={(e) => handleFileUpload(e.target.files?.[0] ?? null)}
              className="block text-xs text-slate-600"
            />
            <textarea
              className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs"
              rows={4}
              aria-label="Paste marks CSV text"
              placeholder={"admission_no,outcome,score,reason\n00123,scored,40,\n00124,absent,,Medical"}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={previewCsv} className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-semibold">
                Check CSV File
              </button>
              {csvSummary && csvSummary.validCount > 0 && (
                <button type="button" onClick={applyCsvToGrid} className="min-h-[44px] px-5 rounded-xl border border-[#183451] text-[#183451] text-sm font-semibold">
                  Apply Valid Rows to Grid
                </button>
              )}
            </div>

            {csvSummary && (
              <div className="space-y-2 pt-2">
                <p className="text-xs font-semibold text-slate-700">
                  Checked results: <span className="text-emerald-700">{csvSummary.validCount} valid</span> · <span className="text-slate-600">{csvSummary.blankCount} blank</span> · <span className="text-red-700">{csvSummary.invalidCount} with errors</span>
                </p>
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Line</th>
                        <th className="px-3 py-2">Admission No.</th>
                        <th className="px-3 py-2">Outcome</th>
                        <th className="px-3 py-2">Score</th>
                        <th className="px-3 py-2">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {csvSummary.rows.map((r, i) => (
                        <tr key={`${r.lineNumber}-${i}`} className={r.error ? "bg-red-50/60" : ""}>
                          <td className="px-3 py-2">{r.lineNumber}</td>
                          <td className="px-3 py-2 font-mono">{r.admissionNo}</td>
                          <td className="px-3 py-2 capitalize">{r.outcome}</td>
                          <td className="px-3 py-2">{r.score ?? "—"}</td>
                          <td className="px-3 py-2">{r.error || r.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
