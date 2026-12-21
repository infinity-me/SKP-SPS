"use client";

import { FormEvent, useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";

interface Vacancy {
  id: string;
  title: string;
  department: string;
  employment_type: string;
  description: string;
  qualifications: string | null;
  closes_on: string | null;
}

export default function CareersPage() {
  const [vacancies, setVacancies] = useState<Vacancy[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string>("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [summary, setSummary] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ referenceCode: string; deliveryNote: string } | null>(null);

  useEffect(() => {
    fetch("/api/v1/public/directory?kind=vacancies")
      .then((res) => (res.ok ? (res.json() as Promise<any>) : { items: [] }))
      .then((json) => setVacancies(json.items ?? []))
      .catch(() => setVacancies([]))
      .finally(() => setLoading(false));
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    const res = await fetch("/api/v1/public/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "job_application", vacancyId: selected, applicantName: name, phone, email, summary }),
    });
    const json = await (res.json() as Promise<any>);
    if (!res.ok) setErr(json.message || "Could not submit application.");
    else setReceipt({ referenceCode: json.referenceCode, deliveryNote: json.deliveryNote });
  };

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="font-heading text-3xl font-bold text-[#183451]">Careers &amp; Teaching Vacancies</h1>
          <p className="mt-2 text-slate-600">Current open roles posted by SKP Sainik Public School. Applications are visible strictly to authorized HR staff.</p>
        </div>

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Loading vacancies...</div>
        ) : vacancies.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            There are no open teaching or staff vacancies published right now.
          </div>
        ) : (
          <div className="space-y-4">
            {vacancies.map((v) => (
              <article key={v.id} className="rounded-xl border border-slate-200 bg-white p-6 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-heading text-xl font-bold text-[#183451]">{v.title}</h2>
                    <p className="text-xs text-slate-500">{v.department} · {v.employment_type.replace("_", " ")}{v.closes_on ? ` · Apply by ${v.closes_on}` : ""}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(v.id);
                      setReceipt(null);
                    }}
                    className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-sm font-semibold text-white"
                  >
                    Apply
                  </button>
                </div>
                <p className="text-sm text-slate-700">{v.description}</p>
                {v.qualifications && <p className="text-xs text-slate-600"><strong>Qualifications:</strong> {v.qualifications}</p>}
              </article>
            ))}
          </div>
        )}

        {selected && (
          receipt ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-950 space-y-2">
              <p className="flex items-center gap-2 font-bold"><CheckCircle2 className="h-5 w-5" /> Application submitted</p>
              <p className="text-sm">Reference: <strong className="font-mono">{receipt.referenceCode}</strong></p>
              <p className="text-sm">{receipt.deliveryNote}</p>
            </div>
          ) : (
            <form onSubmit={submit} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <h2 className="font-heading text-lg font-bold text-[#183451]">Submit Application</h2>
              {err && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{err}</p>}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium">Full name *<input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
                <label className="block text-sm font-medium">Phone *<input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
                <label className="block text-sm font-medium sm:col-span-2">Email (optional)<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
                <label className="block text-sm font-medium sm:col-span-2">Experience &amp; qualifications summary *<textarea required rows={4} minLength={10} value={summary} onChange={(e) => setSummary(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-3" /></label>
              </div>
              <button type="submit" className="min-h-[44px] rounded-lg bg-[#183451] px-6 text-sm font-semibold text-white">Send Application</button>
            </form>
          )
        )}
      </div>
    </div>
  );
}
