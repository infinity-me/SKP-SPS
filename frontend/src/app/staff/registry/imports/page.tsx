"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Download, Lock, UploadCloud } from "lucide-react";

interface PreviewResponse {
  success: boolean;
  mode: string;
  writesExecuted: number;
  excludedHeaders: string[];
  accounting: { total: number; balanced: boolean; counts: Record<string, number> };
  preview: Array<{
    rowNumber: number;
    terminalLabel: string;
    reason: string;
    admissionNo: string;
    namePreview: string;
    className: string | null;
    section: string | null;
    maskedContact: string | null;
  }>;
}

export default function ImportWorkbenchPage() {
  const [disabledReason, setDisabledReason] = useState<string | null>(null);
  const [batches, setBatches] = useState<Array<{ id: string; source: string; mode: string; status: string; total_rows: number; created_at: string }>>([]);
  const [csvText, setCsvText] = useState("");
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/v1/registry/imports", { credentials: "same-origin", cache: "no-store" })
      .then((r) => r.json())
      .then((raw: unknown) => {
        const json = raw as { success?: boolean; liveImportDisabledReason?: string | null; batches?: Array<{ id: string; source: string; mode: string; status: string; total_rows: number; created_at: string }> } | null;
        if (json?.success) {
          setDisabledReason(json.liveImportDisabledReason ?? null);
          setBatches(json.batches ?? []);
        }
      })
      .catch(() => {});
  }, []);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("CSV exceeds 5 MB workbench limit.");
      return;
    }
    setCsvText(await file.text());
    setPreview(null);
    setError(null);
  }

  async function runDryRun() {
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const res = await fetch("/api/v1/registry/imports", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "dry_run", source: "vidyaone_csv", csvText }),
      });
      const json = (await res.json().catch(() => null)) as (PreviewResponse & { message?: string }) | null;
      if (!res.ok || !json?.success) {
        setError(json?.message || "Dry-run validation failed.");
        return;
      }
      setPreview(json);
    } catch {
      setError("Network error validating CSV.");
    } finally {
      setBusy(false);
    }
  }

  async function downloadTemplate() {
    setError(null);
    try {
      const res = await fetch("/api/v1/registry/imports?download=template", { credentials: "same-origin" });
      if (!res.ok) {
        setError("Unable to download template CSV.");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "skp_registry_import_template.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Network error downloading template.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-amber-900">
        <Lock size={18} className="shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold">Zero-Write Preview Only — Live Import Locked Server-Side</p>
          <p>{disabledReason || "Checking server policy…"} Sensitive columns (Category, Religion, Aadhaar, passwords, tokens) are stripped automatically at parse time. Previewing NEVER imports data.</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-heading font-black text-primary flex items-center gap-2">
            <UploadCloud size={20} /> Migration Import Workbench
          </h2>
          <button
            type="button"
            onClick={downloadTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold hover:bg-slate-50"
          >
            <Download size={14} /> Download Template CSV
          </button>
        </div>

        <input type="file" accept=".csv,text/csv" onChange={handleFile} className="block w-full text-xs text-slate-600" />
        <textarea
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          rows={6}
          placeholder="Paste UTF-8 CSV here (or upload a .csv file above) to run a strict RFC 4180 zero-write dry run…"
          className="w-full px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs"
        />
        <button disabled={busy || !csvText.trim()} onClick={runDryRun} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold disabled:opacity-40">
          {busy ? "Validating…" : "Run Zero-Write Dry Run"}
        </button>

        {error && (
          <div role="alert" className="flex items-center gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
            <AlertCircle size={15} /> {error}
          </div>
        )}

        {preview && (
          <div className="space-y-4 border-t border-slate-100 pt-4">
            <p className="text-xs font-bold text-slate-700">
              Preview only (`writesExecuted = {preview.writesExecuted}`) · Balanced accounting: {preview.accounting.balanced ? "YES" : "NO"} · Total rows: {preview.accounting.total}
              {preview.excludedHeaders.length > 0 && ` · Stripped sensitive columns: ${preview.excludedHeaders.join(", ")}`}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-center text-xs">
              {Object.entries(preview.accounting.counts).map(([label, val]) => (
                <div key={label} className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-base font-black text-primary">{val}</p>
                  <p className="text-[10px] font-bold text-slate-500">{label}</p>
                </div>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">Outcome</th>
                    <th className="px-3 py-2">Admission No</th>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Class/Sec</th>
                    <th className="px-3 py-2">Masked Contact</th>
                    <th className="px-3 py-2">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.preview.map((r) => (
                    <tr key={r.rowNumber}>
                      <td className="px-3 py-1.5">{r.rowNumber}</td>
                      <td className="px-3 py-1.5 font-bold">{r.terminalLabel}</td>
                      <td className="px-3 py-1.5 font-mono">{r.admissionNo}</td>
                      <td className="px-3 py-1.5">{r.namePreview}</td>
                      <td className="px-3 py-1.5">{r.className || "—"} / {r.section || "—"}</td>
                      <td className="px-3 py-1.5 font-mono text-slate-500">{r.maskedContact || "—"}</td>
                      <td className="px-3 py-1.5 text-slate-600">{r.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
        <h3 className="text-sm font-black text-primary">Recorded Migration Batches</h3>
        {batches.length === 0 ? (
          <p className="text-xs text-slate-500">No migration batches recorded on this environment yet.</p>
        ) : (
          <ul className="space-y-1 text-xs">
            {batches.map((b) => (
              <li key={b.id} className="flex justify-between py-1 border-b border-slate-50">
                <span>{b.source} ({b.mode}) — {b.total_rows} rows</span>
                <span className="font-bold">{b.status}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
