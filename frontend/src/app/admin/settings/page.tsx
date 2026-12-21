"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2, History, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import { InlineNotice, PageHeader, StatePanel, StatusPill } from "@/components/office/OfficePrimitives";
import { FEATURE_FLAG_LABELS, humanizeApiError, pickText } from "@/lib/i18n/school-labels";

interface FeatureFlag {
  id: string;
  key: string;
  enabled: boolean;
  lockedByServer?: boolean;
  effectiveEnabled?: boolean;
}

export default function AdminSettingsPage() {
  const { locale, t } = useOfficeLocale();
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [deliveryAllowed, setDeliveryAllowed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errState, setErrState] = useState<{ kind: "mfa" | "denied" | "error"; message: string; ref?: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErrState(null);
    try {
      const res = await fetch("/api/v1/admin/settings-flags", { credentials: "same-origin", cache: "no-store" });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        code?: string;
        requestId?: string;
        featureFlags?: FeatureFlag[];
        externalDeliveryAllowedByEnv?: boolean;
      } | null;
      if (res.status === 403 && json?.code === "MFA_AAL2_REQUIRED") {
        setErrState({ kind: "mfa", message: humanizeApiError("MFA_AAL2_REQUIRED", locale) });
        return;
      }
      if (res.status === 403) {
        setErrState({ kind: "denied", message: humanizeApiError("FORBIDDEN", locale) });
        return;
      }
      if (!res.ok || !json?.success) {
        setErrState({ kind: "error", message: humanizeApiError(json?.code, locale), ref: json?.requestId });
        return;
      }
      setFlags(json.featureFlags ?? []);
      setDeliveryAllowed(Boolean(json.externalDeliveryAllowedByEnv));
    } catch {
      setErrState({ kind: "error", message: humanizeApiError("NETWORK_ERROR", locale) });
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleFlag = async (flag: FeatureFlag) => {
    setBusyKey(flag.key);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/admin/settings-flags", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: flag.key, enabled: !flag.enabled }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        code?: string;
        featureFlag?: FeatureFlag;
      } | null;
      if (!res.ok || !json?.success || !json.featureFlag) {
        setNotice({ tone: "bad", text: humanizeApiError(json?.code, locale) });
        return;
      }
      const updated = json.featureFlag;
      setFlags((prev) =>
        prev.map((f) =>
          f.key === flag.key ? { ...f, ...updated, effectiveEnabled: f.lockedByServer ? false : updated.enabled } : f
        )
      );
      setNotice({ tone: "good", text: t("Setting updated and recorded in Activity.", "सेटिंग बदली गई और गतिविधि इतिहास में दर्ज हुई।") });
    } catch {
      setNotice({ tone: "bad", text: humanizeApiError("NETWORK_ERROR", locale) });
    } finally {
      setBusyKey(null);
    }
  };

  if (loading) return <StatePanel kind="loading" title={t("Loading settings…", "सेटिंग्स लोड हो रही हैं…")} />;
  if (errState) {
    return (
      <div className="space-y-4">
        <PageHeader title={t("Settings", "सेटिंग्स")} backHref="/admin" backLabel={t("Home", "होम")} />
        <StatePanel kind={errState.kind} message={errState.message} nextPath="/admin/settings" supportRef={errState.ref} onRetry={load} />
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12">
      <PageHeader
        title={t("Settings", "सेटिंग्स")}
        description={t(
          "Every school setting lives in one place. Use the links below to edit school details, check staff roles, manage your verification app, or read recent activity.",
          "सभी स्कूल सेटिंग्स एक ही जगह हैं। नीचे से स्कूल विवरण, स्टाफ़ अधिकार, खाता सत्यापन और गतिविधि देखें।"
        )}
        backHref="/admin"
        backLabel={t("Home", "होम")}
      />

      {notice && <InlineNotice tone={notice.tone}>{notice.text}</InlineNotice>}

      {/* Shortcuts to single canonical destinations */}
      <section className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
        {[
          { href: "/admin/institution", icon: Building2, title: t("School profile", "स्कूल विवरण"), desc: t("Edit name, address, phone, email, and public website visibility.", "नाम, पता, फ़ोन, ईमेल और सार्वजनिक प्रकाशन स्थिति बदलें।") },
          { href: "/admin/roles", icon: ShieldCheck, title: t("Staff access", "स्टाफ़ अधिकार"), desc: t("See what each school role can do and what needs a second approver.", "देखें किस भूमिका को क्या अधिकार हैं और कहाँ दूसरी मंज़ूरी चाहिए।") },
          { href: "/auth/mfa", icon: KeyRound, title: t("Account verification", "खाता सत्यापन"), desc: t("Set up or check your six-digit authenticator app.", "अपना 6 अंकों वाला ऑथेंटिकेटर ऐप सेट या जाँचें।") },
          { href: "/admin/audit", icon: History, title: t("Activity history", "गतिविधि इतिहास"), desc: t("Read who changed school details, classes, settings, or student records.", "देखें किसने स्कूल विवरण, कक्षाएँ, सेटिंग्स या छात्र रिकॉर्ड बदले।") },
        ].map((link) => {
          const Icon = link.icon;
          return (
            <Link key={link.href} href={link.href} className="flex items-start gap-3 p-5 hover:bg-[#F3F6FA] transition-colors">
              <Icon size={20} className="text-[#183451] mt-0.5 shrink-0" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <p className="text-[16px] font-semibold text-[#183451]">{link.title}</p>
                <p className="text-[14px] text-[#475569]">{link.desc}</p>
              </div>
              <ArrowRight size={17} className="text-[#64748B] mt-1 shrink-0" aria-hidden="true" />
            </Link>
          );
        })}
      </section>

      {/* Single editing location for school controls */}
      <section className="space-y-3">
        <div>
          <h2 className="text-[20px] font-bold text-[#183451]">{t("School controls", "स्कूल सुविधा नियंत्रण")}</h2>
          {!deliveryAllowed && (
            <p className="text-[14px] text-[#475569] mt-1">
              {t("Email and WhatsApp are turned off for testing.", "परीक्षण के लिए ईमेल और व्हाट्सएप बंद हैं।")}
            </p>
          )}
        </div>

        {flags.length === 0 ? (
          <StatePanel kind="empty" title={t("No school controls found", "कोई नियंत्रण सेटिंग नहीं मिली")} message={t("Ask support to check your school setup.", "कृपया सहायता टीम से अपना स्कूल सेटअप जाँचवाएँ।")} />
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
            {flags.map((flag) => {
              const meta = FEATURE_FLAG_LABELS[flag.key];
              const locked = Boolean(flag.lockedByServer);
              const effectiveOn = flag.effectiveEnabled ?? (locked ? false : flag.enabled);
              const title = meta ? pickText(locale, meta.title) : t("Additional school control", "अतिरिक्त नियंत्रण");
              const effect = meta ? pickText(locale, meta.effect) : t("Managed by the school administrator.", "स्कूल प्रशासक द्वारा नियंत्रित।");
              return (
                <div key={flag.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[16px] font-semibold text-[#172B40]">{title}</h3>
                      <StatusPill
                        tone={effectiveOn ? "good" : "neutral"}
                        label={effectiveOn ? t("On", "चालू") : t("Off", "बंद")}
                      />
                      {locked && (
                        <StatusPill tone="warn" label={t("Locked for testing", "परीक्षण हेतु बंद")} />
                      )}
                    </div>
                    <p className="text-[14px] text-[#475569]">{effect}</p>
                    {locked && meta?.lockedNote && (
                      <p className="text-[13px] text-amber-900 flex items-center gap-1.5">
                        <Lock size={13} aria-hidden="true" />
                        <span>{pickText(locale, meta.lockedNote)}</span>
                      </p>
                    )}
                    {locked && flag.enabled && (
                      <p className="text-[13px] text-[#475569]">
                        {t("Saved preference is On, but sending stays Off on this test site.", "सहेजी गई पसंद चालू है, पर इस परीक्षण साइट पर भेजना बंद रहेगा।")}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={locked || busyKey === flag.key}
                    onClick={() => toggleFlag(flag)}
                    aria-pressed={effectiveOn}
                    className="min-h-[44px] shrink-0 rounded-xl border border-slate-300 bg-white px-5 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA] disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {locked
                      ? t("Turned off", "बंद है")
                      : busyKey === flag.key
                      ? t("Saving…", "सहेजा जा रहा है…")
                      : effectiveOn
                      ? t("Turn off", "बंद करें")
                      : t("Turn on", "चालू करें")}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
