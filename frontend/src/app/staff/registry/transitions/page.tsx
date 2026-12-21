"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import {
  ConfirmDialog,
  InlineNotice,
  PageHeader,
  StatePanel,
  StatusPill,
} from "@/components/office/OfficePrimitives";
import { TRANSITION_LABELS, formatIndiaDate, humanizeApiError, pickText } from "@/lib/i18n/school-labels";

interface OverviewMeta {
  academicYears: Array<{ id: string; code: string; starts_on: string; ends_on: string; is_active: boolean }>;
  classes: Array<{ id: string; name: string }>;
  sections: Array<{ id: string; class_id: string; name: string }>;
}

interface StudentRow {
  id: string;
  admission_no: string;
  full_name: string;
  current_enrolment: { class_name: string | null; section_name: string | null; roll_no: number | null } | null;
}

type DecisionKind = "promote" | "retain" | "transfer_out" | "graduate" | "withdraw";

interface PreviewResult {
  dryRun: boolean;
  totalSubmitted: number;
  plannedCount?: number;
  appliedCount?: number;
  skippedIdempotentCount?: number;
  exceptionCount: number;
  exceptions: Array<{ studentId: string; decision: string; reason: string }>;
}

const INPUT_CLASS =
  "min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-[15px] text-[#172B40]";
const PAGE_SIZE = 25;
const MAX_BATCH = 500;

export default function PromotionsAndTransfersPage() {
  const { locale, t } = useOfficeLocale();
  const [meta, setMeta] = useState<OverviewMeta | null>(null);
  const [rows, setRows] = useState<StudentRow[]>([]);
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [filterClassId, setFilterClassId] = useState("");

  const [targetYearId, setTargetYearId] = useState("");
  const [targetClassId, setTargetClassId] = useState("");
  const [targetSectionId, setTargetSectionId] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [reason, setReason] = useState("");

  // Selections survive page changes and searches!
  const [selected, setSelected] = useState<Record<string, DecisionKind>>({});
  const [selectedNames, setSelectedNames] = useState<Record<string, string>>({});

  // Invalidate preview + mint new batch key whenever inputs/selections change!
  const [batchKey, setBatchKey] = useState(() => `batch-${crypto.randomUUID()}`);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [lastResult, setLastResult] = useState<PreviewResult | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errState, setErrState] = useState<{ kind: "mfa" | "denied" | "error"; message: string; ref?: string } | null>(null);
  const [actionError, setActionError] = useState<{ text: string; mfa?: boolean } | null>(null);

  const markChanged = () => {
    setPreview(null);
    setLastResult(null);
    setActionError(null);
    setBatchKey(`batch-${crypto.randomUUID()}`);
  };

  const loadMeta = useCallback(async () => {
    const res = await fetch("/api/v1/registry/overview", { credentials: "same-origin", cache: "no-store" });
    const json = (await res.json().catch(() => null)) as (OverviewMeta & { success?: boolean; code?: string; requestId?: string }) | null;
    if (res.status === 403 && json?.code === "MFA_AAL2_REQUIRED") {
      throw { kind: "mfa", message: humanizeApiError("MFA_AAL2_REQUIRED", locale) };
    }
    if (res.status === 403) {
      throw { kind: "denied", message: humanizeApiError("FORBIDDEN", locale) };
    }
    if (!res.ok || !json?.success) {
      throw { kind: "error", message: humanizeApiError(json?.code, locale), ref: json?.requestId };
    }
    setMeta(json);
  }, [locale]);

  const loadStudents = useCallback(async () => {
    const params = new URLSearchParams();
    params.set("status", "active");
    params.set("page", String(page));
    params.set("pageSize", String(PAGE_SIZE));
    if (filterClassId) params.set("classId", filterClassId);
    const headers: Record<string, string> = {};
    if (appliedSearch.trim()) headers["x-registry-search"] = encodeURIComponent(appliedSearch.trim());

    const res = await fetch(`/api/v1/registry/students?${params.toString()}`, {
      credentials: "same-origin",
      cache: "no-store",
      headers,
    });
    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      code?: string;
      requestId?: string;
      items?: StudentRow[];
      totalCount?: number;
      totalPages?: number;
    } | null;
    if (!res.ok || !json?.success) {
      throw { kind: "error", message: humanizeApiError(json?.code, locale), ref: json?.requestId };
    }
    setRows(json.items ?? []);
    setTotalCount(json.totalCount ?? 0);
    setTotalPages(json.totalPages ?? 0);
  }, [page, filterClassId, appliedSearch, locale]);

  const reloadAll = useCallback(async () => {
    setLoading(true);
    setErrState(null);
    try {
      await loadMeta();
      await loadStudents();
    } catch (e: unknown) {
      const err = e as { kind?: "mfa" | "denied" | "error"; message?: string; ref?: string };
      setErrState({
        kind: err.kind || "error",
        message: err.message || humanizeApiError("NETWORK_ERROR", locale),
        ref: err.ref,
      });
    } finally {
      setLoading(false);
    }
  }, [loadMeta, loadStudents, locale]);

  useEffect(() => {
    reloadAll();
  }, [reloadAll]);

  const selectedEntries = Object.entries(selected);
  const needsDestination = selectedEntries.some(([, dec]) => dec === "promote" || dec === "retain");
  const targetSections = (meta?.sections ?? []).filter((s) => !targetClassId || s.class_id === targetClassId);

  const buildPayload = (dryRun: boolean) => ({
    dry_run: dryRun,
    idempotency_key: batchKey,
    effective_from: effectiveFrom,
    target_academic_year_id: targetYearId || null,
    reason: reason.trim() || t("Annual class review", "वार्षिक कक्षा समीक्षा"),
    decisions: selectedEntries.map(([student_id, decision]) => ({
      student_id,
      decision,
      target_class_id: decision === "promote" || decision === "retain" ? targetClassId || null : null,
      target_section_id: decision === "promote" || decision === "retain" ? targetSectionId || null : null,
    })),
  });

  const runPreview = async () => {
    setActionError(null);
    if (selectedEntries.length === 0) {
      setActionError({ text: t("Choose at least one student and decision first.", "पहले कम से कम एक छात्र और उसका निर्णय चुनें।") });
      return;
    }
    if (selectedEntries.length > MAX_BATCH) {
      setActionError({ text: t(`You can update up to ${MAX_BATCH} students at a time.`, `एक बार में अधिकतम ${MAX_BATCH} छात्रों का बदलाव किया जा सकता है।`) });
      return;
    }
    if (!effectiveFrom) {
      setActionError({ text: t("Choose the date when these changes take effect.", "बदलाव लागू होने की तिथि चुनें।") });
      return;
    }
    if (needsDestination && (!targetYearId || !targetClassId || !targetSectionId)) {
      setActionError({ text: t("Choose the next school year, class, and section for students moving up or staying in the same class.", "प्रोन्नत या उसी कक्षा में जारी छात्रों के लिए वर्ष, कक्षा और सेक्शन चुनें।") });
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/v1/registry/transitions", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload(true)),
      });
      const json = (await res.json().catch(() => null)) as (PreviewResult & { success?: boolean; code?: string }) | null;
      if (!res.ok || !json?.success) {
        setActionError({ text: humanizeApiError(json?.code, locale), mfa: json?.code === "MFA_AAL2_REQUIRED" });
        return;
      }
      setPreview(json);
    } catch {
      setActionError({ text: humanizeApiError("NETWORK_ERROR", locale) });
    } finally {
      setBusy(false);
    }
  };

  const runExecute = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch("/api/v1/registry/transitions", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload(false)),
      });
      const json = (await res.json().catch(() => null)) as (PreviewResult & { success?: boolean; code?: string }) | null;
      if (!res.ok || !json?.success) {
        setActionError({ text: humanizeApiError(json?.code, locale), mfa: json?.code === "MFA_AAL2_REQUIRED" });
        return;
      }
      setLastResult(json);
      setPreview(null);
      loadStudents();
    } catch {
      setActionError({ text: humanizeApiError("NETWORK_ERROR", locale) });
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  };

  if (errState) {
    return (
      <div className="space-y-4">
        <PageHeader title={t("Promotions & transfers", "प्रोन्नति व स्थानांतरण")} backHref="/staff/registry" backLabel={t("Students", "छात्र")} />
        <StatePanel kind={errState.kind} message={errState.message} nextPath="/staff/registry/transitions" supportRef={errState.ref} onRetry={reloadAll} />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title={t("Promotions & transfers", "प्रोन्नति व स्थानांतरण")}
        description={t(
          "Choose students across any page, preview the changes without saving, and confirm once ready. Previous class history is always kept. To bring a withdrawn or transferred student back, open their student record.",
          "किसी भी पेज से छात्र चुनें, सहेजने से पहले परिणाम जाँचें, और फिर पुष्टि करें। पुराना इतिहास सुरक्षित रहता है। बाहर जा चुके छात्र को लौटाने के लिए उनका रिकॉर्ड खोलें।"
        )}
        backHref="/staff/registry"
        backLabel={t("Students", "छात्र")}
      />

      {actionError && (
        <InlineNotice tone="bad">
          <span>{actionError.text}</span>
          {actionError.mfa && (
            <Link href="/auth/mfa?next=/staff/registry/transitions" className="ml-2 underline font-semibold">
              {t("Verify now", "अभी सत्यापित करें")}
            </Link>
          )}
        </InlineNotice>
      )}

      {/* Batch setup panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[18px] font-bold text-[#183451]">
            {t("1. Set dates and destination", "1. तिथि और अगली कक्षा चुनें")}
          </h2>
          <StatusPill
            tone={selectedEntries.length > 0 ? "info" : "neutral"}
            label={t(
              `${selectedEntries.length} selected (max ${MAX_BATCH})`,
              `${selectedEntries.length} छात्र चुने गए (अधिकतम ${MAX_BATCH})`
            )}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="space-y-1">
            <label htmlFor="tr-eff" className="block text-[14px] font-medium text-[#172B40]">{t("Effective date", "लागू तिथि")} *</label>
            <input id="tr-eff" type="date" value={effectiveFrom} onChange={(e) => { setEffectiveFrom(e.target.value); markChanged(); }} className={INPUT_CLASS} />
          </div>
          <div className="space-y-1">
            <label htmlFor="tr-yr" className="block text-[14px] font-medium text-[#172B40]">{t("New school year", "नया शैक्षणिक वर्ष")}</label>
            <select id="tr-yr" value={targetYearId} onChange={(e) => { setTargetYearId(e.target.value); markChanged(); }} className={INPUT_CLASS}>
              <option value="">{t("Choose only if moving/continuing", "केवल प्रोन्नति/जारी हेतु चुनें")}</option>
              {(meta?.academicYears ?? []).map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="tr-cls" className="block text-[14px] font-medium text-[#172B40]">{t("New class", "नई कक्षा")}</label>
            <select id="tr-cls" value={targetClassId} onChange={(e) => { setTargetClassId(e.target.value); setTargetSectionId(""); markChanged(); }} className={INPUT_CLASS}>
              <option value="">{t("Choose class…", "कक्षा चुनें…")}</option>
              {(meta?.classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="tr-sec" className="block text-[14px] font-medium text-[#172B40]">{t("New section", "नया सेक्शन")}</label>
            <select id="tr-sec" value={targetSectionId} onChange={(e) => { setTargetSectionId(e.target.value); markChanged(); }} className={INPUT_CLASS}>
              <option value="">{t("Choose section…", "सेक्शन चुनें…")}</option>
              {targetSections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="tr-reason" className="block text-[14px] font-medium text-[#172B40]">{t("Reason / note", "कारण / टिप्पणी")}</label>
          <input id="tr-reason" value={reason} onChange={(e) => { setReason(e.target.value); markChanged(); }} placeholder={t("For example, Annual promotion 2026-27 to 2027-28", "जैसे वार्षिक प्रोन्नति 2026-27 से 2027-28")} className={INPUT_CLASS} />
        </div>

        {preview && (
          <InlineNotice tone="info" title={t("Preview ready — nothing has been saved yet", "पूर्वावलोकन तैयार — अभी कुछ सहेजा नहीं गया है")}>
            <p>
              {t(
                `${preview.plannedCount ?? 0} of ${preview.totalSubmitted} selected student(s) are ready to update on ${formatIndiaDate(effectiveFrom, locale)}.`,
                `${preview.totalSubmitted} में से ${preview.plannedCount ?? 0} छात्र ${formatIndiaDate(effectiveFrom, locale)} से बदलने के लिए तैयार हैं।`
              )}
              {preview.exceptionCount > 0 && ` ${t(`${preview.exceptionCount} need attention.`, `${preview.exceptionCount} मामलों में ध्यान आवश्यक है।`)}`}
            </p>
            {preview.exceptions.length > 0 && (
              <ul className="list-disc pl-5 mt-2 text-[14px] space-y-1">
                {preview.exceptions.map((ex, i) => (
                  <li key={i}>{selectedNames[ex.studentId] || t("Selected student", "चुना गया छात्र")}: {ex.reason}</li>
                ))}
              </ul>
            )}
          </InlineNotice>
        )}

        {lastResult && (
          <InlineNotice tone={lastResult.exceptionCount > 0 ? "warn" : "good"} title={t("Batch finished", "बदलाव पूरा हुआ")}>
            <p>
              {t(
                `Saved: ${lastResult.appliedCount ?? 0} · Already done earlier: ${lastResult.skippedIdempotentCount ?? 0} · Could not update: ${lastResult.exceptionCount}`,
                `सहेजे गए: ${lastResult.appliedCount ?? 0} · पहले से पूर्ण: ${lastResult.skippedIdempotentCount ?? 0} · जो नहीं हो सके: ${lastResult.exceptionCount}`
              )}
            </p>
            {lastResult.exceptions.length > 0 && (
              <ul className="list-disc pl-5 mt-2 text-[14px] space-y-1">
                {lastResult.exceptions.map((ex, i) => (
                  <li key={i}>{selectedNames[ex.studentId] || t("Selected student", "चुना गया छात्र")}: {ex.reason}</li>
                ))}
              </ul>
            )}
          </InlineNotice>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busy || selectedEntries.length === 0}
            onClick={runPreview}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-5 text-[15px] font-semibold text-[#183451] hover:bg-[#F3F6FA] disabled:opacity-40"
          >
            {t("Preview changes", "बदलाव पहले जाँचें")}
          </button>
          <button
            type="button"
            disabled={busy || !preview || (preview.plannedCount ?? 0) === 0}
            onClick={() => setConfirmOpen(true)}
            className="min-h-[44px] rounded-xl bg-[#183451] px-6 text-[15px] font-semibold text-white hover:bg-[#12273d] disabled:opacity-40"
          >
            {t("Confirm and apply", "पुष्टि कर लागू करें")}
          </button>
          {selectedEntries.length > 0 && (
            <button
              type="button"
              onClick={() => { setSelected({}); setSelectedNames({}); markChanged(); }}
              className="min-h-[44px] rounded-xl px-4 text-[14px] font-semibold text-[#475569] hover:text-[#183451]"
            >
              {t("Clear selections", "चयन हटाएँ")}
            </button>
          )}
        </div>
      </section>

      {/* Search & filter across ALL pages */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setAppliedSearch(searchInput);
        }}
        className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
      >
        <div className="sm:col-span-2 space-y-1">
          <label htmlFor="tr-search" className="block text-[14px] font-medium text-[#172B40]">{t("Find active students", "सक्रिय छात्र खोजें")}</label>
          <div className="relative">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#64748B]" aria-hidden="true" />
            <input id="tr-search" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder={t("Search by name or admission number", "नाम या प्रवेश संख्या से खोजें")} className={`${INPUT_CLASS} pl-10`} />
          </div>
        </div>
        <div className="space-y-1">
          <label htmlFor="tr-fcls" className="block text-[14px] font-medium text-[#172B40]">{t("Filter by class", "कक्षा चुनें")}</label>
          <select id="tr-fcls" value={filterClassId} onChange={(e) => { setFilterClassId(e.target.value); setPage(1); }} className={INPUT_CLASS}>
            <option value="">{t("All classes", "सभी कक्षाएँ")}</option>
            {(meta?.classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <button type="submit" className="min-h-[44px] rounded-xl bg-[#183451] text-white text-[15px] font-semibold hover:bg-[#12273d]">
          {t("Search", "खोजें")}
        </button>
      </form>

      {/* Paged student list */}
      {loading ? (
        <StatePanel kind="loading" title={t("Loading active students…", "सक्रिय छात्र लोड हो रहे हैं…")} />
      ) : rows.length === 0 ? (
        <StatePanel
          kind={appliedSearch || filterClassId ? "no_matches" : "empty"}
          title={appliedSearch || filterClassId ? undefined : t("No active students yet", "अभी कोई सक्रिय छात्र नहीं है")}
          message={appliedSearch || filterClassId ? undefined : t("Add students first before planning promotions or transfers.", "प्रोन्नति या स्थानांतरण से पहले छात्र जोड़ें।")}
        />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 text-[14px] text-[#475569]">
            {t(`Showing ${rows.length} of ${totalCount} active students`, `${totalCount} में से ${rows.length} सक्रिय छात्र दिख रहे हैं`)}
          </div>
          <ul className="divide-y divide-slate-100">
            {rows.map((st) => (
              <li key={st.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[16px] font-semibold text-[#172B40] break-words">{st.full_name}</p>
                  <p className="text-[14px] text-[#475569]">
                    <span className="font-mono">{st.admission_no}</span>
                    {st.current_enrolment
                      ? ` · ${st.current_enrolment.class_name || "—"} – ${st.current_enrolment.section_name || "—"}`
                      : ""}
                  </p>
                </div>
                <select
                  aria-label={`${t("Decision for", "निर्णय:")} ${st.full_name}`}
                  value={selected[st.id] || ""}
                  onChange={(e) => {
                    const val = e.target.value as DecisionKind | "";
                    setSelected((prev) => {
                      const next = { ...prev };
                      if (!val) delete next[st.id];
                      else next[st.id] = val;
                      return next;
                    });
                    if (val) setSelectedNames((prev) => ({ ...prev, [st.id]: st.full_name }));
                    markChanged();
                  }}
                  className="min-h-[44px] sm:w-64 rounded-xl border border-slate-300 bg-white px-3 text-[15px] text-[#172B40]"
                >
                  <option value="">{t("No change", "कोई बदलाव नहीं")}</option>
                  <option value="promote">{pickText(locale, TRANSITION_LABELS.promote)}</option>
                  <option value="retain">{pickText(locale, TRANSITION_LABELS.retain)}</option>
                  <option value="transfer_out">{pickText(locale, TRANSITION_LABELS.transfer_out)}</option>
                  <option value="withdraw">{pickText(locale, TRANSITION_LABELS.withdraw)}</option>
                  <option value="graduate">{pickText(locale, TRANSITION_LABELS.graduate)}</option>
                </select>
              </li>
            ))}
          </ul>

          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-4 text-[14px] font-semibold text-[#183451] disabled:opacity-40"
              >
                <ChevronLeft size={16} aria-hidden="true" />
                {t("Previous", "पिछला")}
              </button>
              <p className="text-[14px] text-[#475569]">{t(`Page ${page} of ${totalPages}`, `पेज ${page} / ${totalPages}`)}</p>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-4 text-[14px] font-semibold text-[#183451] disabled:opacity-40"
              >
                {t("Next", "अगला")}
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={t("Apply this batch of student changes?", "छात्र बदलावों को लागू करें?")}
        description={t(
          `${preview?.plannedCount ?? 0} student(s) will be updated effective ${formatIndiaDate(effectiveFrom, locale)}. Previous class history is kept intact, and fees or exam marks are never changed automatically.`,
          `${preview?.plannedCount ?? 0} छात्र ${formatIndiaDate(effectiveFrom, locale)} से बदले जाएँगे। पुराना इतिहास सुरक्षित रहेगा।`
        )}
        confirmLabel={t("Confirm and apply", "पुष्टि कर लागू करें")}
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={runExecute}
      />
    </div>
  );
}
