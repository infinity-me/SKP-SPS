"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, RefreshCw, Search, UserPlus } from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import { PageHeader, StatePanel, StatusPill } from "@/components/office/OfficePrimitives";
import { STUDENT_STATUS_LABELS, humanizeApiError, pickText } from "@/lib/i18n/school-labels";
import type { RegistryOverviewResponse, RegistryStudentListItem } from "@/lib/registry/types";

interface FullOverview extends RegistryOverviewResponse {
  academicYears: Array<{ id: string; code: string; is_active: boolean }>;
  classes: Array<{ id: string; code: string; name: string }>;
  sections: Array<{ id: string; class_id: string; name: string }>;
}

const FILTER_STORAGE_KEY = "skp_registry_filters_v1";
const PENDING_SEARCH_KEY = "skp_registry_pending_search";

function statusTone(status: string): "good" | "warn" | "neutral" {
  if (status === "active") return "good";
  if (status === "withdrawn" || status === "transferred") return "warn";
  return "neutral";
}

export default function StudentsDirectoryPage() {
  const { locale, t } = useOfficeLocale();
  const [overview, setOverview] = useState<FullOverview | null>(null);
  const [items, setItems] = useState<RegistryStudentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errState, setErrState] = useState<{ kind: "mfa" | "denied" | "error"; message: string; ref?: string } | null>(null);

  const [hydrated, setHydrated] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [classId, setClassId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [sort, setSort] = useState<"full_name" | "admission_no">("full_name");
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  // Restore saved filters & Home quick-search handoff (kept in sessionStorage so names never appear in URLs)
  useEffect(() => {
    try {
      const pending = window.sessionStorage.getItem(PENDING_SEARCH_KEY);
      if (pending) {
        window.sessionStorage.removeItem(PENDING_SEARCH_KEY);
        setSearchInput(pending);
        setAppliedSearch(pending);
        setPage(1);
      } else {
        const saved = window.sessionStorage.getItem(FILTER_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as {
            statusFilter?: string;
            classId?: string;
            sectionId?: string;
            sort?: "full_name" | "admission_no";
            page?: number;
            search?: string;
          };
          if (parsed.statusFilter) setStatusFilter(parsed.statusFilter);
          if (parsed.classId) setClassId(parsed.classId);
          if (parsed.sectionId) setSectionId(parsed.sectionId);
          if (parsed.sort === "admission_no") setSort("admission_no");
          if (parsed.page && parsed.page > 0) setPage(parsed.page);
          if (parsed.search) {
            setSearchInput(parsed.search);
            setAppliedSearch(parsed.search);
          }
        }
      }
    } catch {
      // Ignore storage access issues.
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.sessionStorage.setItem(
        FILTER_STORAGE_KEY,
        JSON.stringify({ statusFilter, classId, sectionId, sort, page, search: appliedSearch })
      );
    } catch {
      // Ignore storage errors.
    }
  }, [hydrated, statusFilter, classId, sectionId, sort, page, appliedSearch]);

  const reloadAll = useCallback(async () => {
    if (!hydrated) return;
    setLoading(true);
    setErrState(null);
    try {
      const ovRes = await fetch("/api/v1/registry/overview", { credentials: "same-origin", cache: "no-store" });
      const ovJson = (await ovRes.json().catch(() => null)) as (FullOverview & { code?: string; requestId?: string }) | null;
      if (ovRes.status === 403 && ovJson?.code === "MFA_AAL2_REQUIRED") {
        setErrState({ kind: "mfa", message: humanizeApiError("MFA_AAL2_REQUIRED", locale) });
        return;
      }
      if (ovRes.status === 403) {
        setErrState({ kind: "denied", message: humanizeApiError("FORBIDDEN", locale) });
        return;
      }
      if (!ovRes.ok || !ovJson?.success) {
        setErrState({ kind: "error", message: humanizeApiError(ovJson?.code, locale), ref: ovJson?.requestId });
        return;
      }
      setOverview(ovJson);

      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", "25");
      params.set("sort", sort);
      if (statusFilter) params.set("status", statusFilter);
      if (classId) params.set("classId", classId);
      if (sectionId) params.set("sectionId", sectionId);

      const headers: Record<string, string> = {};
      if (appliedSearch.trim()) headers["x-registry-search"] = encodeURIComponent(appliedSearch.trim());

      const stRes = await fetch(`/api/v1/registry/students?${params.toString()}`, {
        credentials: "same-origin",
        cache: "no-store",
        headers,
      });
      const stJson = (await stRes.json().catch(() => null)) as {
        success?: boolean;
        code?: string;
        requestId?: string;
        items?: RegistryStudentListItem[];
        totalCount?: number;
        totalPages?: number;
      } | null;

      if (stRes.status === 403 && stJson?.code === "MFA_AAL2_REQUIRED") {
        setErrState({ kind: "mfa", message: humanizeApiError("MFA_AAL2_REQUIRED", locale) });
        return;
      }
      if (stRes.status === 403) {
        setErrState({ kind: "denied", message: humanizeApiError("FORBIDDEN", locale) });
        return;
      }
      if (!stRes.ok || !stJson?.success) {
        setErrState({ kind: "error", message: humanizeApiError(stJson?.code, locale), ref: stJson?.requestId });
        setItems([]);
        return;
      }
      setItems(stJson.items ?? []);
      setTotalCount(stJson.totalCount ?? 0);
      setTotalPages(stJson.totalPages ?? 0);
    } catch {
      setErrState({ kind: "error", message: humanizeApiError("NETWORK_ERROR", locale) });
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [hydrated, locale, page, sort, statusFilter, classId, sectionId, appliedSearch]);

  useEffect(() => {
    reloadAll();
  }, [reloadAll]);

  const resetFilters = () => {
    setSearchInput("");
    setAppliedSearch("");
    setStatusFilter("");
    setClassId("");
    setSectionId("");
    setSort("full_name");
    setPage(1);
  };

  if (errState) {
    return (
      <div className="space-y-4">
        <PageHeader title={t("Students", "छात्र")} backHref="/admin" backLabel={t("Home", "होम")} />
        <StatePanel kind={errState.kind} message={errState.message} nextPath="/staff/registry" supportRef={errState.ref} onRetry={reloadAll} />
      </div>
    );
  }

  const hasFilters = Boolean(appliedSearch.trim() || statusFilter || classId || sectionId);
  const setupMissing =
    overview !== null && (!overview.activeSession || overview.classes.length === 0 || overview.sections.length === 0);
  const sectionsForClass = (overview?.sections ?? []).filter((s) => !classId || s.class_id === classId);

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title={t("Students", "छात्र")}
        description={
          overview?.activeSession
            ? `${t("Active school year", "सक्रिय शैक्षणिक वर्ष")}: ${overview.activeSession.code} · ${t("Enrolled", "नामांकित")}: ${overview.counts.activeStudents}`
            : t("Search student records, check placements, and open individual files.", "छात्र रिकॉर्ड खोजें, कक्षा जाँचें और विवरण खोलें।")
        }
        backHref="/admin"
        backLabel={t("Home", "होम")}
        action={
          overview?.capabilities.canCreate ? (
            <Link
              href="/staff/registry/new"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#183451] px-5 text-[15px] font-semibold text-white hover:bg-[#12273d]"
            >
              <UserPlus size={16} aria-hidden="true" />
              {t("Add student", "नया छात्र जोड़ें")}
            </Link>
          ) : undefined
        }
      />

      {/* Search & Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setAppliedSearch(searchInput);
        }}
        className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
      >
        <div className="lg:col-span-2 space-y-1">
          <label htmlFor="reg-search" className="block text-[14px] font-medium text-[#172B40]">
            {t("Name or admission number", "नाम या प्रवेश संख्या")}
          </label>
          <div className="relative">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#64748B]" aria-hidden="true" />
            <input
              id="reg-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t("Example: 00101 or Aarav", "उदाहरण: 00101 या आरव")}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3 text-[15px] text-[#172B40]"
            />
          </div>
        </div>
        <div className="space-y-1">
          <label htmlFor="reg-class" className="block text-[14px] font-medium text-[#172B40]">
            {t("Class", "कक्षा")}
          </label>
          <select
            id="reg-class"
            value={classId}
            onChange={(e) => { setClassId(e.target.value); setSectionId(""); setPage(1); }}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-[15px] text-[#172B40]"
          >
            <option value="">{t("All classes", "सभी कक्षाएँ")}</option>
            {(overview?.classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="reg-sec" className="block text-[14px] font-medium text-[#172B40]">
            {t("Section", "सेक्शन")}
          </label>
          <select
            id="reg-sec"
            value={sectionId}
            onChange={(e) => { setSectionId(e.target.value); setPage(1); }}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-[15px] text-[#172B40]"
          >
            <option value="">{t("All sections", "सभी सेक्शन")}</option>
            {sectionsForClass.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="reg-status" className="block text-[14px] font-medium text-[#172B40]">
            {t("Status", "स्थिति")}
          </label>
          <select
            id="reg-status"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-[15px] text-[#172B40]"
          >
            <option value="">{t("All statuses", "सभी स्थितियाँ")}</option>
            <option value="active">{pickText(locale, STUDENT_STATUS_LABELS.active)}</option>
            <option value="withdrawn">{pickText(locale, STUDENT_STATUS_LABELS.withdrawn)}</option>
            <option value="transferred">{pickText(locale, STUDENT_STATUS_LABELS.transferred)}</option>
            <option value="graduated">{pickText(locale, STUDENT_STATUS_LABELS.graduated)}</option>
            <option value="archived">{pickText(locale, STUDENT_STATUS_LABELS.archived)}</option>
          </select>
        </div>
        <div className="flex gap-2">
          <button type="submit" className="flex-1 min-h-[44px] rounded-xl bg-[#183451] px-4 text-[15px] font-semibold text-white hover:bg-[#12273d]">
            {t("Search", "खोजें")}
          </button>
          <button type="button" onClick={resetFilters} className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA]">
            {t("Clear", "हटाएँ")}
          </button>
        </div>
      </form>

      {/* Results */}
      {loading ? (
        <StatePanel kind="loading" title={t("Loading student list…", "छात्र सूची लोड हो रही है…")} />
      ) : items.length === 0 ? (
        hasFilters ? (
          <StatePanel
            kind="no_matches"
            action={
              <button type="button" onClick={resetFilters} className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-5 text-[15px] font-semibold text-[#183451] hover:bg-slate-50">
                {t("Clear filters", "फ़िल्टर हटाएँ")}
              </button>
            }
          />
        ) : setupMissing ? (
          <StatePanel
            kind="empty"
            title={t("Set up the school year before adding students", "छात्र जोड़ने से पहले शैक्षणिक वर्ष तय करें")}
            message={t("Add an active school year, at least one class, and a section first.", "पहले सक्रिय शैक्षणिक वर्ष, कम से कम एक कक्षा और एक सेक्शन जोड़ें।")}
            action={
              <Link href="/admin/academics?tab=years" className="inline-flex min-h-[44px] items-center rounded-xl bg-[#183451] px-5 text-[15px] font-semibold text-white hover:bg-[#12273d]">
                {t("Set up school year", "शैक्षणिक वर्ष बनाएँ")}
              </Link>
            }
          />
        ) : (
          <StatePanel
            kind="empty"
            title={t("No students added yet", "अभी कोई छात्र नहीं जोड़ा गया है")}
            message={t("Add the first student directly, or check a sample spreadsheet under Import students.", "पहला छात्र सीधे जोड़ें या छात्र फ़ाइल जाँच में नमूना फ़ाइल देखें।")}
            action={
              <div className="flex flex-wrap gap-2">
                {overview?.capabilities.canCreate && (
                  <Link href="/staff/registry/new" className="inline-flex min-h-[44px] items-center rounded-xl bg-[#183451] px-5 text-[15px] font-semibold text-white hover:bg-[#12273d]">
                    {t("Add student", "नया छात्र जोड़ें")}
                  </Link>
                )}
                <Link href="/staff/registry/imports" className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-5 text-[15px] font-semibold text-[#183451] hover:bg-slate-50">
                  {t("Check a sample file", "नमूना फ़ाइल जाँचें")}
                </Link>
              </div>
            }
          />
        )
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
            <p className="text-[14px] font-medium text-[#475569]">
              {t(`${totalCount} student${totalCount === 1 ? "" : "s"} found`, `${totalCount} छात्र मिले`)}
            </p>
            <div className="flex items-center gap-2">
              <label htmlFor="reg-sort" className="text-[14px] text-[#475569]">{t("Sort", "क्रम")}</label>
              <select
                id="reg-sort"
                value={sort}
                onChange={(e) => setSort(e.target.value as "full_name" | "admission_no")}
                className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-[14px] text-[#172B40]"
              >
                <option value="full_name">{t("Name", "नाम")}</option>
                <option value="admission_no">{t("Admission number", "प्रवेश संख्या")}</option>
              </select>
              <button
                type="button"
                aria-label={t("Refresh list", "सूची ताज़ा करें")}
                onClick={reloadAll}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-300 text-[#183451] hover:bg-[#F3F6FA]"
              >
                <RefreshCw size={15} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-[15px]">
              <thead className="bg-[#F3F6FA] text-[14px] font-semibold text-[#172B40] border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3">{t("Admission no.", "प्रवेश संख्या")}</th>
                  <th className="px-5 py-3">{t("Student name", "छात्र का नाम")}</th>
                  <th className="px-5 py-3">{t("Class and section", "कक्षा व सेक्शन")}</th>
                  <th className="px-5 py-3">{t("Roll no.", "रोल नंबर")}</th>
                  <th className="px-5 py-3">{t("Status", "स्थिति")}</th>
                  <th className="px-5 py-3 text-right">{t("Record", "विवरण")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F3F6FA]/60">
                    <td className="px-5 py-3.5 font-mono text-[14px] text-[#172B40]">{s.admission_no}</td>
                    <td className="px-5 py-3.5 font-semibold text-[#183451] break-words">{s.full_name}</td>
                    <td className="px-5 py-3.5 text-[#334155]">
                      {s.current_enrolment
                        ? `${s.current_enrolment.class_name || "—"} – ${s.current_enrolment.section_name || "—"}`
                        : t("No active class", "कोई सक्रिय कक्षा नहीं")}
                    </td>
                    <td className="px-5 py-3.5 text-[#334155]">{s.current_enrolment?.roll_no ?? "—"}</td>
                    <td className="px-5 py-3.5">
                      <StatusPill
                        tone={statusTone(s.status)}
                        label={STUDENT_STATUS_LABELS[s.status] ? pickText(locale, STUDENT_STATUS_LABELS[s.status]) : s.status}
                      />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Link href={`/staff/registry/${s.id}`} className="font-semibold text-[#183451] hover:underline whitespace-nowrap">
                        {t("Open record", "रिकॉर्ड खोलें")}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile stacked rows (<768px) */}
          <ul className="md:hidden divide-y divide-slate-100">
            {items.map((s) => (
              <li key={s.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[16px] font-bold text-[#183451] break-words">{s.full_name}</p>
                    <p className="text-[14px] text-[#475569] font-mono">{t("Adm no.", "प्रवेश सं.")} {s.admission_no}</p>
                  </div>
                  <StatusPill
                    tone={statusTone(s.status)}
                    label={STUDENT_STATUS_LABELS[s.status] ? pickText(locale, STUDENT_STATUS_LABELS[s.status]) : s.status}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-[14px] text-[#334155]">
                  <span>
                    {s.current_enrolment
                      ? `${s.current_enrolment.class_name || "—"} – ${s.current_enrolment.section_name || "—"}${s.current_enrolment.roll_no ? ` · ${t("Roll", "रोल")} ${s.current_enrolment.roll_no}` : ""}`
                      : t("No active class", "कोई सक्रिय कक्षा नहीं")}
                  </span>
                  <Link href={`/staff/registry/${s.id}`} className="font-semibold text-[#183451] underline whitespace-nowrap">
                    {t("Open record", "खोलें")}
                  </Link>
                </div>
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
              <p className="text-[14px] text-[#475569]">
                {t(`Page ${page} of ${totalPages}`, `पेज ${page} / ${totalPages}`)}
              </p>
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
    </div>
  );
}
