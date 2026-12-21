"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, RefreshCw, ShieldCheck } from "lucide-react";

interface GuardianQueueResponse {
  success: boolean;
  message?: string;
  guardians: Array<{
    id: string;
    full_name: string;
    relationship_hint: string | null;
    phone_candidate: string | null;
    email_candidate: string | null;
    verification_status: string;
  }>;
  links: Array<{
    id: string;
    guardian_id: string;
    student_id: string;
    relationship: string;
    scopes: string[];
    starts_at: string;
    ends_at: string | null;
    revoked_at: string | null;
    revoke_reason: string | null;
    student: { admission_no: string; full_name: string } | null;
    guardian: { full_name: string; verification_status: string } | null;
  }>;
}

export default function GuardianReviewPage() {
  const [data, setData] = useState<GuardianQueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [revokeReason, setRevokeReason] = useState("Office verification revoked");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/registry/guardians", { credentials: "same-origin", cache: "no-store" });
      const json = (await res.json().catch(() => null)) as GuardianQueueResponse | null;
      if (!res.ok || !json?.success) {
        setMsg({ kind: "err", text: json?.message || "Unable to load guardian review queue." });
        setData(null);
      } else {
        setData(json);
      }
    } catch {
      setMsg({ kind: "err", text: "Network error loading guardian queue." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function revokeLink(studentId: string, linkId: string) {
    const res = await fetch(`/api/v1/registry/students/${studentId}/guardians`, {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "revoke", link_id: linkId, reason: revokeReason }),
    });
    const json = (await res.json().catch(() => null)) as { success?: boolean; message?: string } | null;
    setMsg({ kind: res.ok && json?.success ? "ok" : "err", text: json?.message || (res.ok ? "Guardian access revoked immediately." : "Revoke failed (AAL2 required).") });
    if (res.ok) load();
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-heading font-black text-primary flex items-center gap-2">
            <ShieldCheck size={20} /> Guardian Verification & Revocation
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Shared phone, email, or surname NEVER grants access. Verification and revocation require TOTP MFA (AAL2) and update `/api/v1/me/children` immediately.
          </p>
        </div>
        <button onClick={load} className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 bg-white rounded-xl text-xs font-bold">
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {msg && (
        <div role="status" className={`flex items-center gap-2 rounded-xl border p-3 text-xs ${
          msg.kind === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-red-50 border-red-200 text-red-800"
        }`}>
          {msg.kind === "ok" ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          <span>{msg.text}</span>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-black text-primary">Active & Historical Guardian Links</h3>
          <input
            aria-label="Revocation reason"
            value={revokeReason}
            onChange={(e) => setRevokeReason(e.target.value)}
            className="text-xs px-3 py-1.5 border border-slate-200 rounded-lg w-64"
            placeholder="Reason for revocation"
          />
        </div>
        {loading ? (
          <p className="text-xs text-slate-500">Loading guardian links…</p>
        ) : !data || data.links.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">No guardian-student links recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-2">Guardian</th>
                  <th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">Scopes</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.links.map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-2 font-bold">{l.guardian?.full_name || "—"} ({l.relationship})</td>
                    <td className="px-3 py-2">{l.student ? `${l.student.full_name} (${l.student.admission_no})` : l.student_id}</td>
                    <td className="px-3 py-2">{l.scopes.join(", ") || "none"}</td>
                    <td className="px-3 py-2">{l.revoked_at ? `REVOKED (${l.revoke_reason || ""})` : `ACTIVE (${l.starts_at} → ${l.ends_at || "open"})`}</td>
                    <td className="px-3 py-2 text-right">
                      {!l.revoked_at && (
                        <button onClick={() => revokeLink(l.student_id, l.id)} className="px-2.5 py-1 border border-red-200 text-red-700 rounded-lg font-bold hover:bg-red-50">
                          Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h3 className="text-sm font-black text-primary">Guardian Candidate Pool (Unverified contacts never grant access)</h3>
        {!data || data.guardians.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">No guardian candidates recorded yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {data.guardians.map((g) => (
              <div key={g.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50">
                <div className="flex justify-between">
                  <span className="font-bold text-slate-800">{g.full_name}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    g.verification_status === "verified" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                  }`}>{g.verification_status}</span>
                </div>
                <p className="text-slate-500 mt-1">{g.relationship_hint || "relationship unverified"} · {g.phone_candidate || "no phone"}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
