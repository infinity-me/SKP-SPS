"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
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
import { formatIndiaDate, humanizeApiError } from "@/lib/i18n/school-labels";
import AcademicSetupPanel from "@/features/academics/AcademicSetupPanel";

interface AcademicYear { id: string; code: string; starts_on: string; ends_on: string; is_active: boolean }
interface SectionItem { id: string; name: string; capacity: number }
interface ClassItem { id: string; code: string; name: string; sort_order: number; sections: SectionItem[] }
interface SubjectItem { id: string; code: string; name: string }

type TabId = "years" | "classes" | "sections" | "subjects";

const INPUT_CLASS =
  "min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-[15px] text-[#172B40] placeholder:text-[#64748B] focus:border-[#183451]";

function suggestCode(name: string): string {
  return name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24);
}

function AcademicsContent() {
  const sp = useSearchParams();
  const { locale, t } = useOfficeLocale();
  const initialTab = (sp.get("tab") as TabId | null);
  const [tab, setTab] = useState<TabId>(
    initialTab && ["years", "classes", "sections", "subjects"].includes(initialTab) ? initialTab : "years"
  );
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errState, setErrState] = useState<{ kind: "mfa" | "denied" | "error"; message: string; ref?: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Array<{ fieldId: string; message: string }>>([]);
  const [success, setSuccess] = useState("");
  const [pendingActiveYear, setPendingActiveYear] = useState<AcademicYear | null>(null);

  const [newYear, setNewYear] = useState({ code: "", starts_on: "", ends_on: "", is_active: true });
  const [newClass, setNewClass] = useState({ name: "", code: "", sort_order: 1 });
  const [newSection, setNewSection] = useState({ class_id: "", name: "", capacity: 40 });
  const [newSubject, setNewSubject] = useState({ name: "", code: "" });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrState(null);
    try {
      const [yRes, cRes, sRes] = await Promise.all([
        fetch("/api/v1/admin/academic-years", { credentials: "same-origin", cache: "no-store" }),
        fetch("/api/v1/admin/classes", { credentials: "same-origin", cache: "no-store" }),
        fetch("/api/v1/admin/subjects", { credentials: "same-origin", cache: "no-store" }),
      ]);
      const y = (await yRes.json().catch(() => null)) as { success?: boolean; code?: string; requestId?: string; items?: AcademicYear[] } | null;
      if (yRes.status === 403 && y?.code === "MFA_AAL2_REQUIRED") {
        setErrState({ kind: "mfa", message: humanizeApiError("MFA_AAL2_REQUIRED", locale) });
        return;
      }
      if (yRes.status === 403) {
        setErrState({ kind: "denied", message: humanizeApiError("FORBIDDEN", locale) });
        return;
      }
      const c = (await cRes.json().catch(() => null)) as { success?: boolean; code?: string; requestId?: string; items?: ClassItem[] } | null;
      const s = (await sRes.json().catch(() => null)) as { success?: boolean; code?: string; requestId?: string; items?: SubjectItem[] } | null;
      if (!yRes.ok || !y?.success || !cRes.ok || !c?.success || !sRes.ok || !s?.success) {
        setErrState({ kind: "error", message: humanizeApiError(y?.code || c?.code || s?.code, locale), ref: y?.requestId });
        return;
      }
      setYears(y.items ?? []);
      setClasses(c.items ?? []);
      setSubjects(s.items ?? []);
      setNewSection((prev) => ({
        ...prev,
        class_id: prev.class_id || c.items?.[0]?.id || "",
      }));
      setNewClass((prev) => ({ ...prev, sort_order: (c.items?.length ?? 0) + 1 }));
    } catch {
      setErrState({ kind: "error", message: humanizeApiError("NETWORK_ERROR", locale) });
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const clearFeedback = () => {
    setActionError(null);
    setSuccess("");
    setFieldErrors([]);
  };

  const submitYear = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const errs: Array<{ fieldId: string; message: string }> = [];
    if (newYear.code.trim().length < 4) errs.push({ fieldId: "yr-code", message: t("Enter a school year name such as 2026-27.", "शैक्षणिक वर्ष लिखें, जैसे 2026-27।") });
    if (!newYear.starts_on) errs.push({ fieldId: "yr-start", message: t("Choose a start date.", "प्रारंभ तिथि चुनें।") });
    if (!newYear.ends_on) errs.push({ fieldId: "yr-end", message: t("Choose an end date.", "समाप्ति तिथि चुनें।") });
    if (newYear.starts_on && newYear.ends_on && newYear.ends_on <= newYear.starts_on) {
      errs.push({ fieldId: "yr-end", message: t("End date must be after the start date.", "समाप्ति तिथि प्रारंभ तिथि के बाद होनी चाहिए।") });
    }
    if (errs.length) { setFieldErrors(errs); return; }

    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/academic-years", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...newYear, code: newYear.code.trim() }),
      });
      const j = (await res.json().catch(() => null)) as { success?: boolean; code?: string; item?: AcademicYear } | null;
      if (!res.ok || !j?.success || !j.item) {
        setActionError(humanizeApiError(j?.code, locale, t("Could not save that school year. Check if the same name already exists.", "यह शैक्षणिक वर्ष सहेजा नहीं जा सका। नाम दोहरा तो नहीं है, जाँचें।")));
        return;
      }
      setNewYear({ code: "", starts_on: "", ends_on: "", is_active: false });
      setSuccess(t(`School year ${j.item.code} saved.`, `शैक्षणिक वर्ष ${j.item.code} सहेजा गया।`));
      loadAll();
    } finally {
      setBusy(false);
    }
  };

  const confirmActivateYear = async () => {
    if (!pendingActiveYear) return;
    clearFeedback();
    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/academic-years", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: pendingActiveYear.id, is_active: true }),
      });
      const j = (await res.json().catch(() => null)) as { success?: boolean; code?: string; item?: AcademicYear } | null;
      if (!res.ok || !j?.success || !j.item) {
        setActionError(humanizeApiError(j?.code, locale));
        return;
      }
      setSuccess(t(`School year ${j.item.code} is now active.`, `शैक्षणिक वर्ष ${j.item.code} अब सक्रिय है।`));
      loadAll();
    } finally {
      setBusy(false);
      setPendingActiveYear(null);
    }
  };

  const submitClass = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const errs: Array<{ fieldId: string; message: string }> = [];
    if (!newClass.name.trim()) errs.push({ fieldId: "cls-name", message: t("Enter a class name such as Class V.", "कक्षा का नाम लिखें, जैसे Class V।") });
    if (!newClass.code.trim()) errs.push({ fieldId: "cls-code", message: t("Enter a short code.", "संक्षिप्त कोड लिखें।") });
    if (errs.length) { setFieldErrors(errs); return; }

    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/classes", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "class", name: newClass.name.trim(), code: newClass.code.trim(), sort_order: Number(newClass.sort_order) }),
      });
      const j = (await res.json().catch(() => null)) as { success?: boolean; code?: string; item?: ClassItem } | null;
      if (!res.ok || !j?.success || !j.item) {
        setActionError(humanizeApiError(j?.code, locale, t("Could not add that class. Check if it already exists.", "यह कक्षा जोड़ी नहीं जा सकी। जाँचें कि यह पहले से मौजूद तो नहीं है।")));
        return;
      }
      setNewClass({ name: "", code: "", sort_order: classes.length + 2 });
      setSuccess(t(`Class ${j.item.name} added.`, `कक्षा ${j.item.name} जोड़ी गई।`));
      loadAll();
    } finally {
      setBusy(false);
    }
  };

  const submitSection = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const errs: Array<{ fieldId: string; message: string }> = [];
    if (!newSection.class_id) errs.push({ fieldId: "sec-class", message: t("Choose a class first.", "पहले एक कक्षा चुनें।") });
    if (!newSection.name.trim()) errs.push({ fieldId: "sec-name", message: t("Enter a section name such as A.", "सेक्शन का नाम लिखें, जैसे A।") });
    if (newSection.capacity < 1 || newSection.capacity > 200) errs.push({ fieldId: "sec-cap", message: t("Seat capacity must be between 1 and 200.", "सीट क्षमता 1 से 200 के बीच होनी चाहिए।") });
    if (errs.length) { setFieldErrors(errs); return; }

    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/classes", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "section", class_id: newSection.class_id, name: newSection.name.trim(), capacity: Number(newSection.capacity) }),
      });
      const j = (await res.json().catch(() => null)) as { success?: boolean; code?: string; item?: SectionItem } | null;
      if (!res.ok || !j?.success || !j.item) {
        setActionError(humanizeApiError(j?.code, locale, t("Could not add that section. Check if the same section already exists for this class.", "यह सेक्शन जोड़ा नहीं जा सका। जाँचें कि इस कक्षा में यह पहले से मौजूद तो नहीं है।")));
        return;
      }
      setNewSection((prev) => ({ ...prev, name: "" }));
      setSuccess(t(`Section ${j.item.name} added.`, `सेक्शन ${j.item.name} जोड़ा गया।`));
      loadAll();
    } finally {
      setBusy(false);
    }
  };

  const submitSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const errs: Array<{ fieldId: string; message: string }> = [];
    if (!newSubject.name.trim()) errs.push({ fieldId: "sub-name", message: t("Enter a subject name such as Mathematics.", "विषय का नाम लिखें, जैसे Mathematics।") });
    if (!newSubject.code.trim()) errs.push({ fieldId: "sub-code", message: t("Enter a short code.", "संक्षिप्त कोड लिखें।") });
    if (errs.length) { setFieldErrors(errs); return; }

    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/subjects", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newSubject.name.trim(), code: newSubject.code.trim() }),
      });
      const j = (await res.json().catch(() => null)) as { success?: boolean; code?: string; item?: SubjectItem } | null;
      if (!res.ok || !j?.success || !j.item) {
        setActionError(humanizeApiError(j?.code, locale, t("Could not add that subject. Check if it already exists.", "यह विषय जोड़ा नहीं जा सका।")));
        return;
      }
      setNewSubject({ name: "", code: "" });
      setSuccess(t(`Subject ${j.item.name} added.`, `विषय ${j.item.name} जोड़ा गया।`));
      loadAll();
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <StatePanel kind="loading" title={t("Loading school year and classes…", "शैक्षणिक वर्ष व कक्षाएँ लोड हो रही हैं…")} />;
  if (errState) {
    return (
      <div className="space-y-4">
        <PageHeader title={t("School year & classes", "शैक्षणिक वर्ष व कक्षाएँ")} backHref="/admin/setup" backLabel={t("School setup", "स्कूल सेटअप")} />
        <StatePanel kind={errState.kind} message={errState.message} nextPath="/admin/academics" supportRef={errState.ref} onRetry={loadAll} />
      </div>
    );
  }

  const totalSections = classes.reduce((acc, c) => acc + c.sections.length, 0);
  const currentActiveYear = years.find((y) => y.is_active) ?? null;

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title={t("School year & classes", "शैक्षणिक वर्ष व कक्षाएँ")}
        description={t(
          "Set these up in order: first a school year, then classes, then sections inside each class, and finally subjects.",
          "इन्हें क्रम से तय करें: पहले शैक्षणिक वर्ष, फिर कक्षाएँ, फिर प्रत्येक कक्षा में सेक्शन, और अंत में विषय।"
        )}
        backHref="/admin/setup"
        backLabel={t("School setup", "स्कूल सेटअप")}
      />

      {actionError && <InlineNotice tone="bad">{actionError}</InlineNotice>}
      {success && <InlineNotice tone="good">{success}</InlineNotice>}
      <ErrorSummary errors={fieldErrors} />

      <div role="tablist" aria-label={t("Academic setup sections", "शैक्षणिक सेटअप अनुभाग")} className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: "years" as const, label: `${t("School years", "शैक्षणिक वर्ष")} (${years.length})` },
          { id: "classes" as const, label: `${t("Classes", "कक्षाएँ")} (${classes.length})` },
          { id: "sections" as const, label: `${t("Sections", "सेक्शन")} (${totalSections})` },
          { id: "subjects" as const, label: `${t("Subjects", "विषय")} (${subjects.length})` },
        ].map((item) => (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={tab === item.id}
            onClick={() => { setTab(item.id); clearFeedback(); }}
            className={`min-h-[44px] rounded-xl px-4 text-[15px] font-semibold transition-colors ${
              tab === item.id
                ? "bg-[#183451] text-white"
                : "bg-white border border-slate-200 text-[#172B40] hover:bg-[#F3F6FA]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "years" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={submitYear} noValidate className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="text-[18px] font-bold text-[#183451]">{t("Add school year", "शैक्षणिक वर्ष जोड़ें")}</h2>
            <FormField id="yr-code" label={t("School year label", "सत्र का नाम")} required hint={t("Example: 2026-27", "उदाहरण: 2026-27")}>
              <input id="yr-code" value={newYear.code} onChange={(e) => setNewYear({ ...newYear, code: e.target.value })} placeholder="2026-27" className={INPUT_CLASS} />
            </FormField>
            <FormField id="yr-start" label={t("Start date", "प्रारंभ तिथि")} required>
              <input id="yr-start" type="date" value={newYear.starts_on} onChange={(e) => setNewYear({ ...newYear, starts_on: e.target.value })} className={INPUT_CLASS} />
            </FormField>
            <FormField id="yr-end" label={t("End date", "समाप्ति तिथि")} required>
              <input id="yr-end" type="date" value={newYear.ends_on} onChange={(e) => setNewYear({ ...newYear, ends_on: e.target.value })} className={INPUT_CLASS} />
            </FormField>
            <label className="flex items-center gap-2.5 text-[14px] text-[#172B40] min-h-[40px]">
              <input type="checkbox" checked={newYear.is_active} onChange={(e) => setNewYear({ ...newYear, is_active: e.target.checked })} className="h-4 w-4" />
              <span>{t("Make this the active school year", "इसे सक्रिय शैक्षणिक वर्ष बनाएँ")}</span>
            </label>
            <button type="submit" disabled={busy} className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#183451] text-white text-[15px] font-semibold hover:bg-[#12273d] disabled:opacity-50">
              <Plus size={16} aria-hidden="true" />
              {t("Save school year", "शैक्षणिक वर्ष सहेजें")}
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-6 space-y-3">
            <h2 className="text-[18px] font-bold text-[#183451]">{t("Saved school years", "सहेजे गए शैक्षणिक वर्ष")}</h2>
            {years.length === 0 ? (
              <StatePanel kind="empty" title={t("No school years added yet", "अभी कोई शैक्षणिक वर्ष नहीं है")} message={t("Add your current school year to begin creating classes and enrolling students.", "कक्षाएँ बनाने और प्रवेश शुरू करने के लिए वर्तमान शैक्षणिक वर्ष जोड़ें।")} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {years.map((y) => (
                  <li key={y.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-[16px] font-semibold text-[#172B40]">{y.code}</p>
                      <p className="text-[14px] text-[#475569]">{formatIndiaDate(y.starts_on, locale)} – {formatIndiaDate(y.ends_on, locale)}</p>
                    </div>
                    {y.is_active ? (
                      <StatusPill tone="good" label={t("Active school year", "सक्रिय वर्ष")} />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPendingActiveYear(y)}
                        className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA]"
                      >
                        {t("Set as active", "सक्रिय बनाएँ")}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === "classes" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={submitClass} noValidate className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="text-[18px] font-bold text-[#183451]">{t("Add class", "कक्षा जोड़ें")}</h2>
            <FormField id="cls-name" label={t("Class name", "कक्षा का नाम")} required hint={t("Example: Class V or Nursery", "उदाहरण: Class V या Nursery")}>
              <input
                id="cls-name"
                value={newClass.name}
                onChange={(e) => {
                  const name = e.target.value;
                  setNewClass((p) => ({ ...p, name, code: p.code === suggestCode(p.name) || !p.code ? suggestCode(name) : p.code }));
                }}
                placeholder="Class V"
                className={INPUT_CLASS}
              />
            </FormField>
            <FormField id="cls-code" label={t("Short reference", "संक्षिप्त कोड")} required hint={t("Filled automatically from the name. You can edit it.", "नाम से स्वतः भर जाता है, आप बदल सकते हैं।")}>
              <input id="cls-code" value={newClass.code} onChange={(e) => setNewClass({ ...newClass, code: e.target.value })} placeholder="CLASS_V" className={INPUT_CLASS} />
            </FormField>
            <FormField id="cls-order" label={t("List order", "क्रम संख्या")}>
              <input id="cls-order" type="number" min={0} max={999} value={newClass.sort_order} onChange={(e) => setNewClass({ ...newClass, sort_order: Number(e.target.value) })} className={INPUT_CLASS} />
            </FormField>
            <button type="submit" disabled={busy} className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#183451] text-white text-[15px] font-semibold hover:bg-[#12273d] disabled:opacity-50">
              <Plus size={16} aria-hidden="true" />
              {t("Save class", "कक्षा सहेजें")}
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-6 space-y-3">
            <h2 className="text-[18px] font-bold text-[#183451]">{t("Saved classes", "सहेजी गई कक्षाएँ")}</h2>
            {classes.length === 0 ? (
              <StatePanel kind="empty" title={t("No classes added yet", "अभी कोई कक्षा नहीं है")} message={t("Add your school's classes here. No example classes are created automatically.", "यहाँ अपने स्कूल की कक्षाएँ जोड़ें। कोई नमूना कक्षा स्वतः नहीं बनाई जाती।")} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {classes.map((c) => (
                  <li key={c.id} className="py-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[16px] font-semibold text-[#172B40]">{c.name}</p>
                      <button type="button" onClick={() => { setNewSection((p) => ({ ...p, class_id: c.id })); setTab("sections"); }} className="text-[14px] font-semibold text-[#183451] hover:underline">
                        {t("Add section", "सेक्शन जोड़ें")}
                      </button>
                    </div>
                    <p className="text-[14px] text-[#475569]">
                      {c.sections.length === 0
                        ? t("No sections added yet.", "अभी कोई सेक्शन नहीं है।")
                        : c.sections.map((s) => `${t("Section", "सेक्शन")} ${s.name} (${s.capacity} ${t("seats", "सीटें")})`).join(" · ")}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === "sections" && (
        classes.length === 0 ? (
          <InlineNotice tone="warn">
            {t("Add at least one class before adding sections.", "सेक्शन जोड़ने से पहले कम से कम एक कक्षा जोड़ें।")}{" "}
            <button type="button" onClick={() => setTab("classes")} className="underline font-semibold">
              {t("Go to Classes", "कक्षाएँ खोलें")}
            </button>
          </InlineNotice>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form onSubmit={submitSection} noValidate className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <h2 className="text-[18px] font-bold text-[#183451]">{t("Add section", "सेक्शन जोड़ें")}</h2>
              <FormField id="sec-class" label={t("Class", "कक्षा")} required>
                <select id="sec-class" value={newSection.class_id} onChange={(e) => setNewSection({ ...newSection, class_id: e.target.value })} className={INPUT_CLASS}>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </FormField>
              <FormField id="sec-name" label={t("Section name", "सेक्शन का नाम")} required hint={t("Example: A, B, or Rose", "उदाहरण: A, B, या Rose")}>
                <input id="sec-name" value={newSection.name} onChange={(e) => setNewSection({ ...newSection, name: e.target.value })} placeholder="A" className={INPUT_CLASS} />
              </FormField>
              <FormField id="sec-cap" label={t("Seat capacity", "सीट क्षमता")} required>
                <input id="sec-cap" type="number" min={1} max={200} value={newSection.capacity} onChange={(e) => setNewSection({ ...newSection, capacity: Number(e.target.value) })} className={INPUT_CLASS} />
              </FormField>
              <button type="submit" disabled={busy} className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#183451] text-white text-[15px] font-semibold hover:bg-[#12273d] disabled:opacity-50">
                <Plus size={16} aria-hidden="true" />
                {t("Save section", "सेक्शन सहेजें")}
              </button>
            </form>

            <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-6 space-y-3">
              <h2 className="text-[18px] font-bold text-[#183451]">{t("Classes and their sections", "कक्षाएँ और उनके सेक्शन")}</h2>
              <ul className="divide-y divide-slate-100">
                {classes.map((c) => (
                  <li key={c.id} className="py-4 space-y-2">
                    <p className="text-[16px] font-semibold text-[#172B40]">{c.name}</p>
                    {c.sections.length === 0 ? (
                      <p className="text-[14px] text-[#475569]">{t("No sections yet.", "अभी कोई सेक्शन नहीं है।")}</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {c.sections.map((s) => (
                          <StatusPill key={s.id} tone="neutral" label={`${t("Section", "सेक्शन")} ${s.name} · ${s.capacity} ${t("seats", "सीटें")}`} />
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )
      )}

      {tab === "subjects" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={submitSubject} noValidate className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="text-[18px] font-bold text-[#183451]">{t("Add subject", "विषय जोड़ें")}</h2>
            <FormField id="sub-name" label={t("Subject name", "विषय का नाम")} required hint={t("Example: Mathematics or Hindi", "उदाहरण: Mathematics या Hindi")}>
              <input
                id="sub-name"
                value={newSubject.name}
                onChange={(e) => {
                  const name = e.target.value;
                  setNewSubject((p) => ({ ...p, name, code: p.code === suggestCode(p.name) || !p.code ? suggestCode(name) : p.code }));
                }}
                placeholder="Mathematics"
                className={INPUT_CLASS}
              />
            </FormField>
            <FormField id="sub-code" label={t("Short reference", "संक्षिप्त कोड")} required>
              <input id="sub-code" value={newSubject.code} onChange={(e) => setNewSubject({ ...newSubject, code: e.target.value })} placeholder="MATH" className={INPUT_CLASS} />
            </FormField>
            <button type="submit" disabled={busy} className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#183451] text-white text-[15px] font-semibold hover:bg-[#12273d] disabled:opacity-50">
              <Plus size={16} aria-hidden="true" />
              {t("Save subject", "विषय सहेजें")}
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-6 space-y-3">
            <h2 className="text-[18px] font-bold text-[#183451]">{t("Saved subjects", "सहेजे गए विषय")}</h2>
            {subjects.length === 0 ? (
              <StatePanel kind="empty" title={t("No subjects added yet", "अभी कोई विषय नहीं है")} message={t("Add the subjects taught at your school.", "अपने स्कूल में पढ़ाए जाने वाले विषय जोड़ें।")} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {subjects.map((s) => (
                  <li key={s.id} className="py-3.5 flex items-center justify-between gap-2">
                    <span className="text-[15px] font-semibold text-[#172B40]">{s.name}</span>
                    <span className="text-[13px] text-[#64748B]">{s.code}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingActiveYear !== null}
        title={t("Change the active school year?", "सक्रिय शैक्षणिक वर्ष बदलें?")}
        description={
          pendingActiveYear
            ? t(
                `Setting ${pendingActiveYear.code} as active will deactivate ${currentActiveYear?.code || "the current year"}. Past student placements stay saved.`,
                `${pendingActiveYear.code} को सक्रिय करने से ${currentActiveYear?.code || "वर्तमान वर्ष"} निष्क्रिय हो जाएगा। पुराने छात्र रिकॉर्ड सुरक्षित रहेंगे।`
              )
            : ""
        }
        confirmLabel={t("Change active year", "सक्रिय वर्ष बदलें")}
        busy={busy}
        onCancel={() => setPendingActiveYear(null)}
        onConfirm={confirmActivateYear}
      />
      <AcademicSetupPanel />
    </div>
  );
}

export default function AdminAcademicsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-[15px] text-[#475569]">Loading…</div>}>
      <AcademicsContent />
    </Suspense>
  );
}
