"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, KeyRound, CheckCircle2 } from "lucide-react";

export default function RecoverIdPage() {
  const [category, setCategory] = useState<"student" | "staff">("student");
  const [identifier, setIdentifier] = useState("");
  const [recoveryToken, setRecoveryToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    if (identifier.includes("@")) {
      setError("Enter your Registration Number or Teacher ID, not an email.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/v1/auth/school-id-recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, identifier: identifier.trim(), recoveryToken: recoveryToken.trim(), newPassword }),
      });
      const json = (await res.json().catch(() => null)) as { success?: boolean; message?: string } | null;
      if (!res.ok || !json?.success) {
        setError(json?.message || "Could not reset password. Verify your recovery code at the school office.");
        return;
      }
      setSuccess(json.message || "Password updated. You can now sign in.");
      setRecoveryToken("");
      setNewPassword("");
    } catch {
      setError("Network error. Please retry.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-8 shadow-sm space-y-6">
        <Link href="/login" className="inline-flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-primary">
          <ArrowLeft size={14} /> Back to Sign In
        </Link>
        <div>
          <h1 className="text-2xl font-black text-primary">School ID Password Recovery</h1>
          <p className="text-sm text-slate-600 mt-1">
            Use the one-time recovery code issued in person by the school office (no personal email needed).
          </p>
        </div>
        {error && <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700">{error}</div>}
        {success && (
          <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-700 flex items-center gap-2">
            <CheckCircle2 size={16} /> {success}
          </div>
        )}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(["student", "staff"] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => { setCategory(c); setIdentifier(""); setError(""); }}
                className={`py-2 rounded-xl border text-xs font-bold ${category === c ? "bg-primary text-white border-primary" : "bg-slate-50 border-slate-200 text-slate-700"}`}
              >
                {c === "student" ? "Student" : "Teacher / Staff"}
              </button>
            ))}
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">
              {category === "student" ? "Registration Number / पंजीकरण संख्या" : "Teacher ID / शिक्षक आईडी"}
            </span>
            <input
              type="text"
              required
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">One-Time Office Recovery Code</span>
            <input
              type="text"
              required
              autoComplete="off"
              value={recoveryToken}
              onChange={(e) => setRecoveryToken(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">New Password (min 10 chars)</span>
            <input
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 bg-primary text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <KeyRound size={16} /> {busy ? "Updating..." : "Reset Password"}
          </button>
        </form>
      </div>
    </div>
  );
}
