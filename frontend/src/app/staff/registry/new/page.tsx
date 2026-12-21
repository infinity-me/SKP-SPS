"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, CheckCircle2, ArrowLeft } from "lucide-react";

interface OverviewMeta {
  academicYears: Array<{ id: string; code: string; starts_on: string; ends_on: string; is_active: boolean }>;
  branches: Array<{ id: string; code: string; name: string }>;
  classes: Array<{ id: string; name: string }>;
  sections: Array<{ id: string; class_id: string; name: string }>;
}

export default function NewStudentEnrolmentPage() {
  const router = useRouter();
  const [meta, setMeta] = useState<OverviewMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey] = useState(() => `enrol-${crypto.randomUUID()}`);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [createdMsg, setCreatedMsg] = useState<string | null>(null);

  const [form, setForm] = useState({
    admission_no: "",
    sr_no: "",
    full_name: "",
    dob: "",
    gender: "",
    admission_date: "",
    admission_source: "direct",
    previous_school: "",
    branch_id: "",
    academic_year_id: "",
    class_id: "",
    section_id: "",
    roll_no: "",
    effective_from: "",
    phone_candidate: "",
    email_candidate: "",
    address_line: "",
    city: "",
    state: "",
    pin_code: "",
    father_name_candidate: "",
    mother_name_candidate: "",
    guardian_phone_candidate: "",
  });

  useEffect(() => {
    fetch("/api/v1/registry/overview", { credentials: "same-origin", cache: "no-store" })
      .then((r) => r.json())
      .then((raw: unknown) => {
        const json = raw as (OverviewMeta & { success?: boolean; message?: string }) | null;
        if (json?.success) {
          setMeta(json);
          const activeYr = (json.academicYears ?? []).find((y) => y.is_active) ?? json.academicYears?.[0];
          setForm((prev) => ({
            ...prev,
            branch_id: json.branches?.[0]?.id || "",
            academic_year_id: activeYr?.id || "",
            effective_from: activeYr?.starts_on || "",
          }));
        } else {
          setError(json?.message || "Unable to load academic configuration.");
        }
      })
      .catch(() => setError("Network error loading academic configuration."))
      .finally(() => setLoading(false));
  }, []);

  const sectionsForClass = (meta?.sections ?? []).filter((s) => s.class_id === form.class_id);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    setCreatedMsg(null);
    try {
      const res = await fetch("/api/v1/registry/students", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          admission_no: form.admission_no,
          sr_no: form.sr_no || null,
          full_name: form.full_name,
          dob: form.dob || null,
          gender: form.gender || null,
          admission_date: form.admission_date || null,
          admission_source: form.admission_source,
          previous_school: form.previous_school || null,
          branch_id: form.branch_id || null,
          academic_year_id: form.academic_year_id,
          class_id: form.class_id,
          section_id: form.section_id,
          roll_no: form.roll_no ? Number.parseInt(form.roll_no, 10) : null,
          effective_from: form.effective_from || undefined,
          phone_candidate: form.phone_candidate || null,
          email_candidate: form.email_candidate || null,
          address_line: form.address_line || null,
          city: form.city || null,
          state: form.state || null,
          pin_code: form.pin_code || null,
          father_name_candidate: form.father_name_candidate || null,
          mother_name_candidate: form.mother_name_candidate || null,
          guardian_phone_candidate: form.guardian_phone_candidate || null,
          idempotency_key: idempotencyKey,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        replayed?: boolean;
        message?: string;
        fieldErrors?: Record<string, string>;
        student?: { id: string; admission_no: string };
      } | null;

      if (!res.ok || !json?.success || !json.student) {
        setError(json?.message || "Could not enrol student.");
        setFieldErrors(json?.fieldErrors ?? {});
        return;
      }

      setCreatedMsg(
        json.replayed
          ? `Idempotent replay opened existing record ${json.student.admission_no}.`
          : `Student ${json.student.admission_no} enrolled without creating an Auth account.`
      );
      router.push(`/staff/registry/${json.student.id}`);
    } catch {
      setError("Network error while saving student. Retry safely — your idempotency key prevents duplicates.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <div className="p-6 text-sm text-slate-500">Loading academic sessions and classes…</div>;

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/staff/registry" className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-primary">
          <ArrowLeft size={14} /> Back to Registry
        </Link>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6">
        <div>
          <h2 className="text-xl font-heading font-black text-primary">Enrol New Student · नया प्रवेश</h2>
          <p className="text-xs text-slate-500 mt-1">
            Creates a permanent student identity and active placement without issuing login credentials or default passwords.
            Category, religion, and Aadhaar are excluded by default.
          </p>
        </div>

        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 text-red-800 p-3 text-xs">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
        {createdMsg && (
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 text-xs">
            <CheckCircle2 size={16} /> <span>{createdMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="adm_no" className="block text-xs font-bold text-slate-700 mb-1">Admission No * (preserves leading zeroes)</label>
              <input id="adm_no" required value={form.admission_no} onChange={(e) => setForm({ ...form, admission_no: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-mono" />
              {fieldErrors.admission_no && <p className="text-[11px] text-red-600 mt-1">{fieldErrors.admission_no}</p>}
            </div>
            <div>
              <label htmlFor="sr_no" className="block text-xs font-bold text-slate-700 mb-1">SR No (optional, separate ID)</label>
              <input id="sr_no" value={form.sr_no} onChange={(e) => setForm({ ...form, sr_no: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-mono" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="full_name" className="block text-xs font-bold text-slate-700 mb-1">Full Name (Unicode / Hindi supported) *</label>
              <input id="full_name" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm" />
              {fieldErrors.full_name && <p className="text-[11px] text-red-600 mt-1">{fieldErrors.full_name}</p>}
            </div>
            <div>
              <label htmlFor="dob" className="block text-xs font-bold text-slate-700 mb-1">Date of Birth (YYYY-MM-DD)</label>
              <input id="dob" type="date" value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm" />
              {fieldErrors.dob && <p className="text-[11px] text-red-600 mt-1">{fieldErrors.dob}</p>}
            </div>
            <div>
              <label htmlFor="gender" className="block text-xs font-bold text-slate-700 mb-1">Gender</label>
              <select id="gender" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm bg-white">
                <option value="">Not specified</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
                <option value="prefer_not_to_say">Prefer not to say</option>
              </select>
            </div>
            <div>
              <label htmlFor="yr" className="block text-xs font-bold text-slate-700 mb-1">Academic Session *</label>
              <select id="yr" required value={form.academic_year_id} onChange={(e) => setForm({ ...form, academic_year_id: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm bg-white">
                <option value="">Select session…</option>
                {(meta?.academicYears ?? []).map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="eff" className="block text-xs font-bold text-slate-700 mb-1">Placement Start Date *</label>
              <input id="eff" type="date" required value={form.effective_from} onChange={(e) => setForm({ ...form, effective_from: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm" />
              {fieldErrors.effective_from && <p className="text-[11px] text-red-600 mt-1">{fieldErrors.effective_from}</p>}
            </div>
            <div>
              <label htmlFor="cls" className="block text-xs font-bold text-slate-700 mb-1">Class *</label>
              <select id="cls" required value={form.class_id} onChange={(e) => setForm({ ...form, class_id: e.target.value, section_id: "" })}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm bg-white">
                <option value="">Select class…</option>
                {(meta?.classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="sec" className="block text-xs font-bold text-slate-700 mb-1">Section *</label>
              <select id="sec" required value={form.section_id} onChange={(e) => setForm({ ...form, section_id: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm bg-white">
                <option value="">Select section…</option>
                {sectionsForClass.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              {fieldErrors.section_id && <p className="text-[11px] text-red-600 mt-1">{fieldErrors.section_id}</p>}
            </div>
            <div>
              <label htmlFor="roll" className="block text-xs font-bold text-slate-700 mb-1">Roll Number (optional)</label>
              <input id="roll" type="number" min={1} value={form.roll_no} onChange={(e) => setForm({ ...form, roll_no: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm" />
              {fieldErrors.roll_no && <p className="text-[11px] text-red-600 mt-1">{fieldErrors.roll_no}</p>}
            </div>
            <div>
              <label htmlFor="src" className="block text-xs font-bold text-slate-700 mb-1">Admission Source</label>
              <select id="src" value={form.admission_source} onChange={(e) => setForm({ ...form, admission_source: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm bg-white">
                <option value="direct">Direct Entry</option>
                <option value="transfer_in">Transfer In</option>
                <option value="application">Approved Application</option>
              </select>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4 space-y-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-400">
              Unverified Family Contact Candidates (Zero automatic app access)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input placeholder="Father Name Candidate" value={form.father_name_candidate} onChange={(e) => setForm({ ...form, father_name_candidate: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-sm" />
              <input placeholder="Mother Name Candidate" value={form.mother_name_candidate} onChange={(e) => setForm({ ...form, mother_name_candidate: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-sm" />
              <input placeholder="Guardian Phone Candidate" value={form.guardian_phone_candidate} onChange={(e) => setForm({ ...form, guardian_phone_candidate: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-sm" />
              <input placeholder="Student Address Line" value={form.address_line} onChange={(e) => setForm({ ...form, address_line: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-sm" />
              <input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-sm" />
              <input placeholder="PIN Code (string)" value={form.pin_code} onChange={(e) => setForm({ ...form, pin_code: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-sm font-mono" />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Link href="/staff/registry" className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600">
              Cancel
            </Link>
            <button
              type="submit"
              disabled={submitting || !form.academic_year_id || !form.class_id || !form.section_id}
              className="px-5 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? "Saving…" : "Enrol Student"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
