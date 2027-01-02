"use client";

import { useCallback, useEffect, useState } from "react";
import { Save } from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import {
  ConfirmDialog,
  ErrorSummary,
  FormField,
  InlineNotice,
  PageHeader,
  StatePanel,
  StatusPill,
} from "@/components/office/OfficePrimitives";
import { formatIndiaDateTime, humanizeApiError } from "@/lib/i18n/school-labels";

interface PublicSettingsForm {
  school_name: string;
  short_name: string;
  domain: string;
  village: string;
  road: string;
  block_city: string;
  district: string;
  state: string;
  pin_code: string;
  country: string;
  phone: string;
  email: string;
  office_hours: string;
  director_name: string;
  principal_name: string;
  affiliation_code: string;
  udise_code: string;
  academic_session: string;
  status: "draft" | "published";
  updated_at?: string | null;
  version?: number;
  draft_payload?: Record<string, string | null> | null;
  draft_updated_at?: string | null;
}

interface Branch {
  id: string;
  code: string;
  name: string;
  is_default: boolean;
  status: string;
}

const EMPTY_FORM: PublicSettingsForm = {
  school_name: "",
  short_name: "",
  domain: "",
  village: "",
  road: "",
  block_city: "",
  district: "",
  state: "",
  pin_code: "",
  country: "India",
  phone: "",
  email: "",
  office_hours: "",
  director_name: "",
  principal_name: "",
  affiliation_code: "",
  udise_code: "",
  academic_session: "",
  status: "draft",
};

const INPUT_CLASS =
  "min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-[15px] text-[#172B40] placeholder:text-[#64748B] focus:border-[#183451]";

export default function AdminInstitutionPage() {
  const { locale, t } = useOfficeLocale();
  const [form, setForm] = useState<PublicSettingsForm>(EMPTY_FORM);
  const [initialStatus, setInitialStatus] = useState<"draft" | "published">("draft");
  const [version, setVersion] = useState<number | undefined>(undefined);
  const [hasSeparateDraft, setHasSeparateDraft] = useState(false);
  const [draftUpdatedAt, setDraftUpdatedAt] = useState<string | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errState, setErrState] = useState<{ kind: "mfa" | "denied" | "error"; message: string; ref?: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [versionConflict, setVersionConflict] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Array<{ fieldId: string; message: string }>>([]);
  const [success, setSuccess] = useState("");
  const [pendingAction, setPendingAction] = useState<"publish" | "unpublish" | "discard_draft" | null>(null);
  const [dirty, setDirty] = useState(false);

  const hydrateFromRow = useCallback((p: Partial<PublicSettingsForm>) => {
    const st = p.status === "published" ? "published" : "draft";
    const draft =
      st === "published" && p.draft_payload && typeof p.draft_payload === "object" && !Array.isArray(p.draft_payload)
        ? (p.draft_payload as Record<string, string | null>)
        : null;
    const pick = (key: keyof PublicSettingsForm, fallback = "") => {
      if (draft && Object.prototype.hasOwnProperty.call(draft, key)) {
        return draft[key] ?? "";
      }
      const val = p[key];
      return typeof val === "string" ? val : fallback;
    };
    setInitialStatus(st);
    setVersion(typeof p.version === "number" ? p.version : undefined);
    setHasSeparateDraft(Boolean(draft));
    setDraftUpdatedAt(draft ? p.draft_updated_at ?? null : null);
    setForm({
      school_name: pick("school_name"),
      short_name: pick("short_name"),
      domain: pick("domain"),
      village: pick("village"),
      road: pick("road"),
      block_city: pick("block_city"),
      district: pick("district"),
      state: pick("state"),
      pin_code: pick("pin_code"),
      country: pick("country", "India") || "India",
      phone: pick("phone"),
      email: pick("email"),
      office_hours: pick("office_hours"),
      director_name: pick("director_name"),
      principal_name: pick("principal_name"),
      affiliation_code: pick("affiliation_code"),
      udise_code: pick("udise_code"),
      academic_session: pick("academic_session"),
      status: st,
      updated_at: p.updated_at ?? null,
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setErrState(null);
    try {
      const res = await fetch("/api/v1/admin/institution", { credentials: "same-origin", cache: "no-store" });
      const inst = (await res.json().catch(() => null)) as {
        success?: boolean;
        code?: string;
        requestId?: string;
        school?: { name?: string | null } | null;
        publicSettings?: Partial<PublicSettingsForm> | null;
        branches?: Branch[];
      } | null;

      if (res.status === 403 && inst?.code === "MFA_AAL2_REQUIRED") {
        setErrState({ kind: "mfa", message: humanizeApiError("MFA_AAL2_REQUIRED", locale) });
        return;
      }
      if (res.status === 403) {
        setErrState({ kind: "denied", message: humanizeApiError("FORBIDDEN", locale) });
        return;
      }
      if (!res.ok || !inst?.success) {
        setErrState({ kind: "error", message: humanizeApiError(inst?.code, locale), ref: inst?.requestId });
        return;
      }

      const p = inst.publicSettings;
      if (p) {
        hydrateFromRow(p);
      } else if (inst.school?.name) {
        setInitialStatus("draft");
        setVersion(undefined);
        setHasSeparateDraft(false);
        setDraftUpdatedAt(null);
        setForm({ ...EMPTY_FORM, school_name: inst.school.name });
      }
      setBranches(inst.branches ?? []);
      setDirty(false);
    } catch {
      setErrState({ kind: "error", message: humanizeApiError("NETWORK_ERROR", locale) });
    } finally {
      setLoading(false);
    }
  }, [locale, hydrateFromRow]);

  useEffect(() => {
    load();
  }, [load]);

  const updateField = <K extends keyof PublicSettingsForm>(key: K, value: PublicSettingsForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
    setSuccess("");
  };

  const validateClient = () => {
    const errs: Array<{ fieldId: string; message: string }> = [];
    if (form.school_name.trim().length < 2) {
      errs.push({ fieldId: "inst-school_name", message: t("Enter the school name.", "स्कूल का नाम दर्ज करें।") });
    }
    if (form.pin_code.trim() && !/^\d{6}$/.test(form.pin_code.trim())) {
      errs.push({ fieldId: "inst-pin_code", message: t("PIN code must be 6 digits.", "पिन कोड 6 अंकों का होना चाहिए।") });
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      errs.push({ fieldId: "inst-email", message: t("Enter a valid email address.", "सही ईमेल पता दर्ज करें।") });
    }
    if (form.director_name.trim().length > 120) {
      errs.push({ fieldId: "inst-director_name", message: t("Director name must be 120 characters or fewer.", "निदेशक का नाम अधिकतम 120 अक्षरों का होना चाहिए।") });
    }
    if (form.udise_code.trim() && !/^[0-9]{11}$/.test(form.udise_code.trim())) {
      errs.push({
        fieldId: "inst-udise_code",
        message: t(
          "UDISE code must be exactly 11 digits (0–9 only, leading zeroes allowed).",
          "यूडाइस कोड ठीक 11 अंकों (0–9) का होना चाहिए (शुरुआती शून्य मान्य हैं)।"
        ),
      });
    }
    setFieldErrors(errs);
    return errs.length === 0;
  };

  const persist = async (action: "save_draft" | "publish" | "unpublish" | "discard_draft") => {
    setSaving(true);
    setSaveError(null);
    setVersionConflict(false);
    setSuccess("");
    try {
      const targetStatus = action === "publish" ? "published" : "draft";
      const res = await fetch("/api/v1/admin/institution", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          school_name: form.school_name.trim(),
          short_name: form.short_name.trim() || null,
          domain: form.domain.trim() || null,
          village: form.village.trim() || null,
          road: form.road.trim() || null,
          block_city: form.block_city.trim() || null,
          district: form.district.trim() || null,
          state: form.state.trim() || null,
          pin_code: form.pin_code.trim() || null,
          country: form.country.trim() || "India",
          phone: form.phone.trim() || null,
          email: form.email.trim() || null,
          office_hours: form.office_hours.trim() || null,
          director_name: form.director_name.trim() || null,
          principal_name: form.principal_name.trim() || null,
          affiliation_code: form.affiliation_code.trim() || null,
          udise_code: form.udise_code.trim() || null,
          academic_session: form.academic_session.trim() || null,
          status: targetStatus,
          action,
          ...(version !== undefined ? { expected_version: version } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        code?: string;
        draftSeparated?: boolean;
        fieldErrors?: Record<string, string>;
        publicSettings?: Partial<PublicSettingsForm>;
      } | null;
      if (!res.ok || !json?.success || !json.publicSettings) {
        if (json?.fieldErrors) {
          setFieldErrors(
            Object.entries(json.fieldErrors).map(([k, v]) => ({
              fieldId: `inst-${k}`,
              message: v,
            }))
          );
        }
        setVersionConflict(res.status === 409 || json?.code === "VERSION_CONFLICT");
        setSaveError(humanizeApiError(json?.code, locale));
        return;
      }
      hydrateFromRow(json.publicSettings);
      setDirty(false);
      setFieldErrors([]);
      if (action === "discard_draft") {
        setSuccess(
          t(
            "Unpublished draft discarded. The live public profile was not changed.",
            "अप्रकाशित ड्राफ़्ट हटा दिया गया। लाइव सार्वजनिक विवरण में कोई बदलाव नहीं हुआ।"
          )
        );
      } else if (action === "publish") {
        setSuccess(
          t(
            "School profile saved and published on the public website. Cached API replies refresh within 5 minutes.",
            "स्कूल विवरण सहेजा गया और सार्वजनिक वेबसाइट पर प्रकाशित हुआ। कैश किए गए API उत्तर 5 मिनट में ताज़ा हो जाते हैं।"
          )
        );
      } else if (action === "unpublish") {
        setSuccess(
          t(
            "School profile moved to draft and hidden from the public website.",
            "स्कूल विवरण ड्राफ़्ट में रखा गया और सार्वजनिक वेबसाइट से छुपा दिया गया।"
          )
        );
      } else if (json.draftSeparated) {
        setSuccess(
          t(
            "Draft saved privately. The live public website still shows the previously published profile until you click Publish changes.",
            "ड्राफ़्ट निजी रूप से सहेजा गया। जब तक आप बदलाव प्रकाशित करें पर क्लिक नहीं करते, सार्वजनिक वेबसाइट पर पहले वाला प्रकाशित विवरण ही दिखेगा।"
          )
        );
      } else {
        setSuccess(
          t(
            "Draft saved. These details remain hidden from the public website until published.",
            "ड्राफ़्ट सहेजा गया। प्रकाशित होने तक यह विवरण वेबसाइट पर सार्वजनिक नहीं होगा।"
          )
        );
      }
    } catch {
      setSaveError(humanizeApiError("NETWORK_ERROR", locale));
    } finally {
      setSaving(false);
      setPendingAction(null);
    }
  };

  const handleSaveDraft = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateClient()) return;
    // Saving draft NEVER publishes live — when already published, it saves to draft_payload!
    persist("save_draft");
  };

  const fieldErrorFor = (id: string) => fieldErrors.find((e) => e.fieldId === id)?.message;

  if (loading) return <StatePanel kind="loading" title={t("Loading school profile…", "स्कूल विवरण लोड हो रहा है…")} />;
  if (errState) {
    return (
      <div className="space-y-4">
        <PageHeader title={t("School profile", "स्कूल विवरण")} backHref="/admin/setup" backLabel={t("School setup", "स्कूल सेटअप")} />
        <StatePanel kind={errState.kind} message={errState.message} nextPath="/admin/institution" supportRef={errState.ref} onRetry={load} />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title={t("School profile", "स्कूल विवरण")}
        description={t(
          "Keep unconfirmed details blank until verified by the school office. Saving a draft does not publish changes to the website.",
          "जब तक कार्यालय से पुष्टि न हो, अज्ञात जानकारी खाली रखें। ड्राफ़्ट सहेजने से विवरण वेबसाइट पर सार्वजनिक नहीं होता।"
        )}
        backHref="/admin/setup"
        backLabel={t("School setup", "स्कूल सेटअप")}
        action={
          <StatusPill
            tone={initialStatus === "published" ? "good" : "warn"}
            label={
              initialStatus === "published"
                ? t("Visible on public website", "सार्वजनिक वेबसाइट पर दिख रहा है")
                : t("Saved as draft", "ड्राफ़्ट के रूप में सहेजा गया")
            }
          />
        }
      />

      {form.updated_at && (
        <p className="text-[13px] text-[#64748B]">
          {t("Last saved", "अंतिम बार सहेजा गया")}: {formatIndiaDateTime(form.updated_at, locale)}
          {hasSeparateDraft && draftUpdatedAt ? (
            <> · {t("Draft updated", "ड्राफ़्ट अपडेट")}: {formatIndiaDateTime(draftUpdatedAt, locale)}</>
          ) : null}
        </p>
      )}

      {hasSeparateDraft && (
        <InlineNotice tone="warn">
          {t(
            "You have unpublished draft changes saved over the live public profile. Public visitors still see the previously published details until you click Publish changes.",
            "लाइव सार्वजनिक विवरण के ऊपर अप्रकाशित ड्राफ़्ट बदलाव सहेजे गए हैं। बदलाव प्रकाशित करें पर क्लिक करने तक सार्वजनिक वेबसाइट पर पहले वाला विवरण ही दिखेगा।"
          )}
        </InlineNotice>
      )}

      {saveError && (
        <InlineNotice tone="bad">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{saveError}</span>
            {versionConflict && (
              <button
                type="button"
                onClick={() => {
                  setSaveError(null);
                  setVersionConflict(false);
                  void load();
                }}
                className="inline-flex min-h-[36px] items-center rounded-lg border border-red-300 bg-white px-3 text-sm font-semibold text-red-800 hover:bg-red-50"
              >
                {t("Refresh latest", "नवीनतम विवरण लाएँ")}
              </button>
            )}
          </div>
        </InlineNotice>
      )}
      {success && <InlineNotice tone="good">{success}</InlineNotice>}
      <ErrorSummary errors={fieldErrors} />

      <form onSubmit={handleSaveDraft} noValidate className="space-y-6">
        {/* Identity */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <h2 className="text-[20px] font-bold text-[#183451]">{t("School identity", "विद्यालय पहचान")}</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <FormField id="inst-school_name" label={t("School name", "स्कूल का नाम")} required error={fieldErrorFor("inst-school_name")}>
              <input id="inst-school_name" required value={form.school_name} onChange={(e) => updateField("school_name", e.target.value)} className={INPUT_CLASS} />
            </FormField>
            <FormField id="inst-short_name" label={t("Short name", "संक्षिप्त नाम")}>
              <input id="inst-short_name" value={form.short_name} onChange={(e) => updateField("short_name", e.target.value)} className={INPUT_CLASS} />
            </FormField>
            <FormField
              id="inst-director_name"
              label={t("Director name", "निदेशक का नाम")}
              hint={t(
                "Supports honorifics and Devanagari. Leave blank until confirmed.",
                "उपाधि व देवनागरी नाम समर्थित। पुष्टि होने तक खाली रखें।"
              )}
              error={fieldErrorFor("inst-director_name")}
            >
              <div className="flex gap-2">
                <input
                  id="inst-director_name"
                  maxLength={120}
                  value={form.director_name}
                  onChange={(e) => updateField("director_name", e.target.value)}
                  placeholder={t("Leave blank until confirmed", "पुष्टि होने तक खाली रखें")}
                  className={INPUT_CLASS}
                />
                {form.director_name && (
                  <button
                    type="button"
                    onClick={() => updateField("director_name", "")}
                    className="min-h-[44px] shrink-0 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-[#475569] hover:bg-[#F3F6FA]"
                    aria-label={t("Clear director name", "निदेशक का नाम हटाएँ")}
                  >
                    {t("Clear", "हटाएँ")}
                  </button>
                )}
              </div>
            </FormField>
            <FormField id="inst-principal_name" label={t("Principal name", "प्रधानाचार्य का नाम")} hint={t("Leave blank until confirmed.", "पुष्टि होने तक खाली रखें।")}>
              <input id="inst-principal_name" value={form.principal_name} onChange={(e) => updateField("principal_name", e.target.value)} className={INPUT_CLASS} />
            </FormField>
            <FormField id="inst-affiliation_code" label={t("Board affiliation / recognition", "बोर्ड संबद्धता / मान्यता")} hint={t("Example: Affiliated to UP Board. Leave blank until confirmed.", "उदाहरण: Affiliated to UP Board. पुष्टि होने तक खाली रखें।")}>
              <input id="inst-affiliation_code" value={form.affiliation_code} onChange={(e) => updateField("affiliation_code", e.target.value)} className={INPUT_CLASS} />
            </FormField>
            <FormField
              id="inst-udise_code"
              label={t("UDISE code", "यूडाइस कोड")}
              hint={t(
                "Optional 11-digit official code (leading zeroes preserved). Never auto-generated.",
                "वैकल्पिक 11-अंकीय आधिकारिक कोड (शुरुआती शून्य सुरक्षित रहते हैं)। कभी स्वतः नहीं बनता।"
              )}
              error={fieldErrorFor("inst-udise_code")}
            >
              <div className="flex gap-2">
                <input
                  id="inst-udise_code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={11}
                  value={form.udise_code}
                  onChange={(e) => updateField("udise_code", e.target.value)}
                  placeholder={t("Leave blank until confirmed", "पुष्टि होने तक खाली रखें")}
                  className={INPUT_CLASS}
                />
                {form.udise_code && (
                  <button
                    type="button"
                    onClick={() => updateField("udise_code", "")}
                    className="min-h-[44px] shrink-0 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-[#475569] hover:bg-[#F3F6FA]"
                    aria-label={t("Clear UDISE code", "यूडाइस कोड हटाएँ")}
                  >
                    {t("Clear", "हटाएँ")}
                  </button>
                )}
              </div>
            </FormField>
          </div>
        </section>

        {/* Address */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <h2 className="text-[20px] font-bold text-[#183451]">{t("Campus address", "स्कूल पता")}</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <FormField id="inst-village" label={t("Village", "गाँव")}>
              <input id="inst-village" value={form.village} onChange={(e) => updateField("village", e.target.value)} className={INPUT_CLASS} />
            </FormField>
            <FormField id="inst-road" label={t("Road", "मार्ग")}>
              <input id="inst-road" value={form.road} onChange={(e) => updateField("road", e.target.value)} className={INPUT_CLASS} />
            </FormField>
            <FormField id="inst-block_city" label={t("Block or town", "ब्लॉक / शहर")}>
              <input id="inst-block_city" value={form.block_city} onChange={(e) => updateField("block_city", e.target.value)} className={INPUT_CLASS} />
            </FormField>
            <FormField id="inst-district" label={t("District", "ज़िला")}>
              <input id="inst-district" value={form.district} onChange={(e) => updateField("district", e.target.value)} className={INPUT_CLASS} />
            </FormField>
            <FormField id="inst-state" label={t("State", "राज्य")}>
              <input id="inst-state" value={form.state} onChange={(e) => updateField("state", e.target.value)} className={INPUT_CLASS} />
            </FormField>
            <FormField id="inst-pin_code" label={t("PIN code", "पिन कोड")} error={fieldErrorFor("inst-pin_code")}>
              <input id="inst-pin_code" inputMode="numeric" maxLength={6} value={form.pin_code} onChange={(e) => updateField("pin_code", e.target.value)} className={INPUT_CLASS} />
            </FormField>
          </div>
        </section>

        {/* Contact */}
        <section id="contact" className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <h2 className="text-[20px] font-bold text-[#183451]">{t("Official contact details", "आधिकारिक संपर्क विवरण")}</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <FormField id="inst-phone" label={t("Phone number", "फ़ोन नंबर")}>
              <input id="inst-phone" value={form.phone} onChange={(e) => updateField("phone", e.target.value)} placeholder={t("Leave blank until confirmed", "पुष्टि होने तक खाली रखें")} className={INPUT_CLASS} />
            </FormField>
            <FormField id="inst-email" label={t("Official email", "आधिकारिक ईमेल")} error={fieldErrorFor("inst-email")}>
              <input id="inst-email" type="email" value={form.email} onChange={(e) => updateField("email", e.target.value)} placeholder={t("Leave blank until confirmed", "पुष्टि होने तक खाली रखें")} className={INPUT_CLASS} />
            </FormField>
            <FormField id="inst-office_hours" label={t("Office hours", "कार्यालय समय")}>
              <input id="inst-office_hours" value={form.office_hours} onChange={(e) => updateField("office_hours", e.target.value)} placeholder={t("Leave blank until confirmed", "पुष्टि होने तक खाली रखें")} className={INPUT_CLASS} />
            </FormField>
            <FormField id="inst-domain" label={t("Website address", "वेबसाइट पता")}>
              <input id="inst-domain" value={form.domain} onChange={(e) => updateField("domain", e.target.value)} className={INPUT_CLASS} />
            </FormField>
          </div>
        </section>

        {/* Separate Saving from Publishing */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[14px] text-[#475569]">
            {dirty
              ? t("You have unsaved changes.", "आपके कुछ बदलाव अभी सहेजे नहीं गए हैं।")
              : t("All changes saved.", "सभी बदलाव सहेजे गए हैं।")}
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#183451] px-5 py-2.5 text-[15px] font-semibold text-white hover:bg-[#12273d] disabled:opacity-50"
            >
              <Save size={16} aria-hidden="true" />
              {saving ? t("Saving…", "सहेजा जा रहा है…") : t("Save draft", "ड्राफ़्ट सहेजें")}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                if (!validateClient()) return;
                setPendingAction("publish");
              }}
              className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-[15px] font-semibold text-[#183451] hover:bg-[#F3F6FA] disabled:opacity-50"
            >
              {initialStatus === "published"
                ? t("Publish changes", "बदलाव प्रकाशित करें")
                : t("Publish to public website", "सार्वजनिक वेबसाइट पर प्रकाशित करें")}
            </button>
            {hasSeparateDraft && (
              <button
                type="button"
                disabled={saving}
                onClick={() => setPendingAction("discard_draft")}
                className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-[15px] font-semibold text-[#475569] hover:bg-[#F3F6FA] disabled:opacity-50"
              >
                {t("Discard draft", "ड्राफ़्ट हटाएँ")}
              </button>
            )}
            {initialStatus === "published" && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  if (!validateClient()) return;
                  setPendingAction("unpublish");
                }}
                className="inline-flex min-h-[44px] items-center rounded-xl border border-red-200 bg-white px-5 py-2.5 text-[15px] font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                {t("Hide from public website", "सार्वजनिक वेबसाइट से छुपाएँ")}
              </button>
            )}
          </div>
        </div>
      </form>

      {/* Branches list */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
        <h2 className="text-[20px] font-bold text-[#183451]">{t("School campuses", "स्कूल शाखाएँ")}</h2>
        {branches.length === 0 ? (
          <p className="text-[14px] text-[#475569]">{t("No campus recorded yet.", "अभी कोई शाखा दर्ज नहीं है।")}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {branches.map((b) => (
              <li key={b.id} className="py-3 flex items-center justify-between gap-3">
                <span className="text-[15px] font-semibold text-[#172B40]">{b.name}</span>
                <StatusPill tone="good" label={b.is_default ? t("Main campus", "मुख्य शाखा") : t("Active", "सक्रिय")} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={pendingAction !== null}
        title={
          pendingAction === "publish"
            ? t("Publish school details publicly?", "स्कूल विवरण सार्वजनिक रूप से प्रकाशित करें?")
            : pendingAction === "discard_draft"
            ? t("Discard unpublished draft?", "अप्रकाशित ड्राफ़्ट हटाएँ?")
            : t("Hide school details from the public website?", "स्कूल विवरण सार्वजनिक वेबसाइट से छुपाएँ?")
        }
        description={
          pendingAction === "publish"
            ? t(
                "Everyone visiting the school website will be able to see these details. Leave unconfirmed fields blank before publishing.",
                "वेबसाइट पर आने वाले सभी लोग यह जानकारी देख सकेंगे। प्रकाशन से पहले अज्ञात जानकारी खाली रखें।"
              )
            : pendingAction === "discard_draft"
            ? t(
                "Your unpublished draft edits will be removed. The currently published school profile will stay unchanged.",
                "आपके अप्रकाशित ड्राफ़्ट बदलाव हट जाएंगे। वर्तमान में प्रकाशित विवरण सुरक्षित रहेगा।"
              )
            : t(
                "Your saved details will stay safe as a private draft and stop appearing publicly.",
                "आपका सहेजा गया विवरण निजी ड्राफ़्ट के रूप में सुरक्षित रहेगा।"
              )
        }
        confirmLabel={
          pendingAction === "publish"
            ? t("Confirm and publish", "प्रकाशित करें")
            : pendingAction === "discard_draft"
            ? t("Discard draft", "ड्राफ़्ट हटाएँ")
            : t("Move to draft", "ड्राफ़्ट में रखें")
        }
        busy={saving}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => pendingAction && persist(pendingAction)}
      />
    </div>
  );
}
