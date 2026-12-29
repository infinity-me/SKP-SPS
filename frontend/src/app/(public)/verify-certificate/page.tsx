"use client";

import { useState } from "react";
import { ShieldCheck, ShieldX } from "lucide-react";

interface VerifyResult {
  valid: boolean;
  status: string;
  certificateType?: string;
  issuedOn?: string;
  revokedOn?: string;
  message: string;
}

export default function VerifyCertificatePage() {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [loading, setLoading] = useState(false);

  async function onCheck(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setResult(null);
    try {
      const r = await fetch(`/api/v1/public/verify-certificate?code=${encodeURIComponent(code.trim())}`, { cache: "no-store" });
      const j = (await r.json().catch(() => null)) as VerifyResult | null;
      setResult(j ?? { valid: false, status: "unavailable", message: "Verification service is temporarily unavailable." });
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#F3F6FA] px-4 py-16">
      <div className="max-w-lg mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-5">
        <div>
          <h1 className="text-2xl font-heading font-black text-[#183451]">Certificate Verification</h1>
          <p className="text-sm text-slate-600 mt-1">
            Enter the verification code printed on the SKP Sainik Public School certificate QR code. Personal student details are never displayed publicly.
          </p>
        </div>
        <form onSubmit={onCheck} className="space-y-3">
          <label className="block text-xs font-semibold text-slate-700">
            Verification code
            <input
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="48-character code"
              className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
            />
          </label>
          <button type="submit" disabled={loading} className="w-full min-h-[44px] rounded-xl bg-[#183451] text-white text-sm font-bold">
            {loading ? "Checking…" : "Verify status"}
          </button>
        </form>
        {result && (
          <div
            role="status"
            className={`rounded-xl border p-4 text-sm flex gap-3 items-start ${
              result.valid ? "bg-emerald-50 border-emerald-200 text-emerald-950" : "bg-red-50 border-red-200 text-red-950"
            }`}
          >
            {result.valid ? <ShieldCheck size={20} className="shrink-0 mt-0.5" /> : <ShieldX size={20} className="shrink-0 mt-0.5" />}
            <div>
              <p className="font-bold">{result.valid ? "Valid certificate" : result.status === "revoked" ? "Revoked certificate" : "Not found"}</p>
              <p className="mt-0.5">{result.message}</p>
              {result.certificateType && <p className="text-xs mt-1">Type: {result.certificateType} · Issued: {result.issuedOn}{result.revokedOn ? ` · Revoked: ${result.revokedOn}` : ""}</p>}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
