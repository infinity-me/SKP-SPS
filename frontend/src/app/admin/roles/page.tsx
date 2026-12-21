"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Lock, Search, ShieldCheck } from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import { InlineNotice, PageHeader, StatePanel, StatusPill } from "@/components/office/OfficePrimitives";
import {
  APPROVAL_RULES,
  PERMISSION_GROUP_LABELS,
  humanizeApiError,
  permissionDisplay,
  pickText,
  roleDisplayName,
  roleDisplaySummary,
  type PermissionDisplayMeta,
} from "@/lib/i18n/school-labels";

interface RoleRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  permissions: string[];
}

export default function AdminRolesPage() {
  const { locale, t } = useOfficeLocale();
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [mfaPerms, setMfaPerms] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [errState, setErrState] = useState<{ kind: "mfa" | "denied" | "error"; message: string; ref?: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErrState(null);
    try {
      const res = await fetch("/api/v1/admin/roles", { credentials: "same-origin", cache: "no-store" });
      const j = (await res.json().catch(() => null)) as {
        success?: boolean;
        code?: string;
        requestId?: string;
        roles?: RoleRow[];
        mfaRequiredPermissions?: string[];
      } | null;
      if (res.status === 403 && j?.code === "MFA_AAL2_REQUIRED") {
        setErrState({ kind: "mfa", message: humanizeApiError("MFA_AAL2_REQUIRED", locale) });
        return;
      }
      if (res.status === 403) {
        setErrState({ kind: "denied", message: humanizeApiError("FORBIDDEN", locale) });
        return;
      }
      if (!res.ok || !j?.success) {
        setErrState({ kind: "error", message: humanizeApiError(j?.code, locale), ref: j?.requestId });
        return;
      }
      setRoles(j.roles ?? []);
      setMfaPerms(j.mfaRequiredPermissions ?? []);
    } catch {
      setErrState({ kind: "error", message: humanizeApiError("NETWORK_ERROR", locale) });
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <StatePanel kind="loading" title={t("Loading staff access roles…", "स्टाफ़ अधिकार सूची लोड हो रही है…")} />;
  if (errState) {
    return (
      <div className="space-y-4">
        <PageHeader title={t("Staff access", "स्टाफ़ अधिकार")} backHref="/admin" backLabel={t("Home", "होम")} />
        <StatePanel kind={errState.kind} message={errState.message} nextPath="/admin/roles" supportRef={errState.ref} onRetry={load} />
      </div>
    );
  }

  const mfaSet = new Set(mfaPerms);
  const query = search.trim().toLowerCase();
  const filteredRoles = roles.filter((r) => {
    if (!query) return true;
    const name = roleDisplayName(r.code, locale, r.name).toLowerCase();
    const summary = roleDisplaySummary(r.code, locale, r.description).toLowerCase();
    return name.includes(query) || summary.includes(query);
  });

  const groupOrder: PermissionDisplayMeta["group"][] = [
    "students",
    "attendance",
    "fees",
    "results",
    "admissions",
    "website",
    "admin",
    "departments",
    "care",
  ];

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title={t("Staff access", "स्टाफ़ अधिकार")}
        description={t(
          "See what each school role is allowed to view or update. Role definitions are read-only here.",
          "देखें कि प्रत्येक स्कूल भूमिका क्या देख या बदल सकती है। भूमिकाएँ यहाँ केवल देखने के लिए हैं।"
        )}
        backHref="/admin"
        backLabel={t("Home", "होम")}
      />

      {/* Two-person approval rules in plain language */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-[18px] font-bold text-[#183451] flex items-center gap-2">
          <ShieldCheck size={19} aria-hidden="true" />
          {t("When a second person must approve", "कब दूसरे व्यक्ति की मंज़ूरी आवश्यक है")}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {APPROVAL_RULES.map((rule) => (
            <div key={rule.title.en} className="rounded-xl bg-[#F3F6FA] p-4 space-y-1">
              <p className="text-[15px] font-semibold text-[#172B40]">{pickText(locale, rule.title)}</p>
              <p className="text-[14px] leading-relaxed text-[#475569]">{pickText(locale, rule.detail)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Search roles */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <label htmlFor="role-search" className="sr-only">
            {t("Search roles", "भूमिकाएँ खोजें")}
          </label>
          <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#64748B]" aria-hidden="true" />
          <input
            id="role-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("Search by role or task (for example, Teacher or fees)", "भूमिका या कार्य से खोजें (जैसे शिक्षक या फ़ीस)")}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 text-[15px] text-[#172B40] placeholder:text-[#64748B]"
          />
        </div>
        <p className="text-[14px] text-[#475569]">
          {t(`${filteredRoles.length} of ${roles.length} roles`, `${roles.length} में से ${filteredRoles.length} भूमिकाएँ`)}
        </p>
      </div>

      {roles.length === 0 ? (
        <StatePanel
          kind="empty"
          title={t("No staff roles are available yet", "अभी कोई स्टाफ़ भूमिका उपलब्ध नहीं है")}
          message={t("Ask support to finish setting up the school access list.", "स्कूल अधिकार सूची तैयार करवाने के लिए सहायता टीम से संपर्क करें।")}
        />
      ) : filteredRoles.length === 0 ? (
        <StatePanel
          kind="no_matches"
          action={
            <button
              type="button"
              onClick={() => setSearch("")}
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-5 text-[15px] font-semibold text-[#183451] hover:bg-slate-50"
            >
              {t("Clear search", "खोज हटाएँ")}
            </button>
          }
        />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
          {filteredRoles.map((role) => {
            const isOpen = Boolean(expanded[role.id]);
            const name = roleDisplayName(role.code, locale, role.name);
            const summary = roleDisplaySummary(role.code, locale, role.description);
            const requiresAnyVerification = role.permissions.some((p) => mfaSet.has(p));

            // Group actions into plain-language school tasks & deduplicate identical labels
            const grouped = new Map<PermissionDisplayMeta["group"], Array<{ label: string; mfa: boolean }>>();
            for (const code of role.permissions) {
              const info = permissionDisplay(code);
              const label = pickText(locale, info.label);
              const list = grouped.get(info.group) ?? [];
              const existing = list.find((item) => item.label === label);
              if (existing) {
                existing.mfa = existing.mfa || mfaSet.has(code);
              } else {
                list.push({ label, mfa: mfaSet.has(code) });
              }
              grouped.set(info.group, list);
            }

            return (
              <div key={role.id} className="p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[17px] font-bold text-[#183451]">{name}</h3>
                      {requiresAnyVerification && (
                        <StatusPill tone="warn" label={t("Requires verification", "सत्यापन आवश्यक")} />
                      )}
                    </div>
                    <p className="text-[15px] leading-relaxed text-[#475569] max-w-3xl">{summary}</p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setExpanded((prev) => ({ ...prev, [role.id]: !isOpen }))}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA]"
                  >
                    <span>{t("What this role can do", "यह भूमिका क्या कर सकती है")}</span>
                    {isOpen ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                  </button>
                </div>

                {isOpen && (
                  <div className="rounded-xl bg-[#F3F6FA] p-4 space-y-4">
                    {role.permissions.length === 0 ? (
                      <p className="text-[14px] text-[#475569]">{t("No actions are assigned to this role.", "इस भूमिका को कोई कार्य नहीं सौंपा गया है।")}</p>
                    ) : (
                      groupOrder
                        .filter((g) => grouped.has(g))
                        .map((g) => (
                          <div key={g} className="space-y-1.5">
                            <h4 className="text-[14px] font-bold text-[#183451]">
                              {pickText(locale, PERMISSION_GROUP_LABELS[g])}
                            </h4>
                            <ul className="space-y-1.5">
                              {(grouped.get(g) ?? []).map((item) => (
                                <li key={item.label} className="flex flex-wrap items-center gap-2 text-[15px] text-[#172B40]">
                                  <span>• {item.label}</span>
                                  {item.mfa && (
                                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[12px] font-semibold text-amber-900">
                                      <Lock size={12} aria-hidden="true" />
                                      {t("Requires verification", "सत्यापन आवश्यक")}
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <InlineNotice tone="info">
        {t(
          "Staff role editing is not open online yet. These summaries show the active access rules enforced by the school system.",
          "ऑनलाइन भूमिका बदलाव अभी उपलब्ध नहीं है। यह सूची वर्तमान में लागू अधिकार नियमों को दर्शाती है।"
        )}
      </InlineNotice>
    </div>
  );
}
