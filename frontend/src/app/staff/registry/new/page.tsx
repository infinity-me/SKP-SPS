"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import { ErrorSummary, FormField, InlineNotice, PageHeader, StatePanel } from "@/components/office/OfficePrimitives";
import { formatIndiaDate, humanizeApiError } from "@/lib/i18n/school-labels";

interface OverviewMeta {
  academicYears: Array<{ id: string; code: string; starts_on: string; ends_on: string; is_active: boolean }>;
  branches: Array<{ id: string; code: string; name: string }>;
  classes: Array<{ id: string; name: string }>;
  sections: Array<{ id: string; class_id: string; name: string }>;
}

const INPUT_CLASS =
  "min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-[15px] text-[#172B40] placeholder:text-[#64748B] focus:border-[#183451]";

export default function AddStudentPage() {
  const router = useRouter();
  const { locale, t } = useOfficeLocale();
  const [meta, setMeta] = useState<OverviewMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey] = useState(() => `enrol-${crypto.randomUUID()}`);
  const [loadError, setLoadError] = useState<{ kind: "mfa" | "denied" | "error"; message: string; ref?: string } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Array<{ fieldId: string; message: string }>>([]);
  const [duplicateNote, setDuplicateNote] = useState<string | null>(null);
  const [step, setStep] = useState<"form" | "review">("form");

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
      .then(async (r) => {
        const json = (await r.json().catch(() => null)) as (OverviewMeta & { success?: boolean; code?: string; requestId?: string }) | null;
        if (r.status === 403 && json?.code === "MFA_AAL2_REQUIRED") {
          setLoadError({ kind: "mfa", message: humanizeApiError("MFA_AAL2_REQUIRED", locale) });
          return;
        }
        if (r.status === 403) {
          setLoadError({ kind: "denied", message: humanizeApiError("FORBIDDEN", locale) });
          return;
        }
        if (!r.ok || !json?.success) {
          setLoadError({ kind: "error", message: humanizeApiError(json?.code, locale), ref: json?.requestId });
          return;
        }
        setMeta(json);
        // Never silently guess a school year, class, or section!
        if (json.branches?.length === 1) {
          setForm((prev) => ({ ...prev, branch_id: json.branches[0].id }));
        }
      })
      .catch(() => setLoadError({ kind: "error", message: humanizeApiError("NETWORK_ERROR", locale) }))
      .finally(() => setLoading(false));
  }, [locale]);

  const sectionsForClass = (meta?.sections ?? []).filter((s) => s.class_id === form.class_id);
  const selectedYear = meta?.academicYears.find((y) => y.id === form.academic_year_id);
  const selectedClass = meta?.classes.find((c) => c.id === form.class_id);
  const selectedSection = meta?.sections.find((s) => s.id === form.section_id);
  const selectedBranch = meta?.branches.find((b) => b.id === form.branch_id);

  const checkDuplicateAdmNo = async () => {
    const adm = form.admission_no.trim();
    if (!adm) { setDuplicateNote(null); return; }
    try {
      const res = await fetch("/api/v1/registry/students?page=1&pageSize=5", {
        credentials: "same-origin",
        cache: "no-store",
        headers: { "x-registry-search": encodeURIComponent(adm) },
      });
      if (!res.ok) return;
      const j = (await res.json().catch(() => null)) as { items?: Array<{ admission_no: string; full_name: string }> } | null;
      const exact = (j?.items ?? []).find((x) => x.admission_no.trim().toUpperCase() === adm.toUpperCase());
      setDuplicateNote(
        exact
          ? t(
              `A student with admission number ${exact.admission_no} already exists (${exact.full_name}). Check before saving.`,
              `प्रवेश संख्या ${exact.admission_no} से पहले ही छात्र दर्ज है (${exact.full_name})। सहेजने से पहले जाँच लें।`
            )
          : null
      );
    } catch {
      // Non-fatal soft check; server still enforces uniqueness.
    }
  };

  const validate = () => {
    const errs: Array<{ fieldId: string; message: string }> = [];
    if (!form.admission_no.trim()) errs.push({ fieldId: "adm_no", message: t("Enter the admission number.", "प्रवेश संख्या दर्ज करें।") });
    if (!form.full_name.trim()) errs.push({ fieldId: "full_name", message: t("Enter the student's full name.", "छात्र का पूरा नाम दर्ज करें।") });
    if (!form.academic_year_id) errs.push({ fieldId: "yr", message: t("Choose a school year.", "शैक्षणिक वर्ष चुनें।") });
    if (!form.effective_from) errs.push({ fieldId: "eff", message: t("Choose the start date in this class.", "इस कक्षा में प्रारंभ तिथि चुनें।") });
    if (!form.class_id) errs.push({ fieldId: "cls", message: t("Choose a class.", "कक्षा चुनें।") });
    if (!form.section_id) errs.push({ fieldId: "sec", message: t("Choose a section.", "सेक्शन चुनें।") });
    setFieldErrors(errs);
    return errs.length === 0;
  };

  async function handleSave() {
    setSubmitting(true);
    setSubmitError(null);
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
          effective_from: form.effective_from,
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
        code?: string;
        fieldErrors?: Record<string, string>;
        student?: { id: string };
      } | null;

      if (!res.ok || !json?.success || !json.student) {
        if (json?.fieldErrors) {
          const mapId: Record<string, string> = {
            admission_no: "adm_no",
            full_name: "full_name",
            dob: "dob",
            effective_from: "eff",
            section_id: "sec",
            roll_no: "roll",
          };
          setFieldErrors(Object.entries(json.fieldErrors).map(([k, v]) => ({ fieldId: mapId[k] || k, message: v })));
        }
        setSubmitError(humanizeApiError(json?.code, locale));
        setStep("form");
        return;
      }

      router.push(`/staff/registry/${json.student.id}`);
    } catch {
      setSubmitError(humanizeApiError("NETWORK_ERROR", locale));
    } finally {
      setSubmitting(false);
    }
  }

  const errFor = (id: string) => fieldErrors.find((e) => e.fieldId === id)?.message;

  if (loading) return <StatePanel kind="loading" title={t("Loading classes and school years…", "कक्षाएँ और शैक्षणिक वर्ष लोड हो रहे हैं…")} />;
  if (loadError) {
    return (
      <div className="space-y-4">
        <PageHeader title={t("Add student", "नया छात्र जोड़ें")} backHref="/staff/registry" backLabel={t("Students", "छात्र")} />
        <StatePanel kind={loadError.kind} message={loadError.message} nextPath="/staff/registry/new" supportRef={loadError.ref} />
      </div>
    );
  }

  const missingPrereqs =
    !meta || meta.academicYears.length === 0 || meta.classes.length === 0 || meta.sections.length === 0;

  return (
    <div className="max-w-3xl space-y-6 pb-12">
      <PageHeader
        title={t("Add student", "नया छात्र जोड़ें")}
        description={t(
          "No login account or password is created automatically. Admission numbers are kept exactly as entered, including leading zeroes.",
          "कोई लॉगिन खाता या पासवर्ड स्वतः नहीं बनता। प्रवेश संख्या आगे के शून्य सहित ज्यों की त्यों रखी जाती है।"
        )}
        backHref="/staff/registry"
        backLabel={t("Students", "छात्र")}
      />

      {missingPrereqs && (
        <InlineNotice tone="warn" title={t("Finish school year and classes first", "पहले शैक्षणिक वर्ष और कक्षाएँ तय करें")}>
          <p>
            {t(
              "You need at least one school year, one class, and one section before adding a student.",
              "छात्र जोड़ने से पहले कम से कम एक शैक्षणिक वर्ष, एक कक्षा और एक सेक्शन ज़रूरी है।"
            )}
          </p>
          <Link href="/admin/academics?tab=years" className="inline-flex mt-2 font-semibold underline text-[#183451]">
            {t("Open School year & classes", "शैक्षणिक वर्ष व कक्षाएँ खोलें")}
          </Link>
        </InlineNotice>
      )}

      {submitError && <InlineNotice tone="bad">{submitError}</InlineNotice>}
      {duplicateNote && <InlineNotice tone="warn">{duplicateNote}</InlineNotice>}
      <ErrorSummary errors={fieldErrors} />

      {step === "form" ? (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!validate()) return;
            setStep("review");
          }}
          className="space-y-6"
        >
          {/* 1. Student details */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <h2 className="text-[20px] font-bold text-[#183451]">1. {t("Student details", "छात्र का विवरण")}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField id="adm_no" label={t("Admission number", "प्रवेश संख्या")} required hint={t("Example: 00101 (zeroes are preserved)", "उदाहरण: 00101 (शून्य सुरक्षित रहते हैं)")} error={errFor("adm_no")}>
                <input id="adm_no" required value={form.admission_no} onChange={(e) => setForm({ ...form, admission_no: e.target.value })} onBlur={checkDuplicateAdmNo} className={`${INPUT_CLASS} font-mono`} />
              </FormField>
              <FormField id="sr_no" label={t("SR number", "एसआर संख्या")}>
                <input id="sr_no" value={form.sr_no} onChange={(e) => setForm({ ...form, sr_no: e.target.value })} className={`${INPUT_CLASS} font-mono`} />
              </FormField>
              <div className="sm:col-span-2">
                <FormField id="full_name" label={t("Full name", "पूरा नाम")} required error={errFor("full_name")}>
                  <input id="full_name" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className={INPUT_CLASS} />
                </FormField>
              </div>
              <FormField id="dob" label={t("Date of birth", "जन्म तिथि")} error={errFor("dob")}>
                <input id="dob" type="date" value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} className={INPUT_CLASS} />
              </FormField>
              <FormField id="gender" label={t("Gender", "लिंग")}>
                <select id="gender" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} className={INPUT_CLASS}>
                  <option value="">{t("Not specified", "दर्ज नहीं")}</option>
                  <option value="male">{t("Male", "पुरुष")}</option>
                  <option value="female">{t("Female", "महिला")}</option>
                  <option value="other">{t("Other", "अन्य")}</option>
                  <option value="prefer_not_to_say">{t("Prefer not to say", "बताना नहीं चाहते")}</option>
                </select>
              </FormField>
            </div>
          </section>

          {/* 2. Class placement */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <h2 className="text-[20px] font-bold text-[#183451]">2. {t("Class placement", "कक्षा प्रविष्टि")}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {meta && meta.branches.length > 1 && (
                <FormField id="branch" label={t("Campus", "शाखा")} required>
                  <select id="branch" value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: e.target.value })} className={INPUT_CLASS}>
                    <option value="">{t("Choose a campus…", "शाखा चुनें…")}</option>
                    {meta.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </FormField>
              )}
              <FormField id="yr" label={t("School year", "शैक्षणिक वर्ष")} required error={errFor("yr")}>
                <select
                  id="yr"
                  required
                  value={form.academic_year_id}
                  onChange={(e) => {
                    const yId = e.target.value;
                    const yr = meta?.academicYears.find((y) => y.id === yId);
                    setForm((prev) => ({
                      ...prev,
                      academic_year_id: yId,
                      effective_from: prev.effective_from || yr?.starts_on || "",
                    }));
                  }}
                  className={INPUT_CLASS}
                >
                  <option value="">{t("Choose a school year…", "शैक्षणिक वर्ष चुनें…")}</option>
                  {(meta?.academicYears ?? []).map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
                </select>
              </FormField>
              <FormField id="eff" label={t("Start date in this class", "इस कक्षा में प्रारंभ तिथि")} required error={errFor("eff")}>
                <input id="eff" type="date" required value={form.effective_from} onChange={(e) => setForm({ ...form, effective_from: e.target.value })} className={INPUT_CLASS} />
              </FormField>
              <FormField id="cls" label={t("Class", "कक्षा")} required error={errFor("cls")}>
                <select id="cls" required value={form.class_id} onChange={(e) => setForm({ ...form, class_id: e.target.value, section_id: "" })} className={INPUT_CLASS}>
                  <option value="">{t("Choose a class…", "कक्षा चुनें…")}</option>
                  {(meta?.classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </FormField>
              <FormField id="sec" label={t("Section", "सेक्शन")} required error={errFor("sec")}>
                <select id="sec" required value={form.section_id} onChange={(e) => setForm({ ...form, section_id: e.target.value })} className={INPUT_CLASS}>
                  <option value="">{t("Choose a section…", "सेक्शन चुनें…")}</option>
                  {sectionsForClass.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </FormField>
              <FormField id="roll" label={t("Roll number", "रोल नंबर")} error={errFor("roll")}>
                <input id="roll" type="number" min={1} max={999} value={form.roll_no} onChange={(e) => setForm({ ...form, roll_no: e.target.value })} className={INPUT_CLASS} />
              </FormField>
              <FormField id="src" label={t("Admission type", "प्रवेश प्रकार")}>
                <select id="src" value={form.admission_source} onChange={(e) => setForm({ ...form, admission_source: e.target.value })} className={INPUT_CLASS}>
                  <option value="direct">{t("Direct admission", "सीधा प्रवेश")}</option>
                  <option value="transfer_in">{t("Joined from another school", "दूसरे स्कूल से")}</option>
                  <option value="application">{t("From admission form", "प्रवेश आवेदन से")}</option>
                </select>
              </FormField>
            </div>
          </section>

          {/* 3. Family contact details (NOT app access!) */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="text-[20px] font-bold text-[#183451]">3. {t("Parent or guardian details", "माता-पिता या अभिभावक विवरण")}</h2>
              <p className="text-[14px] text-[#475569]">
                {t(
                  "Saving a contact name or phone number here does not give family app access. Staff must verify the relationship separately.",
                  "यहाँ नाम या फ़ोन नंबर लिखने से परिवार को ऐप पहुँच नहीं मिलती। इसके लिए अलग से सत्यापन आवश्यक है।"
                )}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField id="father" label={t("Father's name", "पिता का नाम")}>
                <input id="father" value={form.father_name_candidate} onChange={(e) => setForm({ ...form, father_name_candidate: e.target.value })} className={INPUT_CLASS} />
              </FormField>
              <FormField id="mother" label={t("Mother's name", "माता का नाम")}>
                <input id="mother" value={form.mother_name_candidate} onChange={(e) => setForm({ ...form, mother_name_candidate: e.target.value })} className={INPUT_CLASS} />
              </FormField>
              <FormField id="gphone" label={t("Family phone number", "परिवार का फ़ोन नंबर")}>
                <input id="gphone" inputMode="tel" value={form.guardian_phone_candidate} onChange={(e) => setForm({ ...form, guardian_phone_candidate: e.target.value })} className={INPUT_CLASS} />
              </FormField>
              <FormField id="pin" label={t("PIN code", "पिन कोड")}>
                <input id="pin" inputMode="numeric" maxLength={6} value={form.pin_code} onChange={(e) => setForm({ ...form, pin_code: e.target.value })} className={INPUT_CLASS} />
              </FormField>
              <div className="sm:col-span-2">
                <FormField id="addr" label={t("Home address", "घर का पता")}>
                  <input id="addr" value={form.address_line} onChange={(e) => setForm({ ...form, address_line: e.target.value })} className={INPUT_CLASS} />
                </FormField>
              </div>
              <FormField id="city" label={t("Village or town", "गाँव या शहर")}>
                <input id="city" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className={INPUT_CLASS} />
              </FormField>
              <FormField id="state" label={t("State", "राज्य")}>
                <input id="state" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className={INPUT_CLASS} />
              </FormField>
            </div>
          </section>

          <div className="flex flex-wrap justify-end gap-3">
            <Link href="/staff/registry" className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-5 text-[15px] font-semibold text-[#183451]">
              {t("Cancel", "रद्द करें")}
            </Link>
            <button type="submit" disabled={missingPrereqs} className="min-h-[44px] rounded-xl bg-[#183451] px-6 text-[15px] font-semibold text-white hover:bg-[#12273d] disabled:opacity-50">
              {t("Review details", "विवरण जाँचें")}
            </button>
          </div>
        </form>
      ) : (
        /* 4. Review step */
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <h2 className="text-[20px] font-bold text-[#183451]">4. {t("Review before saving", "सहेजने से पहले जाँचें")}</h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[15px]">
            <div><dt className="text-[13px] text-[#475569]">{t("Admission number", "प्रवेश संख्या")}</dt><dd className="font-mono font-semibold text-[#172B40]">{form.admission_no}</dd></div>
            <div><dt className="text-[13px] text-[#475569]">{t("Full name", "पूरा नाम")}</dt><dd className="font-semibold text-[#172B40]">{form.full_name}</dd></div>
            <div><dt className="text-[13px] text-[#475569]">{t("School year", "शैक्षणिक वर्ष")}</dt><dd className="text-[#172B40]">{selectedYear?.code || "—"}</dd></div>
            <div><dt className="text-[13px] text-[#475569]">{t("Class and section", "कक्षा व सेक्शन")}</dt><dd className="text-[#172B40]">{selectedClass?.name || "—"} – {selectedSection?.name || "—"}{form.roll_no ? ` (${t("Roll", "रोल")} ${form.roll_no})` : ""}</dd></div>
            <div><dt className="text-[13px] text-[#475569]">{t("Start date", "प्रारंभ तिथि")}</dt><dd className="text-[#172B40]">{formatIndiaDate(form.effective_from, locale)}</dd></div>
            {selectedBranch && <div><dt className="text-[13px] text-[#475569]">{t("Campus", "शाखा")}</dt><dd className="text-[#172B40]">{selectedBranch.name}</dd></div>}
            <div><dt className="text-[13px] text-[#475569]">{t("Date of birth", "जन्म तिथि")}</dt><dd className="text-[#172B40]">{formatIndiaDate(form.dob, locale)}</dd></div>
            <div><dt className="text-[13px] text-[#475569]">{t("Family contact entered", "दर्ज पारिवारिक संपर्क")}</dt><dd className="text-[#172B40]">{form.father_name_candidate || form.mother_name_candidate || "—"} <span className="text-[13px] text-[#475569]">({t("no app access yet", "अभी ऐप पहुँच नहीं")})</span></dd></div>
          </dl>
          <div className="flex flex-wrap justify-end gap-3 pt-2">
            <button type="button" disabled={submitting} onClick={() => setStep("form")} className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-5 text-[15px] font-semibold text-[#183451]">
              {t("Back to edit", "सुधारने के लिए वापस")}
            </button>
            <button type="button" disabled={submitting} onClick={handleSave} className="min-h-[44px] rounded-xl bg-[#183451] px-6 text-[15px] font-semibold text-white hover:bg-[#12273d] disabled:opacity-50">
              {submitting ? t("Saving student…", "छात्र सहेजा जा रहा है…") : t("Save student", "छात्र सहेजें")}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
