"use client";

import { FormEvent, useState } from "react";
import { CheckCircle2 } from "lucide-react";

export default function AlumniPage() {
  const [fullName, setFullName] = useState("");
  const [graduationYear, setGraduationYear] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [currentCity, setCurrentCity] = useState("");
  const [occupation, setOccupation] = useState("");
  const [consent, setConsent] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const res = await fetch("/api/v1/public/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "alumni",
        fullName,
        graduationYear: Number(graduationYear),
        phone,
        email,
        currentCity,
        occupation,
        consentPublicListing: consent,
      }),
    });
    const json = await (res.json() as Promise<any>);
    if (!res.ok) setErr(json.message || "Could not submit registration.");
    else {
      setMsg(json.message);
      setFullName("");
      setGraduationYear("");
      setPhone("");
      setEmail("");
      setCurrentCity("");
      setOccupation("");
      setConsent(false);
    }
  };

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-8 space-y-5">
        <h1 className="font-heading text-3xl font-bold text-[#183451]">Alumni Network</h1>
        <p className="text-sm text-slate-600">
          Former students may register here. Your details remain private unless you explicitly agree
          to public listing and the school office approves it.
        </p>
        {err && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{err}</p>}
        {msg && <p className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950"><CheckCircle2 className="h-5 w-5" /> {msg}</p>}
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium">Full name *<input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
            <label className="block text-sm font-medium">Batch / passing year *<input required type="number" min={1950} max={2100} value={graduationYear} onChange={(e) => setGraduationYear(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
            <label className="block text-sm font-medium">Phone (optional)<input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
            <label className="block text-sm font-medium">Email (optional)<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
            <label className="block text-sm font-medium">Current city<input value={currentCity} onChange={(e) => setCurrentCity(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
            <label className="block text-sm font-medium">Work / higher studies<input value={occupation} onChange={(e) => setOccupation(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
          </div>
          <label className="flex items-start gap-2.5 text-sm text-slate-700">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
            <span>I consent to my name and batch year being displayed if approved (phone and email are never published).</span>
          </label>
          <button type="submit" className="min-h-[44px] rounded-lg bg-[#183451] px-6 text-sm font-semibold text-white">Register as Alumni</button>
        </form>
      </div>
    </div>
  );
}
