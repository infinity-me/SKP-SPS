"use client";

import { useCallback, useEffect, useState } from "react";

interface LoginIdItem {
  id: string;
  profile_id: string;
  category: "student" | "staff";
  identifier_raw: string;
  source_kind: string;
  has_personal_email: boolean;
  status: string;
  assigned_at: string;
  profiles?: { display_name?: string; status?: string } | null;
}

export default function AdminLoginIdsPage() {
  const [items, setItems] = useState<LoginIdItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [onceToken, setOnceToken] = useState("");
  const [form, setForm] = useState({
    profileId: "",
    category: "student" as "student" | "staff",
    identifier: "",
    sourceKind: "manual_school_id",
    sourceRecordId: "",
    hasPersonalEmail: false,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const res = await fetch("/api/v1/admin/login-identifiers", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as { items?: LoginIdItem[]; message?: string } | null;
      if (!res.ok) setErr(json?.message || "Could not load school login IDs.");
      else setItems(json?.items ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const assign = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setMsg("");
    setOnceToken("");
    const res = await fetch("/api/v1/admin/login-identifiers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "assign",
        profileId: form.profileId.trim(),
        category: form.category,
        identifier: form.identifier.trim(),
        sourceKind: form.sourceKind,
        sourceRecordId: form.sourceRecordId.trim() || null,
        hasPersonalEmail: form.hasPersonalEmail,
      }),
    });
    const json = (await res.json().catch(() => null)) as { message?: string } | null;
    if (!res.ok) setErr(json?.message || "Assignment failed.");
    else {
      setMsg("School login ID assigned and audited. No role permissions were altered.");
      setForm({ ...form, identifier: "", sourceRecordId: "" });
      await load();
    }
  };

  const issueRecovery = async (identifierId: string) => {
    setErr("");
    setMsg("");
    setOnceToken("");
    const res = await fetch("/api/v1/admin/login-identifiers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "issue_recovery_token", identifierId, expiresInHours: 24 }),
    });
    const json = (await res.json().catch(() => null)) as { recoveryToken?: string; message?: string } | null;
    if (!res.ok || !json?.recoveryToken) setErr(json?.message || "Could not issue recovery code.");
    else {
      setOnceToken(json.recoveryToken);
      setMsg("One-time recovery code created (valid 24 hours). Hand it privately to the verified user.");
    }
  };

  const revoke = async (identifierId: string) => {
    const res = await fetch("/api/v1/admin/login-identifiers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "revoke", identifierId, reason: "Revoked by school administrator" }),
    });
    if (!res.ok) setErr("Could not revoke identifier.");
    else {
      setMsg("Identifier revoked.");
      await load();
    }
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-black text-primary">School Login IDs (Registration Number & Teacher ID)</h1>
        <p className="text-sm text-slate-600">
          Explicitly link verified accounts to school-issued Registration Numbers or Teacher IDs. Assigning an ID never grants teaching or admin roles.
        </p>
      </div>
      {err && <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700">{err}</div>}
      {msg && <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-700">{msg}</div>}
      {onceToken && (
        <div role="alert" className="p-4 bg-amber-50 border border-amber-300 rounded-xl space-y-1">
          <p className="text-xs font-bold text-amber-900">One-Time Office Recovery Code (shown once only):</p>
          <code className="block text-sm font-mono break-all text-slate-900">{onceToken}</code>
        </div>
      )}
      <form onSubmit={assign} className="bg-white border border-slate-200 rounded-2xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
        <label className="space-y-1 text-xs font-bold text-slate-700">
          Category
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as "student" | "staff" })} className="w-full border rounded-lg px-3 py-2 text-sm">
            <option value="student">Student (Registration Number)</option>
            <option value="staff">Staff / Teacher (Teacher ID)</option>
          </select>
        </label>
        <label className="space-y-1 text-xs font-bold text-slate-700">
          Source Mapping
          <select value={form.sourceKind} onChange={(e) => setForm({ ...form, sourceKind: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm">
            <option value="manual_school_id">Manual Verified School ID</option>
            <option value="student_admission_no">Student admission_no</option>
            <option value="student_sr_no">Student sr_no</option>
            <option value="employee_no">Employee employee_no</option>
          </select>
        </label>
        <label className="space-y-1 text-xs font-bold text-slate-700">
          School-Issued ID (preserves leading zeros)
          <input required type="text" value={form.identifier} onChange={(e) => setForm({ ...form, identifier: e.target.value })} placeholder="000123 or TCH-0042" className="w-full border rounded-lg px-3 py-2 text-sm" />
        </label>
        <label className="space-y-1 text-xs font-bold text-slate-700">
          Verified Account Profile ID
          <input required type="text" value={form.profileId} onChange={(e) => setForm({ ...form, profileId: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm font-mono" />
        </label>
        <label className="space-y-1 text-xs font-bold text-slate-700">
          Linked Record ID (optional unless mapped to student/employee)
          <input type="text" value={form.sourceRecordId} onChange={(e) => setForm({ ...form, sourceRecordId: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm font-mono" />
        </label>
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 pt-5">
          <input type="checkbox" checked={form.hasPersonalEmail} onChange={(e) => setForm({ ...form, hasPersonalEmail: e.target.checked })} />
          Account also has a personal recovery email
        </label>
        <div className="md:col-span-2">
          <button type="submit" className="px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-bold">
            Assign Verified Login ID
          </button>
        </div>
      </form>
      <div className="bg-white border border-slate-200 rounded-2xl p-5 overflow-x-auto">
        {loading ? <p className="text-sm text-slate-500">Loading...</p> : items.length === 0 ? <p className="text-sm text-slate-500">No school login IDs assigned yet.</p> : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b">
                <th className="py-2 pr-3">ID</th><th className="py-2 pr-3">Category</th><th className="py-2 pr-3">Source</th><th className="py-2 pr-3">Status</th><th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-b last:border-0">
                  <td className="py-2 pr-3 font-mono font-bold">{item.identifier_raw}</td>
                  <td className="py-2 pr-3">{item.category}</td>
                  <td className="py-2 pr-3">{item.source_kind}</td>
                  <td className="py-2 pr-3">{item.status}</td>
                  <td className="py-2 flex gap-2">
                    {item.status === "active" && (
                      <>
                        <button type="button" onClick={() => void issueRecovery(item.id)} className="text-xs font-bold text-amber-700 hover:underline">Issue recovery code</button>
                        <button type="button" onClick={() => void revoke(item.id)} className="text-xs font-bold text-red-700 hover:underline">Revoke</button>
                      </>
                    )}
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
