"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle, Clock, RefreshCw } from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import { InlineNotice, PageHeader, StatePanel, StatusPill } from "@/components/office/OfficePrimitives";
import { humanizeApiError } from "@/lib/i18n/school-labels";
import type { SetupCategory } from "@/lib/admin/setup-checklist";

interface SetupItem {
  step: number;
  key: string;
  category: SetupCategory;
  title: string;
  titleHi: string;
  completed: boolean;
  implemented: boolean;
  href: string | null;
  detail: string;
  detailHi: string;
  actionLabel?: string;
  actionLabelHi?: string;
}

interface OverviewData {
  school: { name: string } | null;
  publicSettingsStatus: string | null;
  checklist: {
    items: SetupItem[];
    completedCount: number;
    totalCount: number;
    percentComplete: number;
    requiredCompletedCount: number;
    requiredTotalCount: number;
    requiredPercentComplete: number;
  };
}

export default function AdminSetupChecklistPage() {
  const { locale, t } = useOfficeLocale();
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errState, setErrState] = useState<{ kind: "mfa" | "denied" | "error"; message: string; ref?: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErrState(null);
    try {
      const res = await fetch("/api/v1/admin/overview", { credentials: "same-origin", cache: "no-store" });
      const json = (await res.json().catch(() => null)) as (OverviewData & { success?: boolean; code?: string; requestId?: string }) | null;
      if (res.status === 403 && json?.code === "MFA_AAL2_REQUIRED") {
        setErrState({ kind: "mfa", message: humanizeApiError("MFA_AAL2_REQUIRED", locale) });
        setData(null);
        return;
      }
      if (res.status === 403) {
        setErrState({ kind: "denied", message: humanizeApiError("FORBIDDEN", locale) });
        setData(null);
        return;
      }
      if (!res.ok || !json?.success) {
        setErrState({ kind: "error", message: humanizeApiError(json?.code, locale), ref: json?.requestId });
        setData(null);
        return;
      }
      setData(json);
    } catch {
      setErrState({ kind: "error", message: humanizeApiError("NETWORK_ERROR", locale) });
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <StatePanel kind="loading" title={t("Checking saved school details…", "सहेजा गया स्कूल विवरण जाँचा जा रहा है…")} />;
  if (errState) {
    return (
      <div className="space-y-4">
        <PageHeader title={t("Setup checklist", "सेटअप सूची")} backHref="/admin" backLabel={t("Home", "होम")} />
        <StatePanel kind={errState.kind} message={errState.message} nextPath="/admin/setup" supportRef={errState.ref} onRetry={load} />
      </div>
    );
  }
  if (!data) return null;

  const cl = data.checklist;
  const requiredItems = cl.items.filter((i) => i.category === "required");
  const optionalItems = cl.items.filter((i) => i.category === "optional");
  const deferredItems = cl.items.filter((i) => i.category === "deferred");
  const unavailableItems = cl.items.filter((i) => i.category === "unavailable");

  const renderGroup = (
    heading: string,
    sub: string,
    items: SetupItem[],
    badgeLabel?: string
  ) => (
    <section className="space-y-3">
      <div className="space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[20px] font-bold text-[#183451]">{heading}</h2>
          {badgeLabel && <StatusPill tone="neutral" label={badgeLabel} />}
        </div>
        <p className="text-[14px] text-[#475569]">{sub}</p>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
        {items.map((item) => (
          <div key={item.key} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              {item.completed ? (
                <CheckCircle2 size={22} className="text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
              ) : item.category === "deferred" || item.category === "unavailable" ? (
                <Clock size={22} className="text-[#64748B] shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <Circle size={22} className="text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[16px] font-semibold text-[#172B40]">
                    {locale === "hi" ? item.titleHi : item.title}
                  </h3>
                  {item.completed && <StatusPill tone="good" label={t("Done", "पूर्ण")} />}
                  {!item.completed && item.category === "deferred" && (
                    <StatusPill tone="info" label={t("Deferred", "बाद के लिए")} />
                  )}
                  {!item.completed && item.category === "unavailable" && (
                    <StatusPill tone="neutral" label={t("Not available yet", "अभी उपलब्ध नहीं")} />
                  )}
                </div>
                <p className="text-[14px] leading-relaxed text-[#475569]">
                  {locale === "hi" ? item.detailHi : item.detail}
                </p>
              </div>
            </div>
            {item.href && (
              <Link
                href={item.href}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA] shrink-0"
              >
                <span>{locale === "hi" ? item.actionLabelHi || "खोलें" : item.actionLabel || "Open"}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            )}
          </div>
        ))}
      </div>
    </section>
  );

  return (
    <div className="space-y-8 pb-12">
      <PageHeader
        title={t("Setup checklist", "सेटअप सूची")}
        description={t(
          "Items turn green only after real information is saved. Opening a page or checking a sample file never marks a task done.",
          "असली जानकारी सहेजे जाने पर ही कदम पूर्ण चिह्नित होता है। केवल पेज खोलने या नमूना फ़ाइल देखने से स्थिति नहीं बदलती।"
        )}
        backHref="/admin"
        backLabel={t("Home", "होम")}
        action={
          <button
            type="button"
            onClick={load}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA]"
          >
            <RefreshCw size={15} aria-hidden="true" />
            {t("Refresh", "ताज़ा करें")}
          </button>
        }
      />

      {/* Separate clear required-now denominator + full readiness note */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-[14px] font-medium text-[#475569]">
              {t("Required school setup progress", "आवश्यक स्कूल सेटअप प्रगति")}
            </p>
            <p className="text-[22px] font-bold text-[#183451]">
              {t(
                `${cl.requiredCompletedCount} of ${cl.requiredTotalCount} required steps done`,
                `${cl.requiredTotalCount} में से ${cl.requiredCompletedCount} आवश्यक चरण पूर्ण`
              )}
            </p>
          </div>
          <div className="text-left sm:text-right">
            <StatusPill
              tone={data.publicSettingsStatus === "published" ? "good" : "warn"}
              label={
                data.publicSettingsStatus === "published"
                  ? t("School profile: Visible publicly", "स्कूल विवरण: सार्वजनिक रूप से प्रकाशित")
                  : t("School profile: Saved as draft", "स्कूल विवरण: ड्राफ़्ट के रूप में सहेजा गया")
              }
            />
            <p className="text-[13px] text-[#64748B] mt-1">
              {t(
                `Overall readiness (incl. future items): ${cl.completedCount} of ${cl.totalCount}`,
                `कुल तैयारी (भविष्य के चरणों सहित): ${cl.totalCount} में से ${cl.completedCount}`
              )}
            </p>
          </div>
        </div>
        <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden" aria-hidden="true">
          <div className="h-full rounded-full bg-[#183451] transition-all" style={{ width: `${cl.requiredPercentComplete}%` }} />
        </div>
      </div>

      {renderGroup(
        t("Do these first", "ये कदम पहले पूरे करें"),
        t("Required before adding real students to classes.", "कक्षाओं में छात्र जोड़ने से पहले यह जानकारी आवश्यक है।"),
        requiredItems,
        `${cl.requiredCompletedCount} / ${cl.requiredTotalCount}`
      )}

      {renderGroup(
        t("Optional office details", "वैकल्पिक कार्यालय विवरण"),
        t("You can add or change these whenever the school confirms them.", "स्कूल की पुष्टि होने पर इन्हें कभी भी जोड़ा या बदला जा सकता है।"),
        optionalItems
      )}

      {renderGroup(
        t("Add students later", "छात्र बाद में जोड़ें"),
        t("Deferred by school decision. Real student onboarding happens through the office panel later.", "स्कूल के निर्णय से बाद के लिए रखा गया है। वास्तविक छात्र बाद में इसी पैनल से जोड़े जाएँगे।"),
        deferredItems
      )}

      <InlineNotice tone="info">
        {t(
          "You can preview a sample student spreadsheet right now inside Students → Import students without saving any student records.",
          "आप अभी छात्र → छात्र फ़ाइल जाँच में किसी भी छात्र को सहेजे बिना नमूना फ़ाइल जाँच सकते हैं।"
        )}
      </InlineNotice>

      {renderGroup(
        t("Not available yet", "अभी उपलब्ध नहीं"),
        t("These items will appear here once their office tools are ready.", "सुविधाएँ तैयार होने पर ये कार्य यहाँ से पूरे किए जा सकेंगे।"),
        unavailableItems
      )}
    </div>
  );
}
