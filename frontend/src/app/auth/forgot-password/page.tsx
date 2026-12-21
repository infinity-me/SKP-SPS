"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Mail } from "lucide-react";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      const res = await fetch("/api/v1/auth/forgot-password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const data = (await res.json().catch(() => null)) as { success?: boolean; message?: string } | null;

      if (!res.ok || !data?.success) {
        setError(data?.message || "Password recovery is currently unavailable.");
        return;
      }
      setSubmitted(true);
    } catch {
      setError("Could not process your request right now. Please try again or contact the school office.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl shadow-sm p-8 space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-heading font-black text-primary">Password Recovery</h1>
          <p className="text-sm text-slate-600">Enter your registered email address to request a recovery link.</p>
        </div>

        {submitted ? (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm space-y-2">
            <p className="font-semibold">Request received</p>
            <p>
              If an active account matches that email and outbound email delivery is enabled, a
              one-time recovery link will arrive shortly. Otherwise, please visit the school office
              with valid identification for offline recovery.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                {error}
              </div>
            )}
            <div className="space-y-1.5">
              <label htmlFor="recover-email" className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                Email Address
              </label>
              <div className="relative">
                <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="recover-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 pl-10 pr-4 text-sm text-primary outline-none focus:border-primary/40"
                  placeholder="name@skpsps.in"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 bg-primary text-white rounded-xl font-bold text-sm hover:bg-navy-800 disabled:opacity-50"
            >
              {isLoading ? "Sending..." : "Request Recovery Link"}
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
