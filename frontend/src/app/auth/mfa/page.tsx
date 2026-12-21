"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ShieldCheck, ArrowLeft } from "lucide-react";
import { isSafeInternalPath } from "@/lib/school";
import { broadcastAuthStateChange } from "@/lib/auth/notify-tabs";

function MfaContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextRaw = searchParams.get("next");
  const safeNext = isSafeInternalPath(nextRaw) ? nextRaw : null;

  const [factorId, setFactorId] = useState<string | null>(null);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [qrUri, setQrUri] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [statusMsg, setStatusMsg] = useState("Checking verification status...");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    fetch("/api/v1/auth/mfa", { credentials: "same-origin", cache: "no-store" })
      .then(async (res) => {
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          success?: boolean;
          message?: string;
          verifiedFactors?: Array<{ id: string }>;
        } | null;

        if (!res.ok || !data?.success) {
          setError(data?.message || "Unable to load MFA status.");
          setStatusMsg("");
          return;
        }

        const existing = data.verifiedFactors?.[0];
        if (existing) {
          setFactorId(existing.id);
          setStatusMsg("Enter the 6-digit code from your authenticator app.");
        } else {
          setStatusMsg("Set up an authenticator app (TOTP) for staff account protection.");
        }
      })
      .catch(() => {
        setError("Unable to load MFA status.");
        setStatusMsg("");
      });
  }, [router]);

  const handleEnroll = async () => {
    setError("");
    setIsLoading(true);
    try {
      const res = await fetch("/api/v1/auth/mfa/enroll", {
        method: "POST",
        credentials: "same-origin",
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        factorId?: string;
        qrCode?: string;
        secret?: string;
      } | null;

      if (!res.ok || !data?.success || !data.factorId) {
        setError(data?.message || "Could not start MFA enrollment.");
        return;
      }
      setFactorId(data.factorId);
      setQrUri(data.qrCode ?? null);
      setTotpSecret(data.secret ?? null);
      setStatusMsg("Scan the QR code (or enter the setup key), then verify a 6-digit code.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!factorId) return;
    setError("");
    setIsLoading(true);
    try {
      const res = await fetch("/api/v1/auth/mfa/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ factorId, code: code.trim() }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        dashboardRoute?: string;
      } | null;

      if (!res.ok || !data?.success) {
        setError(data?.message || "Invalid verification code. Please retry.");
        return;
      }

      broadcastAuthStateChange("mfa");
      router.replace(safeNext || data.dashboardRoute || "/dashboard");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl shadow-sm p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <ShieldCheck size={20} />
          </div>
          <div>
            <h1 className="text-xl font-heading font-bold text-primary">Two-Factor Verification</h1>
            <p className="text-xs text-slate-500">Required for sensitive school staff roles (AAL2).</p>
          </div>
        </div>

        {statusMsg && <p className="text-sm text-slate-600">{statusMsg}</p>}
        {error && (
          <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
            {error}
          </div>
        )}

        {!factorId ? (
          <button
            type="button"
            disabled={isLoading}
            onClick={handleEnroll}
            className="w-full py-3 bg-primary text-white rounded-xl font-bold text-sm hover:bg-navy-800 disabled:opacity-50"
          >
            {isLoading ? "Preparing..." : "Enable Authenticator App"}
          </button>
        ) : (
          <form onSubmit={handleVerify} className="space-y-4">
            {qrUri && (
              <div className="p-4 border border-slate-200 rounded-xl bg-slate-50 text-center space-y-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrUri} alt="TOTP QR code" className="mx-auto w-44 h-44" />
                {totpSecret && (
                  <p className="text-[11px] font-mono break-all text-slate-600">Setup key: {totpSecret}</p>
                )}
              </div>
            )}
            <div className="space-y-1.5">
              <label htmlFor="mfa-code" className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                6-Digit Verification Code
              </label>
              <input
                id="mfa-code"
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="123456"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 px-4 text-center tracking-[0.4em] font-mono text-lg text-primary"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 bg-primary text-white rounded-xl font-bold text-sm hover:bg-navy-800 disabled:opacity-50"
            >
              {isLoading ? "Verifying..." : "Verify & Continue"}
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

export default function MfaPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-white">Loading...</div>}>
      <MfaContent />
    </Suspense>
  );
}
