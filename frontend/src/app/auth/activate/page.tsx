"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { KeyRound, ArrowLeft } from "lucide-react";
import { broadcastAuthStateChange } from "@/lib/auth/notify-tabs";

export default function ActivateAccountPage() {
  const router = useRouter();
  const [hasSession, setHasSession] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    fetch("/api/v1/me", { credentials: "same-origin", cache: "no-store" })
      .then((res) => setHasSession(res.ok))
      .catch(() => setHasSession(false));
  }, []);

  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password.length < 12) {
      setError("Please choose a password with at least 12 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch("/api/v1/auth/update-password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        dashboardRoute?: string;
        mfa?: { mfaRequired?: boolean; satisfied?: boolean };
      } | null;

      if (!res.ok || !data?.success) {
        setError(data?.message || "Could not update password. Your link may have expired.");
        return;
      }

      broadcastAuthStateChange("password_changed");
      setDone(true);
      if (data.mfa?.mfaRequired && !data.mfa?.satisfied) {
        router.replace("/auth/mfa");
      } else {
        router.replace(data.dashboardRoute || "/dashboard");
      }
    } catch {
      setError("Network error while saving password.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl shadow-sm p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <KeyRound size={20} />
          </div>
          <div>
            <h1 className="text-xl font-heading font-bold text-primary">Activate / Change Password</h1>
            <p className="text-xs text-slate-500">Minimum 12 characters required.</p>
          </div>
        </div>

        {hasSession === null ? (
          <p className="text-sm text-slate-500">Verifying session...</p>
        ) : !hasSession ? (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm space-y-2">
            <p className="font-semibold">Open your one-time invitation link first</p>
            <p>
              No active invitation or recovery session was found. Use the link issued by the
              school office, or request a new recovery link.
            </p>
            <Link href="/auth/forgot-password" className="inline-block font-bold text-primary hover:underline">
              Request recovery link
            </Link>
          </div>
        ) : done ? (
          <p className="text-sm text-emerald-700 font-semibold">Password saved. Redirecting...</p>
        ) : (
          <form onSubmit={handleSetPassword} className="space-y-4">
            {error && (
              <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                {error}
              </div>
            )}
            <div className="space-y-1.5">
              <label htmlFor="new-pw" className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                New Password
              </label>
              <input
                id="new-pw"
                type="password"
                required
                minLength={12}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 px-4 text-sm text-primary"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="confirm-pw" className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                Confirm Password
              </label>
              <input
                id="confirm-pw"
                type="password"
                required
                minLength={12}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 px-4 text-sm text-primary"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 bg-primary text-white rounded-xl font-bold text-sm hover:bg-navy-800 disabled:opacity-50"
            >
              {isLoading ? "Saving..." : "Save Password & Continue"}
            </button>
          </form>
        )}

        <Link href="/login" className="inline-flex items-center gap-2 text-xs font-bold text-primary hover:underline">
          <ArrowLeft size={14} />
          Back to Sign In
        </Link>
      </div>
    </div>
  );
}
