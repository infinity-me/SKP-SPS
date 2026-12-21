"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, RefreshCw, Search } from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import { PageHeader, StatePanel } from "@/components/office/OfficePrimitives";
import {
  describeAuditAction,
  describeAuditDetails,
  describeAuditEntity,
  formatIndiaDateTime,
  humanizeApiError,
} from "@/lib/i18n/school-labels";

interface AuditRow {
  id: string;
  actor_display_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  reason: string | null;
  redacted_diff: Record<string, unknown> | null;
  occurred_at: string;
}

const PAGE_SIZE = 25;

export default function AdminAuditPage() {
  const { locale, t } = useOfficeLocale();
  const [items, setItems] = useState<AuditRow[]>([]);
  const [offset, setOffset] = useState(0);
  const [pageFilter, setPageFilter] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [errState, setErrState] = useState<{ kind: "mfa" | "denied" | "error"; message: string; ref?: string } | null>(null);

  const load = useCallback(async (nextOffset: number) => {
    setLoading(true);
    setErrState(null);
    try {
      const res = await fetch(`/api/v1/admin/audit?limit=${PAGE_SIZE}&offset=${nextOffset}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      const j = (await res.json().catch(() => null)) as {
        success?: boolean;
        code?: string;
        requestId?: string;
        items?: AuditRow[];
      } | null;
      if (res.status === 403 && j?.code === "MFA_AAL2_REQUIRED") {
        setErrState({ kind: "mfa", message: humanizeApiError("MFA_AAL2_REQUIRED", locale) });
        return;
      }
      if (res.status === 403 && j?.code !== "AUDIT_QUERY_FAILED") {
        setErrState({ kind: "denied", message: humanizeApiError("FORBIDDEN", locale) });
        return;
      }
      if (!res.ok || !j?.success) {
        setErrState({ kind: "error", message: humanizeApiError(j?.code, locale), ref: j?.requestId });
        return;
      }
      setItems(j.items ?? []);
    } catch {
      setErrState({ kind: "error", message: humanizeApiError("NETWORK_ERROR", locale) });
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    load(offset);
  }, [load, offset]);

  if (loading) return <StatePanel kind="loading" title={t("Loading activity history…", "गतिविधि इतिहास लोड हो रहा है…")} />;
  if (errState) {
    return (
      <div className="space-y-4">
        <PageHeader title={t("Activity", "गतिविधि")} backHref="/admin" backLabel={t("Home", "होम")} />
        <StatePanel kind={errState.kind} message={errState.message} nextPath="/admin/audit" supportRef={errState.ref} onRetry={() => load(offset)} />
      </div>
    );
  }

  const filterText = pageFilter.trim().toLowerCase();
  const visible = items.filter((row) => {
    if (!filterText) return true;
    const actionLabel = describeAuditAction(row.action, locale).toLowerCase();
    const entityLabel = describeAuditEntity(row.entity_type, locale).toLowerCase();
    const actor = (row.actor_display_name || "").toLowerCase();
    const reason = (row.reason || "").toLowerCase();
    return actionLabel.includes(filterText) || entityLabel.includes(filterText) || actor.includes(filterText) || reason.includes(filterText);
  });

  const hasMore = items.length === PAGE_SIZE;

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title={t("Activity", "गतिविधि")}
        description={t(
          "A permanent record of school changes, newest first. Entries cannot be edited or erased.",
          "स्कूल में हुए बदलावों का स्थायी रिकॉर्ड, सबसे नया ऊपर। ये प्रविष्टियाँ बदली या मिटाई नहीं जा सकतीं।"
        )}
        backHref="/admin"
        backLabel={t("Home", "होम")}
        action={
          <button
            type="button"
            onClick={() => load(offset)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA]"
          >
            <RefreshCw size={15} aria-hidden="true" />
            {t("Refresh", "ताज़ा करें")}
          </button>
        }
      />

      {/* Clearly distinguish current-page filtering from full-history search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <label htmlFor="audit-page-filter" className="sr-only">
            {t("Filter entries on this page", "इस पेज की प्रविष्टियाँ छाँटें")}
          </label>
          <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#64748B]" aria-hidden="true" />
          <input
            id="audit-page-filter"
            type="text"
            value={pageFilter}
            onChange={(e) => setPageFilter(e.target.value)}
            placeholder={t("Filter entries shown on this page", "केवल इस पेज पर दिख रही प्रविष्टियाँ खोजें")}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 text-[15px] text-[#172B40] placeholder:text-[#64748B]"
          />
        </div>
        <p className="text-[13px] text-[#475569]">
          {t("Filters apply only to the current page.", "यह फ़िल्टर केवल वर्तमान पेज पर लागू होता है।")}
        </p>
      </div>

      {items.length === 0 ? (
        <StatePanel
          kind="empty"
          title={t("No activity recorded yet", "अभी कोई गतिविधि दर्ज नहीं है")}
          message={t("Updates to school details, classes, settings, and student records will appear here automatically.", "स्कूल विवरण, कक्षाओं, सेटिंग्स और छात्र रिकॉर्ड में हुए बदलाव यहाँ स्वतः दिखेंगे।")}
        />
      ) : visible.length === 0 ? (
        <StatePanel
          kind="no_matches"
          action={
            <button
              type="button"
              onClick={() => setPageFilter("")}
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-5 text-[15px] font-semibold text-[#183451] hover:bg-slate-50"
            >
              {t("Clear filter", "फ़िल्टर हटाएँ")}
            </button>
          }
        />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
          {visible.map((row) => {
            const actionLabel = describeAuditAction(row.action, locale);
            const entityLabel = describeAuditEntity(row.entity_type, locale);
            const details = describeAuditDetails(row.redacted_diff, locale);
            const isOpen = Boolean(expanded[row.id]);
            const canExpand = details.length > 0 || Boolean(row.reason);

            return (
              <article key={row.id} className="p-5 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <h2 className="text-[16px] font-semibold text-[#172B40]">{actionLabel}</h2>
                    <p className="text-[14px] text-[#475569]">
                      <span className="font-medium text-[#172B40]">{entityLabel}</span>
                      {" · "}
                      {row.actor_display_name || t("School system", "स्कूल प्रणाली")}
                      {" · "}
                      <span>{formatIndiaDateTime(row.occurred_at, locale)}</span>
                    </p>
                    {row.reason && !isOpen && (
                      <p className="text-[14px] text-[#334155] truncate max-w-2xl">{row.reason}</p>
                    )}
                  </div>
                  {canExpand && (
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setExpanded((p) => ({ ...p, [row.id]: !isOpen }))}
                      className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA]"
                    >
                      <span>{t("View changes", "बदलाव देखें")}</span>
                      {isOpen ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
                    </button>
                  )}
                </div>

                {isOpen && (
                  <div className="rounded-xl bg-[#F3F6FA] p-4 space-y-2 text-[14px]">
                    {row.reason && (
                      <p className="text-[#172B40]">
                        <span className="font-semibold">{t("Note", "कारण")}:</span> {row.reason}
                      </p>
                    )}
                    {details.map((d, i) => (
                      <p key={i} className="text-[#172B40]">
                        <span className="font-semibold">{d.label}:</span> {d.value || "—"}
                      </p>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={offset === 0}
          onClick={() => { setExpanded({}); setPageFilter(""); setOffset((o) => Math.max(0, o - PAGE_SIZE)); }}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA] disabled:opacity-40"
        >
          <ChevronLeft size={16} aria-hidden="true" />
          {t("Newer", "नए रिकॉर्ड")}
        </button>
        <p className="text-[14px] text-[#475569]">
          {t(`Showing ${offset + 1}–${offset + items.length}`, `${offset + 1}–${offset + items.length} दिख रहे हैं`)}
        </p>
        <button
          type="button"
          disabled={!hasMore}
          onClick={() => { setExpanded({}); setPageFilter(""); setOffset((o) => o + PAGE_SIZE); }}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA] disabled:opacity-40"
        >
          {t("Older", "पुराने रिकॉर्ड")}
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
