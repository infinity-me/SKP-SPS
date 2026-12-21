"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { History, ShieldAlert, RefreshCw } from "lucide-react";

interface AuditRow {
  id: string;
  actor_display_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  reason: string | null;
  redacted_diff: Record<string, unknown> | null;
  occurred_at: string;
}

export default function AdminAuditPage() {
  const [items, setItems] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/audit?limit=50", { credentials: "same-origin", cache: "no-store" });
      const j = (await res.json().catch(() => null)) as { success?: boolean; code?: string; message?: string; items?: AuditRow[] } | null;
      if (!res.ok || !j?.success) {
        setError({ code: j?.code, message: j?.message || "Unable to load audit trail." });
        return;
      }
      setItems(j.items ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading append-only audit log…</div>;
  if (error) {
    return (
      <div className="max-w-2xl bg-white p-8 rounded-2xl border border-slate-100 shadow-sm space-y-4">
        <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
          <ShieldAlert size={20} className="shrink-0 mt-0.5" />
          <p>{error.message}</p>
        </div>
        {error.code === "MFA_AAL2_REQUIRED" && (
          <Link href="/auth/mfa?next=/admin/audit" className="inline-flex px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-bold">
            Complete Authenticator Verification
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-16">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-heading font-black text-primary tracking-tight flex items-center gap-2">
            <History size={24} className="text-gold-500" /> Audit History
          </h1>
          <p className="text-sm text-slate-500">Append-only redacted records from <code>app_private.audit_events</code> (AAL2 required).</p>
        </div>
        <button onClick={load} className="inline-flex items-center gap-2 px-4 py-2 border border-slate-200 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-50">
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {items.length === 0 ? (
        <div className="bg-white p-8 rounded-2xl border border-slate-100 text-sm text-slate-500">
          No audit events recorded for this school yet. Administrative edits to institution settings, sessions, classes, sections, subjects, and flags append automatically.
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider">
              <tr>
                <th className="p-3">Time (IST)</th>
                <th className="p-3">Action</th>
                <th className="p-3">Actor</th>
                <th className="p-3">Entity</th>
                <th className="p-3">Details (Redacted)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((row) => (
                <tr key={row.id}>
                  <td className="p-3 whitespace-nowrap font-mono">{new Date(row.occurred_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                  <td className="p-3 font-mono font-bold text-primary">{row.action}</td>
                  <td className="p-3">{row.actor_display_name || "System"}</td>
                  <td className="p-3 font-mono">{row.entity_type}</td>
                  <td className="p-3 font-mono text-slate-500">{row.redacted_diff ? JSON.stringify(row.redacted_diff) : row.reason || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
