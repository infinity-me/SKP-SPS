"use client";

import { FormEvent, useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { usePublicLocale } from "@/context/PublicLocaleContext";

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
  const { locale } = usePublicLocale();
  const hi = locale === "hi";
  const [vacancies, setVacancies] = useState<Vacancy[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState(false);
  const [selected, setSelected] = useState<string>("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [summary, setSummary] = useState("");
  const [resume, setResume] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ referenceCode: string; deliveryNote: string; hasResume?: boolean } | null>(null);

  const load = () => {
    setLoading(true);
    setLoadErr(false);
    fetch("/api/v1/public/directory?kind=vacancies")
      .then((res) => (res.ok ? (res.json() as Promise<{ items?: Vacancy[] }>) : Promise.reject(new Error("failed"))))
      .then((json) => setVacancies(json.items ?? []))
      .catch(() => {
        setVacancies([]);
        setLoadErr(true);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("vacancyId", selected);
      fd.append("applicantName", name);
      fd.append("phone", phone);
      fd.append("email", email);
      fd.append("summary", summary);
      if (resume) fd.append("resume", resume);
      const res = await fetch("/api/v1/public/job-resume", { method: "POST", body: fd });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        referenceCode?: string;
        deliveryNote?: string;
        hasResume?: boolean;
      };
      if (!res.ok) setErr(json.message || (hi ? "आवेदन जमा नहीं हो सका।" : "Could not submit application."));
      else {
        setReceipt({
          referenceCode: json.referenceCode || "",
          deliveryNote: json.deliveryNote || "",
          hasResume: Boolean(json.hasResume),
        });
        setResume(null);
      }
    } catch {
      setErr(hi ? "नेटवर्क त्रुटि। कृपया पुनः प्रयास करें।" : "Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="font-heading text-3xl font-bold text-[#183451]">{hi ? "करियर व शिक्षण रिक्तियाँ" : "Careers & Teaching Vacancies"}</h1>
          <p className="mt-2 text-slate-600">
            {hi
              ? "एसकेपी सैनिक पब्लिक स्कूल में वर्तमान रिक्तियाँ। आवेदन व बायोडाटा केवल अधिकृत HR स्टाफ के लिए गोपनीय हैं।"
              : "Current open roles posted by SKP Sainik Public School. Applications and résumés are visible strictly to authorized HR staff."}
          </p>
        </div>

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">{hi ? "रिक्तियाँ लोड हो रही हैं..." : "Loading vacancies..."}</div>
        ) : loadErr ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
            {hi ? "रिक्तियाँ लोड नहीं हो सकीं।" : "Could not load vacancies right now."}
            <button type="button" onClick={load} className="ml-3 font-semibold underline">{hi ? "पुनः प्रयास" : "Retry"}</button>
          </div>
        ) : vacancies.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            {hi ? "वर्तमान में कोई खुली रिक्ति प्रकाशित नहीं है।" : "There are no open teaching or staff vacancies published right now."}
          </div>
        ) : (
          <div className="space-y-4">
            {vacancies.map((v) => (
              <article key={v.id} className="rounded-xl border border-slate-200 bg-white p-6 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-heading text-xl font-bold text-[#183451]">{v.title}</h2>
                    <p className="text-xs text-slate-500">{v.department} · {v.employment_type.replace("_", " ")}{v.closes_on ? ` · ${hi ? "अंतिम तिथि" : "Apply by"} ${v.closes_on}` : ""}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(v.id);
                      setReceipt(null);
                      setErr(null);
                    }}
                    className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-sm font-semibold text-white"
                  >
                    {hi ? "आवेदन करें" : "Apply"}
                  </button>
                </div>
                <p className="text-sm text-slate-700">{v.description}</p>
                {v.qualifications && <p className="text-xs text-slate-600"><strong>{hi ? "योग्यता:" : "Qualifications:"}</strong> {v.qualifications}</p>}
              </article>
            ))}
          </div>
        )}

        {selected && (
          receipt ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-950 space-y-2">
              <p className="flex items-center gap-2 font-bold"><CheckCircle2 className="h-5 w-5" /> {hi ? "आवेदन जमा हुआ" : "Application submitted"}</p>
              <p className="text-sm">{hi ? "संदर्भ:" : "Reference:"} <strong className="font-mono">{receipt.referenceCode}</strong></p>
              {receipt.hasResume && <p className="text-xs">{hi ? "आपका बायोडाटा सुरक्षित रूप से निजी संग्रह में सहेजा गया।" : "Your résumé was stored privately for HR review."}</p>}
              <p className="text-sm">{receipt.deliveryNote}</p>
            </div>
          ) : (
            <form onSubmit={submit} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <h2 className="font-heading text-lg font-bold text-[#183451]">{hi ? "आवेदन भेजें" : "Submit Application"}</h2>
              {err && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{err}</p>}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium">{hi ? "पूरा नाम *" : "Full name *"}<input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
                <label className="block text-sm font-medium">{hi ? "फ़ोन *" : "Phone *"}<input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
                <label className="block text-sm font-medium sm:col-span-2">{hi ? "ईमेल (वैकल्पिक)" : "Email (optional)"}<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
                <label className="block text-sm font-medium sm:col-span-2">{hi ? "अनुभव व योग्यता का सारांश *" : "Experience & qualifications summary *"}<textarea required rows={4} minLength={10} value={summary} onChange={(e) => setSummary(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-3" /></label>
                <label className="block text-sm font-medium sm:col-span-2">
                  {hi ? "बायोडाटा संलग्न करें (वैकल्पिक — PDF/JPG/PNG, अधिकतम 5 MB)" : "Attach résumé (optional — PDF, JPG, or PNG, max 5 MB)"}
                  <input type="file" accept=".pdf,image/jpeg,image/png" onChange={(e) => setResume(e.target.files?.[0] ?? null)} className="mt-1 block text-sm" />
                </label>
              </div>
              <button type="submit" disabled={submitting} className="min-h-[44px] rounded-lg bg-[#183451] px-6 text-sm font-semibold text-white disabled:opacity-50">
                {submitting ? (hi ? "भेजा जा रहा है..." : "Submitting...") : hi ? "आवेदन भेजें" : "Send Application"}
              </button>
            </form>
          )
        )}
      </div>
    </div>
  );
}
