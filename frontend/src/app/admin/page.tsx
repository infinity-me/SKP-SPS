"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  History,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import { InlineNotice, PageHeader, StatePanel, StatusPill } from "@/components/office/OfficePrimitives";
import {
  describeAuditAction,
  describeAuditEntity,
  formatIndiaDate,
  formatIndiaDateTime,
  humanizeApiError,
} from "@/lib/i18n/school-labels";

interface AdminOverviewData {
  school: { name: string } | null;
  activeAcademicYear: { code: string; starts_on: string; ends_on: string } | null;
  publicSettingsStatus: string | null;
  counts: {
    activeAcademicYears: number;
    classes: number;
    sections: number;
    subjects: number;
    activeMemberships: number;
  };
  checklist: {
    requiredCompletedCount: number;
    requiredTotalCount: number;
    requiredPercentComplete: number;
    items: Array<{
      key: string;
      category: string;
      completed: boolean;
      implemented: boolean;
      title: string;
      titleHi: string;
      href: string | null;
      actionLabel?: string;
      actionLabelHi?: string;
    }>;
  };
}

interface RegistryOverviewData {
  counts: {
    activeStudents: number;
    pendingGuardians: number;
    pendingMergeReviews: number;
  };
  capabilities: { canCreate: boolean; canVerifyGuardians: boolean };
}

interface AuditItem {
  id: string;
  actor_display_name: string | null;
  action: string;
  entity_type: string;
  occurred_at: string;
}

type SectionState<T> =
  | { status: "loading" }
  | { status: "ok"; data: T }
  | { status: "mfa" | "denied" | "error"; message: string; ref?: string };

export default function AdminHomePage() {
  const router = useRouter();
  const { locale, t } = useOfficeLocale();
  const [setupState, setSetupState] = useState<SectionState<AdminOverviewData>>({ status: "loading" });
  const [registryState, setRegistryState] = useState<SectionState<RegistryOverviewData>>({ status: "loading" });
  const [activityState, setActivityState] = useState<SectionState<AuditItem[]>>({ status: "loading" });
  const [searchText, setSearchText] = useState("");

  const loadSetup = useCallback(async (showLoading = true) => {
    if (showLoading) setSetupState({ status: "loading" });
    try {
      const res = await fetch("/api/v1/admin/overview", { credentials: "same-origin", cache: "no-store" });
      const json = (await res.json().catch(() => null)) as (AdminOverviewData & { success?: boolean; code?: string; requestId?: string }) | null;
      if (res.status === 403 && json?.code === "MFA_AAL2_REQUIRED") {
        setSetupState({ status: "mfa", message: humanizeApiError("MFA_AAL2_REQUIRED", locale) });
        return;
      }
      if (res.status === 403) {
        setSetupState({ status: "denied", message: humanizeApiError("FORBIDDEN", locale) });
        return;
      }
      if (!res.ok || !json?.success) {
        setSetupState({ status: "error", message: humanizeApiError(json?.code, locale), ref: json?.requestId });
        return;
      }
      setSetupState({ status: "ok", data: json });
    } catch {
      setSetupState({ status: "error", message: humanizeApiError("NETWORK_ERROR", locale) });
    }
  }, [locale]);

  const loadRegistry = useCallback(async (showLoading = true) => {
    if (showLoading) setRegistryState({ status: "loading" });
    try {
      const res = await fetch("/api/v1/registry/overview", { credentials: "same-origin", cache: "no-store" });
      const json = (await res.json().catch(() => null)) as (RegistryOverviewData & { success?: boolean; code?: string; requestId?: string }) | null;
      if (res.status === 403) {
        setRegistryState({ status: "denied", message: humanizeApiError("FORBIDDEN", locale) });
        return;
      }
      if (!res.ok || !json?.success) {
        setRegistryState({ status: "error", message: humanizeApiError(json?.code, locale), ref: json?.requestId });
        return;
      }
      setRegistryState({ status: "ok", data: json });
    } catch {
      setRegistryState({ status: "error", message: humanizeApiError("NETWORK_ERROR", locale) });
    }
  }, [locale]);

  const loadActivity = useCallback(async (showLoading = true) => {
    if (showLoading) setActivityState({ status: "loading" });
    try {
      const res = await fetch("/api/v1/admin/audit?limit=5", { credentials: "same-origin", cache: "no-store" });
      const json = (await res.json().catch(() => null)) as { success?: boolean; code?: string; requestId?: string; items?: AuditItem[] } | null;
      if (res.status === 403 && json?.code === "MFA_AAL2_REQUIRED") {
        setActivityState({ status: "mfa", message: humanizeApiError("MFA_AAL2_REQUIRED", locale) });
        return;
      }
      if (res.status === 403) {
        setActivityState({ status: "denied", message: humanizeApiError("FORBIDDEN", locale) });
        return;
      }
      if (!res.ok || !json?.success) {
        setActivityState({ status: "error", message: humanizeApiError(json?.code, locale), ref: json?.requestId });
        return;
      }
      setActivityState({ status: "ok", data: json.items ?? [] });
    } catch {
      setActivityState({ status: "error", message: humanizeApiError("NETWORK_ERROR", locale) });
    }
  }, [locale]);

  useEffect(() => {
    // Load each area independently so a failure in one never hides the rest of Home!
    const timer = window.setTimeout(() => {
      void loadSetup(false);
      void loadRegistry(false);
      void loadActivity(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSetup, loadRegistry, loadActivity]);

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchText.trim();
    try {
      if (q) window.sessionStorage.setItem("skp_registry_pending_search", q);
      else window.sessionStorage.removeItem("skp_registry_pending_search");
    } catch {
      // Proceed to student list safely.
    }
    router.push("/staff/registry");
  };

  const nextRequiredStep =
    setupState.status === "ok"
      ? setupState.data.checklist.items.find((i) => i.category === "required" && !i.completed && i.href)
      : null;
  const setupIncomplete =
    setupState.status === "ok" &&
    setupState.data.checklist.requiredCompletedCount < setupState.data.checklist.requiredTotalCount;
  const schoolName = setupState.status === "ok" ? setupState.data.school?.name || "SKP Sainik Public School" : "SKP Sainik Public School";
  const activeYear = setupState.status === "ok" ? setupState.data.activeAcademicYear : null;

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title={schoolName}
        description={
          activeYear
            ? `${t("Active school year", "सक्रिय शैक्षणिक वर्ष")}: ${activeYear.code} (${formatIndiaDate(activeYear.starts_on, locale)} – ${formatIndiaDate(activeYear.ends_on, locale)})`
            : setupState.status === "ok"
            ? t("Set up the school year before adding students.", "छात्र जोड़ने से पहले शैक्षणिक वर्ष तय करें।")
            : t("School office home", "स्कूल कार्यालय होम")
        }
        action={
          setupIncomplete && nextRequiredStep?.href ? (
            <Link
              href={nextRequiredStep.href}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#183451] px-5 py-2.5 text-[15px] font-semibold text-white hover:bg-[#12273d]"
            >
              <span>{t("Finish school setup", "स्कूल सेटअप पूरा करें")}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          ) : (
            <Link
              href="/staff/registry/new"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#183451] px-5 py-2.5 text-[15px] font-semibold text-white hover:bg-[#12273d]"
            >
              <UserPlus size={16} aria-hidden="true" />
              <span>{t("Add student", "नया छात्र जोड़ें")}</span>
            </Link>
          )
        }
      />

      {/* Setup attention banner (when required school setup steps remain) */}
      {setupState.status === "mfa" && (
        <StatePanel kind="mfa" nextPath="/admin" message={setupState.message} />
      )}

      {setupState.status === "error" && (
        <StatePanel
          kind="error"
          title={t("School setup status could not be loaded", "स्कूल सेटअप स्थिति लोड नहीं हो सकी")}
          message={setupState.message}
          supportRef={setupState.ref}
          onRetry={() => void loadSetup(true)}
        />
      )}

      {setupState.status === "ok" && setupIncomplete && (
        <section aria-labelledby="setup-next-heading" className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <StatusPill
                tone="warn"
                label={t(
                  `${setupState.data.checklist.requiredCompletedCount} of ${setupState.data.checklist.requiredTotalCount} required steps done`,
                  `${setupState.data.checklist.requiredTotalCount} में से ${setupState.data.checklist.requiredCompletedCount} आवश्यक चरण पूर्ण`
                )}
              />
              <h2 id="setup-next-heading" className="text-[20px] font-bold text-[#183451] pt-1">
                {t("Finish school setup", "स्कूल सेटअप पूरा करें")}
              </h2>
              <p className="text-[15px] text-[#475569]">
                {nextRequiredStep
                  ? `${t("Next step", "अगला कदम")}: ${locale === "hi" ? nextRequiredStep.titleHi : nextRequiredStep.title}`
                  : t("Open the checklist to complete remaining steps.", "बाक़ी कदम पूरे करने के लिए सेटअप सूची खोलें।")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {nextRequiredStep?.href && (
                <Link
                  href={nextRequiredStep.href}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#183451] px-5 py-2.5 text-[15px] font-semibold text-white hover:bg-[#12273d]"
                >
                  {locale === "hi" ? nextRequiredStep.actionLabelHi || "आगे बढ़ें" : nextRequiredStep.actionLabel || "Continue"}
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              )}
              <Link
                href="/admin/setup"
                className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-[15px] font-semibold text-[#183451] hover:bg-slate-50"
              >
                {t("View checklist", "सेटअप सूची देखें")}
              </Link>
            </div>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
            <div
              className="h-full rounded-full bg-[#183451] transition-all"
              style={{ width: `${setupState.data.checklist.requiredPercentComplete}%` }}
            />
          </div>
        </section>
      )}

      {/* Find a student — primary everyday office action */}
      {registryState.status !== "denied" && (
        <section aria-labelledby="quick-search-heading" className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
          <h2 id="quick-search-heading" className="text-[18px] font-bold text-[#183451]">
            {t("Find a student", "छात्र खोजें")}
          </h2>
          <form onSubmit={handleQuickSearch} className="flex flex-col sm:flex-row gap-3">
            <label htmlFor="home-student-search" className="sr-only">
              {t("Student name or admission number", "छात्र का नाम या प्रवेश संख्या")}
            </label>
            <div className="relative flex-1">
              <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#64748B]" aria-hidden="true" />
              <input
                id="home-student-search"
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={t("Search by name or admission number", "नाम या प्रवेश संख्या से खोजें")}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 text-[15px] text-[#172B40] placeholder:text-[#64748B] focus:border-[#183451]"
              />
            </div>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-[#183451] px-6 text-[15px] font-semibold text-white hover:bg-[#12273d]"
            >
              {t("Search students", "खोजें")}
            </button>
          </form>
        </section>
      )}

      {/* Key numbers — strictly honest, independent loading/failure */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <SummaryTile
          label={t("Enrolled students", "नामांकित छात्र")}
          icon={<Users size={18} className="text-[#183451]" aria-hidden="true" />}
          state={
            registryState.status === "ok"
              ? { kind: "value", value: String(registryState.data.counts.activeStudents) }
              : registryState.status === "loading"
              ? { kind: "loading" }
              : registryState.status === "denied"
              ? { kind: "hidden" }
              : { kind: "unavailable" }
          }
          href="/staff/registry"
          linkLabel={t("Open list", "सूची देखें")}
        />
        <SummaryTile
          label={t("Parents waiting for review", "जाँच की प्रतीक्षा में अभिभावक")}
          icon={<ShieldCheck size={18} className="text-[#183451]" aria-hidden="true" />}
          state={
            registryState.status === "ok"
              ? { kind: "value", value: String(registryState.data.counts.pendingGuardians) }
              : registryState.status === "loading"
              ? { kind: "loading" }
              : registryState.status === "denied"
              ? { kind: "hidden" }
              : { kind: "unavailable" }
          }
          href="/staff/registry/guardians"
          linkLabel={t("Review", "जाँचें")}
        />
        <SummaryTile
          label={t("Classes", "कक्षाएँ")}
          icon={<CalendarDays size={18} className="text-[#183451]" aria-hidden="true" />}
          state={
            setupState.status === "ok"
              ? { kind: "value", value: String(setupState.data.counts.classes) }
              : setupState.status === "loading"
              ? { kind: "loading" }
              : setupState.status === "denied"
              ? { kind: "hidden" }
              : { kind: "unavailable" }
          }
          href="/admin/academics?tab=classes"
          linkLabel={t("Manage", "प्रबंधन")}
        />
        <SummaryTile
          label={t("Active staff accounts", "सक्रिय स्टाफ़ खाते")}
          icon={<CheckCircle2 size={18} className="text-[#183451]" aria-hidden="true" />}
          state={
            setupState.status === "ok"
              ? { kind: "value", value: String(setupState.data.counts.activeMemberships) }
              : setupState.status === "loading"
              ? { kind: "loading" }
              : setupState.status === "denied"
              ? { kind: "hidden" }
              : { kind: "unavailable" }
          }
          href="/admin/roles"
          linkLabel={t("View access", "अधिकार देखें")}
        />
      </div>

      {/* Registry error notice (independent of setup!) */}
      {registryState.status === "error" && (
        <StatePanel
          kind="error"
          title={t("Student totals could not be loaded", "छात्र संख्या लोड नहीं हो सकी")}
          message={registryState.message}
          supportRef={registryState.ref}
          onRetry={() => void loadRegistry(true)}
        />
      )}

      {/* Helpful actions + recent activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section aria-labelledby="quick-links-heading" className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h2 id="quick-links-heading" className="text-[18px] font-bold text-[#183451]">
            {t("Common tasks", "सामान्य कार्य")}
          </h2>
          <div className="divide-y divide-slate-100">
            {[
              { href: "/admin/institution", icon: Building2, title: t("School profile", "स्कूल विवरण"), desc: t("Name, address, contact details, and public visibility.", "नाम, पता, संपर्क और वेबसाइट प्रकाशन स्थिति।") },
              { href: "/admin/academics", icon: CalendarDays, title: t("School year & classes", "शैक्षणिक वर्ष व कक्षाएँ"), desc: t("Set up sessions, classes, sections, and subjects.", "वर्ष, कक्षाएँ, सेक्शन और विषय तय करें।") },
              { href: "/staff/registry", icon: Users, title: t("Students", "छात्र"), desc: t("Find pupils, add records, check parents, and print registers.", "छात्र खोजें, जोड़ें, अभिभावक जाँचें व रिपोर्ट प्रिंट करें।") },
              { href: "/admin/roles", icon: ShieldCheck, title: t("Staff access", "स्टाफ़ अधिकार"), desc: t("See what each school role is allowed to do.", "देखें किस भूमिका को क्या अधिकार हैं।") },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex items-start gap-3 py-3.5 hover:bg-[#F3F6FA] -mx-2 px-2 rounded-lg transition-colors"
                >
                  <Icon size={18} className="text-[#183451] mt-1 shrink-0" aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-semibold text-[#183451]">{item.title}</p>
                    <p className="text-[14px] text-[#475569]">{item.desc}</p>
                  </div>
                  <ArrowRight size={16} className="text-[#64748B] mt-1 shrink-0" aria-hidden="true" />
                </Link>
              );
            })}
          </div>
          <InlineNotice tone="info">
            {t(
              "Student file import is deferred by school decision. Real students can be added through the panel later.",
              "स्कूल के निर्णय से छात्र फ़ाइल आयात बाद के लिए टाला गया है। वास्तविक छात्र बाद में इसी पैनल से जोड़े जा सकेंगे।"
            )}
          </InlineNotice>
        </section>

        <section aria-labelledby="recent-activity-heading" className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 id="recent-activity-heading" className="text-[18px] font-bold text-[#183451] flex items-center gap-2">
              <History size={18} aria-hidden="true" />
              {t("Recent activity", "हाल की गतिविधि")}
            </h2>
            <Link href="/admin/audit" className="text-[14px] font-semibold text-[#183451] hover:underline">
              {t("View all", "सभी देखें")}
            </Link>
          </div>
          {activityState.status === "loading" && (
            <p className="text-[15px] text-[#475569]">{t("Loading recent changes…", "हाल के बदलाव लोड हो रहे हैं…")}</p>
          )}
          {activityState.status === "mfa" && (
            <StatePanel kind="mfa" nextPath="/admin" message={activityState.message} />
          )}
          {activityState.status === "denied" && (
            <p className="text-[14px] text-[#475569]">{t("Activity history is restricted to authorised staff.", "गतिविधि इतिहास केवल अनुमत स्टाफ़ के लिए है।")}</p>
          )}
          {activityState.status === "error" && (
            <StatePanel kind="error" message={activityState.message} supportRef={activityState.ref} onRetry={() => void loadActivity(true)} />
          )}
          {activityState.status === "ok" && activityState.data.length === 0 && (
            <p className="text-[14px] text-[#475569]">{t("No changes have been recorded yet.", "अभी कोई बदलाव दर्ज नहीं हुआ है।")}</p>
          )}
          {activityState.status === "ok" && activityState.data.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {activityState.data.map((row) => (
                <li key={row.id} className="py-3 space-y-0.5">
                  <p className="text-[15px] font-semibold text-[#172B40]">
                    {describeAuditAction(row.action, locale)}
                  </p>
                  <p className="text-[13px] text-[#475569]">
                    {describeAuditEntity(row.entity_type, locale)} ·{" "}
                    {row.actor_display_name || t("School system", "स्कूल प्रणाली")} ·{" "}
                    {formatIndiaDateTime(row.occurred_at, locale)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function SummaryTile({
  label,
  icon,
  state,
  href,
  linkLabel,
}: {
  label: string;
  icon: React.ReactNode;
  state: { kind: "value"; value: string } | { kind: "loading" } | { kind: "unavailable" } | { kind: "hidden" };
  href: string;
  linkLabel: string;
}) {
  const { t } = useOfficeLocale();
  if (state.kind === "hidden") return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[14px] font-medium text-[#475569]">{label}</span>
        {icon}
      </div>
      <div className="flex items-end justify-between gap-2">
        <span className="text-[28px] font-bold leading-none text-[#183451]">
          {state.kind === "value" ? state.value : state.kind === "loading" ? "…" : t("Unavailable", "अनुपलब्ध")}
        </span>
        <Link href={href} className="text-[14px] font-semibold text-[#183451] hover:underline whitespace-nowrap">
          {linkLabel}
        </Link>
      </div>
    </div>
  );
}
