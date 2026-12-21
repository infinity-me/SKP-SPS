"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, FileSpreadsheet, Printer } from "lucide-react";

interface ReportRow {
  admission_no: string;
  sr_no?: string | null;
  full_name: string;
  class_name?: string | null;
  section_name?: string | null;
  roll_no?: number | null;
  effective_from?: string | null;
  effective_to?: string | null;
  status: string;
  detail?: string | null;
}

export default function RegistryReportsPage() {
  const [type, setType] = useState("admission_register");
  const [asOf, setAsOf] = useState(() => new Date().toISOString().slice(0, 10));
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/registry/reports?type=${encodeURIComponent(type)}&asOf=${encodeURIComponent(asOf)}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as { success?: boolean; message?: string; items?: ReportRow[] } | null;
      if (!res.ok || !json?.success) {
        setError(json?.message || "Unable to load report.");
        setRows([]);
        return;
      }
      setRows(json.items ?? []);
    } catch {
      setError("Network error loading report.");
    } finally {
      setLoading(false);
    }
  }, [type, asOf]);

  useEffect(() => {
    load();
  }, [load]);

  const exportUrl = `/api/v1/registry/reports?type=${encodeURIComponent(type)}&asOf=${encodeURIComponent(asOf)}&format=csv`;

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-end justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="rep-type" className="block text-[11px] font-bold text-slate-500 mb-1">Report Type</label>
            <select id="rep-type" value={type} onChange={(e) => setType(e.target.value)} className="px-3 py-2 text-xs border rounded-xl bg-white">
              <option value="admission_register">Admission Register</option>
              <option value="class_roster">Class Roster (As-Of Date)</option>
              <option value="withdrawals">Withdrawals & Transfers</option>
              <option value="missing_documents">Missing Documents</option>
              <option value="migration_exceptions">Migration Exceptions</option>
            </select>
          </div>
          <div>
            <label htmlFor="rep-asof" className="block text-[11px] font-bold text-slate-500 mb-1">As-Of Date</label>
            <input id="rep-asof" type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="px-3 py-2 text-xs border rounded-xl" />
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold hover:bg-slate-50">
            <Printer size={14} /> Print A4
          </button>
          <a href={exportUrl} className="inline-flex items-center gap-1.5 px-3 py-2 bg-primary text-white rounded-xl text-xs font-bold hover:opacity-90">
            <Download size={14} /> Export CSV (AAL2)
          </a>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5 print:border-0 print:p-0">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-heading font-black text-primary flex items-center gap-2">
            <FileSpreadsheet size={18} /> {type.replace(/_/g, " ").toUpperCase()} ({asOf})
          </h2>
          <span className="text-xs font-bold text-slate-500">Total: {rows.length}</span>
        </div>

        {error && <p className="text-xs text-red-700 mb-3">{error}</p>}
        {loading ? (
          <p className="text-xs text-slate-500 py-8 text-center">Generating live report…</p>
        ) : rows.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center">No matching records for this report and date.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2">Adm No</th>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Class / Sec</th>
                  <th className="px-3 py-2">Roll</th>
                  <th className="px-3 py-2">From / To</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r, i) => (
                  <tr key={`${r.admission_no}-${i}`}>
                    <td className="px-3 py-1.5 font-mono">{r.admission_no}</td>
                    <td className="px-3 py-1.5 font-bold">{r.full_name || "—"}</td>
                    <td className="px-3 py-1.5">{r.class_name || "—"} {r.section_name ? `– ${r.section_name}` : ""}</td>
                    <td className="px-3 py-1.5">{r.roll_no ?? "—"}</td>
                    <td className="px-3 py-1.5">{r.effective_from || "—"} → {r.effective_to || "—"}</td>
                    <td className="px-3 py-1.5 uppercase font-bold text-[10px]">{r.status}</td>
                    <td className="px-3 py-1.5 text-slate-600">{r.detail || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
