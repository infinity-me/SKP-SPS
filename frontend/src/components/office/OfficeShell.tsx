"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Home,
  Users,
  Building2,
  ShieldCheck,
  History,
  Settings,
  Menu,
  X,
  LogOut,
  ExternalLink,
  KeyRound,
  ChevronDown,
  Globe,
  UserPlus,
  ArrowRightLeft,
  UploadCloud,
  FileSpreadsheet,
  CheckSquare,
  CalendarDays,
  Landmark,
  ReceiptIndianRupee,
  MessageSquare,
  Bot,
} from "lucide-react";
import { OfficeLocaleProvider, useOfficeLocale } from "./LocaleContext";
import { NAV_LABELS, pickText, roleDisplayName } from "@/lib/i18n/school-labels";
import { broadcastAuthStateChange, subscribeAuthStateChange } from "@/lib/auth/notify-tabs";

interface MeSummary {
  profile: { displayName: string; locale: string } | null;
  activeRoles: string[];
  permissions: string[];
  permissionsLoaded: boolean;
  mfaSatisfied: boolean;
}

const noopSubscribe = () => () => {};
const getIsTestHost = () => {
  const host = window.location.hostname;
  return host.includes("workers.dev") || host === "127.0.0.1" || host === "localhost";
};

function OfficeShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { locale, setLocale, t } = useOfficeLocale();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const isTestSite = useSyncExternalStore(noopSubscribe, getIsTestHost, () => false);
  const [me, setMe] = useState<MeSummary | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/v1/me", { credentials: "same-origin", cache: "no-store" }),
      fetch("/api/v1/me/permissions", { credentials: "same-origin", cache: "no-store" }),
    ])
      .then(async ([meRes, permRes]) => {
        if (!active) return;
        const meJson = meRes.ok
          ? ((await meRes.json().catch(() => null)) as {
              profile?: { displayName: string; locale: string } | null;
              activeRoles?: string[];
              mfa?: { satisfied?: boolean };
            } | null)
          : null;
        const permJson = permRes.ok
          ? ((await permRes.json().catch(() => null)) as {
              bySchool?: Array<{ codes?: string[] }>;
              grants?: Array<{ codes?: string[] }>;
            } | null)
          : null;
        const fromBySchool = (permJson?.bySchool ?? []).flatMap((s) => s.codes ?? []);
        const fromGrants = (permJson?.grants ?? []).flatMap((g) => g.codes ?? []);
        const flatPerms = Array.from(new Set([...fromBySchool, ...fromGrants]));
        if (meJson) {
          setMe({
            profile: meJson.profile ?? null,
            activeRoles: meJson.activeRoles ?? [],
            permissions: flatPerms,
            permissionsLoaded: Boolean(permRes.ok && permJson),
            mfaSatisfied: Boolean(meJson.mfa?.satisfied),
          });
        }
      })
      .catch(() => {
        // Shell still renders safely if background profile fetch fails.
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return subscribeAuthStateChange((ev) => {
      if (ev === "logout") {
        router.replace("/login?reason=session_expired");
      } else {
        router.refresh();
      }
    });
  }, [router]);

  const hasAny = (list: string[]) =>
    !me || !me.permissionsLoaded ? true : list.some((p) => me.permissions.includes(p));
  const hasAnyStrict = (list: string[]) =>
    Boolean(me && me.permissionsLoaded && list.some((p) => me.permissions.includes(p)));

  const canSeeManagement = hasAnyStrict(["reports.management", "approvals.decide", "results.review", "results.publish"]);
  const canSeeFrontOffice = hasAnyStrict(["front_office.read", "front_office.manage", "gate.pickup.verify"]);
  const canSeeHrDept = hasAnyStrict(["hr.read", "hr.employee.read", "hr.employee.manage", "hr.attendance.manage", "hr.leave.approve"]);
  const canSeePayroll = hasAnyStrict(["payroll.prepare", "payroll.review", "payroll.approve", "payroll.release"]);
  const canSeeLibrary = hasAnyStrict(["library.read", "library.circulate", "library.catalog"]);
  const canSeeTransport = hasAnyStrict(["transport.read", "transport.read_assigned", "transport.operate", "transport.assign"]);
  const canSeeInventory = hasAnyStrict(["inventory.read", "inventory.move", "purchasing.request", "purchasing.approve", "purchasing.receive", "store.manage"]);
  const canSeeHostel = hasAnyStrict(["hostel.read", "hostel.warden", "hostel.allocate"]);
  const canSeeHealth = hasAnyStrict(["health.notes.read"]);
  const canSeeCounselling = hasAnyStrict(["counselling.read"]);
  const canSeeCertificates = hasAnyStrict(["certificates.read", "certificates.draft", "certificates.approve", "certificates.revoke"]);
  const canSeeActivities = hasAnyStrict(["activities.manage", "alumni.manage"]);
  const canSeeComplaints = hasAnyStrict(["cases.family.handle"]);
  const canSeeDeptControls = hasAnyStrict(["settings.manage"]);

  const canSeeAdminHome = hasAny(["settings.manage", "reports.management", "audit.read", "roles.assign"]);
  const canSeeStudents = hasAny(["students.read", "records.read_all", "records.write_registry", "guardians.verify"]);
  const canWriteStudents = hasAny(["students.create", "records.write_registry"]);
  const canVerifyGuardians = hasAny(["guardians.verify", "records.write_registry"]);
  const canSeeSetup = hasAny(["settings.manage", "reports.management"]);
  const canSeeRoles = hasAny(["roles.assign", "audit.read", "settings.manage"]);
  const canSeeActivity = hasAny(["audit.read"]);
  const canSeeSettings = hasAny(["settings.manage"]);
  const canSeeCms = hasAny(["cms.edit", "cms.review", "cms.publish"]);
  const canSeeAssistant = hasAny(["bot.draft", "bot.approve", "cms.edit", "cms.publish"]);
  const canSeeComms = hasAny(["comms.author", "comms.approve", "comms.delivery.read", "comms.preferences.manage", "handoffs.manage"]);
  const canSeeAdmissions = hasAny(["admission.review", "admission.decide", "admission.enrol"]);
  const canSeeHr = hasAny(["hr.read", "hr.manage"]);
  const canSeeFinance = hasAny([
    "fees.read",
    "fees.verify",
    "fees.collect",
    "fees.generate",
    "finance.destination.change",
    "finance.destination.approve",
    "fees.close_period",
  ]);
  const inFinance =
    pathname.startsWith("/staff/finance") ||
    pathname.startsWith("/admin/fees") ||
    pathname.startsWith("/admin/settings/finance");

  const inStudents = pathname.startsWith("/staff/registry");
  const inSetup =
    pathname.startsWith("/admin/setup") ||
    pathname.startsWith("/admin/institution") ||
    pathname.startsWith("/admin/academics");

  const handleSignOut = async (scope: "local" | "global") => {
    setUserMenuOpen(false);
    try {
      await fetch(`/api/v1/auth/logout?scope=${scope}`, {
        method: "POST",
        credentials: "same-origin",
      });
    } catch {
      // Clear local state and return to login even on transient errors.
    }
    try {
      window.localStorage.removeItem("token");
      window.localStorage.removeItem("user");
      window.sessionStorage.clear();
    } catch {
      // Ignore storage access errors.
    }
    broadcastAuthStateChange("logout");
    router.replace("/login");
  };

  const navLinkClass = (active: boolean) =>
    `flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#183451] ${
      active
        ? "bg-[#183451] text-white font-semibold"
        : "text-[#172B40] hover:bg-[#F3F6FA]"
    }`;

  const subLinkClass = (active: boolean) =>
    `flex min-h-[40px] items-center gap-2.5 rounded-lg px-3 py-2 text-[14px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#183451] ${
      active
        ? "bg-[#E8EEF5] text-[#183451] font-semibold"
        : "text-[#334155] hover:bg-[#F3F6FA] hover:text-[#183451]"
    }`;

  const displayName = me?.profile?.displayName || t("Staff member", "स्टाफ़ सदस्य");
  const primaryRoleLabel =
    me && me.activeRoles.length > 0
      ? roleDisplayName(me.activeRoles[0], locale)
      : "";

  return (
    <div className="min-h-screen bg-[#F3F6FA] text-[#172B40] overflow-x-hidden">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <button
          type="button"
          aria-label={pickText(locale, NAV_LABELS.closeMenu)}
          className="fixed inset-0 z-40 bg-[#183451]/40 lg:hidden print:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Persistent sidebar (desktop) / slide-over drawer (mobile & tablet <1024px) */}
      <aside
        aria-label={t("School office navigation", "स्कूल कार्यालय नेविगेशन")}
        className={`fixed left-0 top-0 z-50 flex h-screen w-72 flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:translate-x-0 print:hidden ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <Link
            href={canSeeAdminHome ? "/admin" : "/staff/registry"}
            onClick={() => setSidebarOpen(false)}
            className="flex items-center gap-3 min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#183451]"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/logo-transparent.svg?v=3"
              alt=""
              width={40}
              height={40}
              className="h-10 w-10 shrink-0 rounded-full object-contain bg-white border border-slate-200 p-0.5"
            />
            <div className="min-w-0">
              <p className="text-[15px] font-bold leading-snug text-[#183451] truncate">
                SKP Sainik Public School
              </p>
              <p className="text-[13px] text-[#475569] leading-tight">
                {t("Office workspace", "कार्यालय कार्यक्षेत्र")}
              </p>
            </div>
          </Link>
          <button
            type="button"
            aria-label={pickText(locale, NAV_LABELS.closeMenu)}
            onClick={() => setSidebarOpen(false)}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#475569] hover:bg-[#F3F6FA] lg:hidden"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5">
          {canSeeAdminHome && (
            <Link
              href="/admin"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname === "/admin")}
            >
              <Home size={18} aria-hidden="true" />
              <span>{pickText(locale, NAV_LABELS.home)}</span>
            </Link>
          )}

          {canSeeStudents && (
            <div className="space-y-1">
              <Link
                href="/staff/registry"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(inStudents)}
              >
                <Users size={18} aria-hidden="true" />
                <span>{pickText(locale, NAV_LABELS.students)}</span>
              </Link>
              <div className="ml-5 border-l border-slate-200 pl-3 space-y-0.5">
                <Link href="/staff/registry" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname === "/staff/registry")}>
                  <Users size={15} aria-hidden="true" />
                  <span>{pickText(locale, NAV_LABELS.directory)}</span>
                </Link>
                {canWriteStudents && (
                  <Link href="/staff/registry/new" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname === "/staff/registry/new")}>
                    <UserPlus size={15} aria-hidden="true" />
                    <span>{pickText(locale, NAV_LABELS.addStudent)}</span>
                  </Link>
                )}
                {canVerifyGuardians && (
                  <Link href="/staff/registry/guardians" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname === "/staff/registry/guardians")}>
                    <ShieldCheck size={15} aria-hidden="true" />
                    <span>{pickText(locale, NAV_LABELS.guardians)}</span>
                  </Link>
                )}
                {canWriteStudents && (
                  <Link href="/staff/registry/transitions" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname === "/staff/registry/transitions")}>
                    <ArrowRightLeft size={15} aria-hidden="true" />
                    <span>{pickText(locale, NAV_LABELS.transitions)}</span>
                  </Link>
                )}
                {canWriteStudents && (
                  <Link href="/staff/registry/imports" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname === "/staff/registry/imports")}>
                    <UploadCloud size={15} aria-hidden="true" />
                    <span>{pickText(locale, NAV_LABELS.imports)}</span>
                  </Link>
                )}
                <Link href="/staff/registry/reports" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname === "/staff/registry/reports")}>
                  <FileSpreadsheet size={15} aria-hidden="true" />
                  <span>{pickText(locale, NAV_LABELS.reports)}</span>
                </Link>
              </div>
            </div>
          )}

          {canSeeSetup && (
            <div className="space-y-1">
              <Link
                href="/admin/setup"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(inSetup)}
              >
                <Building2 size={18} aria-hidden="true" />
                <span>{pickText(locale, NAV_LABELS.schoolSetup)}</span>
              </Link>
              <div className="ml-5 border-l border-slate-200 pl-3 space-y-0.5">
                <Link href="/admin/setup" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname === "/admin/setup")}>
                  <CheckSquare size={15} aria-hidden="true" />
                  <span>{pickText(locale, NAV_LABELS.setupChecklist)}</span>
                </Link>
                <Link href="/admin/institution" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname === "/admin/institution")}>
                  <Building2 size={15} aria-hidden="true" />
                  <span>{pickText(locale, NAV_LABELS.schoolProfile)}</span>
                </Link>
                <Link href="/admin/academics" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname === "/admin/academics")}>
                  <CalendarDays size={15} aria-hidden="true" />
                  <span>{pickText(locale, NAV_LABELS.academics)}</span>
                </Link>
              </div>
            </div>
          )}

          {canSeeCms && (
            <div className="space-y-1">
              <Link
                href="/cms/pages"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname.startsWith("/cms") && !pathname.startsWith("/cms/assistant"))}
              >
                <Globe size={18} aria-hidden="true" />
                <span>{t("Website", "वेबसाइट")}</span>
              </Link>
              {canSeeAssistant && (
                <div className="ml-5 border-l border-slate-200 pl-3 space-y-0.5">
                  <Link
                    href="/cms/assistant"
                    onClick={() => setSidebarOpen(false)}
                    className={subLinkClass(pathname.startsWith("/cms/assistant"))}
                  >
                    <Bot size={15} aria-hidden="true" />
                    <span>{t("Assistant answers", "सहायक उत्तर")}</span>
                  </Link>
                </div>
              )}
            </div>
          )}

          {!canSeeCms && canSeeAssistant && (
            <Link
              href="/cms/assistant"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname.startsWith("/cms/assistant"))}
            >
              <Bot size={18} aria-hidden="true" />
              <span>{t("Assistant answers", "सहायक उत्तर")}</span>
            </Link>
          )}

          {canSeeComms && (
            <Link
              href="/staff/communications"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname.startsWith("/staff/communications"))}
            >
              <MessageSquare size={18} aria-hidden="true" />
              <span>{t("Messages & inbox", "संदेश व इनबॉक्स")}</span>
            </Link>
          )}

          {canSeeAdmissions && (
            <Link
              href="/staff/admissions"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname.startsWith("/staff/admissions"))}
            >
              <CheckSquare size={18} aria-hidden="true" />
              <span>{t("Admissions", "प्रवेश")}</span>
            </Link>
          )}

          {canSeeFinance && (
            <div className="space-y-1">
              <Link
                href="/staff/finance"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(inFinance)}
              >
                <ReceiptIndianRupee size={18} aria-hidden="true" />
                <span>{t("Fees & accounts", "फ़ीस व लेखा")}</span>
              </Link>
              <div className="ml-5 border-l border-slate-200 pl-3 space-y-0.5">
                <Link href="/staff/finance" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname === "/staff/finance")}>
                  <ReceiptIndianRupee size={15} aria-hidden="true" />
                  <span>{t("Verify payments", "भुगतान सत्यापन")}</span>
                </Link>
                <Link href="/admin/fees" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname === "/admin/fees")}>
                  <FileSpreadsheet size={15} aria-hidden="true" />
                  <span>{t("Fee plans & bills", "फ़ीस योजना व बिल")}</span>
                </Link>
                <Link href="/admin/settings/finance/destinations" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname.startsWith("/admin/settings/finance"))}>
                  <Landmark size={15} aria-hidden="true" />
                  <span>{t("Receiving accounts", "प्राप्ति बैंक खाते")}</span>
                </Link>
              </div>
            </div>
          )}

          {canSeeManagement && (
            <Link
              href="/management"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname.startsWith("/management"))}
            >
              <CheckSquare size={18} aria-hidden="true" />
              <span>{t("Management overview", "प्रबंधन सारांश")}</span>
            </Link>
          )}

          {(canSeeFrontOffice || canSeeHrDept || canSeePayroll || canSeeLibrary || canSeeTransport || canSeeInventory || canSeeHostel || canSeeHealth || canSeeCounselling || canSeeCertificates || canSeeActivities || canSeeComplaints || canSeeDeptControls) && (
            <div className="pt-2 pb-1 space-y-0.5">
              <p className="px-3.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {t("Departments", "विभाग")}
              </p>
              {canSeeFrontOffice && <Link href="/staff/front-office" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname.startsWith("/staff/front-office"))}>{t("Front office & gate", "फ़्रंट डेस्क व गेट")}</Link>}
              {canSeeHrDept && <Link href="/staff/hr" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname.startsWith("/staff/hr"))}>{t("HR & staff", "मानव संसाधन")}</Link>}
              {canSeePayroll && <Link href="/staff/payroll" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname.startsWith("/staff/payroll"))}>{t("Payroll", "वेतन")}</Link>}
              {canSeeLibrary && <Link href="/staff/library" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname.startsWith("/staff/library"))}>{t("Library", "पुस्तकालय")}</Link>}
              {canSeeTransport && <Link href="/staff/transport" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname.startsWith("/staff/transport"))}>{t("Transport", "परिवहन")}</Link>}
              {canSeeInventory && <Link href="/staff/inventory" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname.startsWith("/staff/inventory"))}>{t("Inventory & POs", "इन्वेंटरी व ख़रीद")}</Link>}
              {canSeeHostel && <Link href="/staff/hostel" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname.startsWith("/staff/hostel"))}>{t("Hostel", "छात्रावास")}</Link>}
              {canSeeHealth && <Link href="/staff/health" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname.startsWith("/staff/health"))}>{t("Health desk", "स्वास्थ्य डेस्क")}</Link>}
              {canSeeCounselling && <Link href="/staff/counselling" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname.startsWith("/staff/counselling"))}>{t("Counselling desk", "परामर्श डेस्क")}</Link>}
              {canSeeCertificates && <Link href="/staff/certificates" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname.startsWith("/staff/certificates"))}>{t("Certificates", "प्रमाणपत्र")}</Link>}
              {canSeeActivities && <Link href="/staff/activities" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname.startsWith("/staff/activities"))}>{t("Clubs & alumni", "क्लब व पूर्व छात्र")}</Link>}
              {canSeeComplaints && <Link href="/staff/complaints" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname.startsWith("/staff/complaints"))}>{t("Complaints", "शिकायतें")}</Link>}
              {canSeeDeptControls && <Link href="/staff/departments" onClick={() => setSidebarOpen(false)} className={subLinkClass(pathname.startsWith("/staff/departments"))}>{t("Module controls", "मॉड्यूल नियंत्रण")}</Link>}
            </div>
          )}

          {(canSeeAdmissions || canSeeHr) && (
            <Link
              href="/staff/operations"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname.startsWith("/staff/operations"))}
            >
              <CalendarDays size={18} aria-hidden="true" />
              <span>{t("Enquiries & staff", "पूछताछ व भर्ती")}</span>
            </Link>
          )}

          {canSeeRoles && (
            <Link
              href="/admin/roles"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname === "/admin/roles")}
            >
              <ShieldCheck size={18} aria-hidden="true" />
              <span>{pickText(locale, NAV_LABELS.staffAccess)}</span>
            </Link>
          )}

          {canSeeActivity && (
            <Link
              href="/admin/audit"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname === "/admin/audit")}
            >
              <History size={18} aria-hidden="true" />
              <span>{pickText(locale, NAV_LABELS.activity)}</span>
            </Link>
          )}

          {canSeeSettings && (
            <Link
              href="/admin/settings"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname === "/admin/settings")}
            >
              <Settings size={18} aria-hidden="true" />
              <span>{pickText(locale, NAV_LABELS.settings)}</span>
            </Link>
          )}
        </nav>

        <div className="border-t border-slate-200 p-3 space-y-1">
          <Link
            href="/"
            className="flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-[14px] font-medium text-[#334155] hover:bg-[#F3F6FA] hover:text-[#183451] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#183451]"
          >
            <ExternalLink size={17} aria-hidden="true" />
            <span>{pickText(locale, NAV_LABELS.viewWebsite)}</span>
          </Link>
        </div>
      </aside>

      {/* Main Content */}
      <div className="lg:pl-72 flex min-h-screen flex-col">
        <header className="sticky top-0 z-30 flex min-h-[68px] flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2 sm:px-6 print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              aria-label={pickText(locale, NAV_LABELS.menu)}
              onClick={() => setSidebarOpen(true)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 text-[#183451] hover:bg-[#F3F6FA] lg:hidden focus-visible:outline-2 focus-visible:outline-[#183451]"
            >
              <Menu size={20} aria-hidden="true" />
            </button>
            <div className="hidden sm:block h-7 w-1 rounded-full bg-[#C59B27]" aria-hidden="true" />
            <span className="font-semibold text-[15px] text-[#183451] truncate">
              SKP Sainik Public School
            </span>
            {isTestSite && (
              <span className="inline-flex items-center rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[12px] font-semibold text-amber-900 whitespace-nowrap">
                {pickText(locale, NAV_LABELS.testSite)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Single-language switcher */}
            <button
              type="button"
              aria-label={locale === "en" ? "Switch language to Hindi" : "Switch language to English"}
              onClick={() => setLocale(locale === "en" ? "hi" : "en")}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#183451]"
            >
              <Globe size={16} aria-hidden="true" />
              <span>{locale === "en" ? "हिन्दी" : "English"}</span>
            </button>

            {/* User account menu */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
                onClick={() => setUserMenuOpen((o) => !o)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-left hover:bg-[#F3F6FA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#183451]"
              >
                <span className="hidden sm:flex flex-col leading-tight">
                  <span className="text-[14px] font-semibold text-[#172B40] max-w-[160px] truncate">{displayName}</span>
                  {primaryRoleLabel && <span className="text-[12px] text-[#475569]">{primaryRoleLabel}</span>}
                </span>
                <span className="sm:hidden text-[14px] font-semibold text-[#172B40]">{t("Account", "खाता")}</span>
                <ChevronDown size={15} className="text-[#475569]" aria-hidden="true" />
              </button>

              {userMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-lg space-y-1"
                >
                  <div className="border-b border-slate-100 px-3 py-2">
                    <p className="text-[14px] font-semibold text-[#172B40] truncate">{displayName}</p>
                    {primaryRoleLabel && <p className="text-[13px] text-[#475569]">{primaryRoleLabel}</p>}
                  </div>
                  <Link
                    role="menuitem"
                    href="/auth/mfa"
                    onClick={() => setUserMenuOpen(false)}
                    className="flex min-h-[40px] items-center gap-2.5 rounded-lg px-3 py-2 text-[14px] text-[#172B40] hover:bg-[#F3F6FA]"
                  >
                    <ShieldCheck size={16} aria-hidden="true" />
                    {pickText(locale, NAV_LABELS.accountSecurity)}
                  </Link>
                  <Link
                    role="menuitem"
                    href="/auth/activate"
                    onClick={() => setUserMenuOpen(false)}
                    className="flex min-h-[40px] items-center gap-2.5 rounded-lg px-3 py-2 text-[14px] text-[#172B40] hover:bg-[#F3F6FA]"
                  >
                    <KeyRound size={16} aria-hidden="true" />
                    {pickText(locale, NAV_LABELS.changePassword)}
                  </Link>
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => handleSignOut("local")}
                    className="w-full flex min-h-[40px] items-center gap-2.5 rounded-lg px-3 py-2 text-[14px] font-medium text-[#172B40] hover:bg-[#F3F6FA]"
                  >
                    <LogOut size={16} aria-hidden="true" />
                    {pickText(locale, NAV_LABELS.signOut)}
                  </button>
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => handleSignOut("global")}
                    className="w-full flex min-h-[40px] items-center gap-2.5 rounded-lg px-3 py-2 text-[14px] font-medium text-red-700 hover:bg-red-50"
                  >
                    <LogOut size={16} aria-hidden="true" />
                    {pickText(locale, NAV_LABELS.signOutAll)}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main id="office-main" className="flex-1 w-full max-w-6xl mx-auto px-4 py-6 sm:px-6 lg:px-8 text-[16px] print:max-w-none print:p-0">
          {children}
        </main>
      </div>
    </div>
  );
}

export default function OfficeShell({ children }: { children: React.ReactNode }) {
  return (
    <OfficeLocaleProvider>
      <OfficeShellInner>{children}</OfficeShellInner>
    </OfficeLocaleProvider>
  );
}
