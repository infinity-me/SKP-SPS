"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download, Printer } from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import { InlineNotice, PageHeader, PrintHeader, StatePanel } from "@/components/office/OfficePrimitives";
import {
  STUDENT_STATUS_LABELS,
  formatIndiaDate,
  formatIndiaDateTime,
  humanizeApiError,
  pickText,
} from "@/lib/i18n/school-labels";

interface ReportRow {
  admission_no: string;
  sr_no?: string | null;
  full_name: string;
  class_name?: string | null;
  section_name?: string | null;
  roll_no?: number | null;
  effective_from?: string | null;
  effective_to?: string | null;
  status: string;
  detail?: string | null;
}

const REPORT_TYPES = [
  { id: "admission_register", en: "Admission register", hi: "प्रवेश रजिस्टर" },
  { id: "class_roster", en: "Class list by date", hi: "तिथि के अनुसार कक्षा सूची" },
  { id: "withdrawals", en: "Withdrawn and transferred students", hi: "नाम कटे व स्थानांतरित छात्र" },
  { id: "missing_documents", en: "Missing documents", hi: "अधूरे दस्तावेज़" },
  { id: "migration_exceptions", en: "File check exceptions", hi: "फ़ाइल जाँच अपवाद" },
] as const;

export default function RegistryReportsPage() {
  const { locale, t } = useOfficeLocale();
  const [type, setType] = useState("admission_register");
  const [asOf, setAsOf] = useState(() => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const m: Record<string, string> = {};
    for (const p of parts) m[p.type] = p.value;
    return `${m.year}-${m.month}-${m.day}`;
  });
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [schoolName, setSchoolName] = useState("SKP Sainik Public School");
  const [isTestSite, setIsTestSite] = useState(false);
  const [issuedAt, setIssuedAt] = useState(() => new Date().toISOString());
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [errState, setErrState] = useState<{ kind: "mfa" | "denied" | "error"; message: string; ref?: string } | null>(null);
  const [exportNotice, setExportNotice] = useState<{ tone: "good" | "bad"; text: string; mfa?: boolean } | null>(null);

  useEffect(() => {
    const h = window.location.hostname;
    setIsTestSite(h.includes("workers.dev") || h === "127.0.0.1" || h === "localhost");
    fetch("/api/v1/public/school", { cache: "no-store" })
      .then((r) => r.json())
      .then((raw: unknown) => {
        const j = raw as { school?: { schoolName?: string } } | null;
        if (j?.school?.schoolName) setSchoolName(j.school.schoolName);
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setErrState(null);
    setExportNotice(null);
    try {
      const res = await fetch(`/api/v1/registry/reports?type=${encodeURIComponent(type)}&asOf=${encodeURIComponent(asOf)}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        code?: string;
        requestId?: string;
        items?: ReportRow[];
        totalCount?: number;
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
        setRows([]);
        return;
      }
      setRows(json.items ?? []);
      setTotalCount(json.totalCount ?? (json.items?.length ?? 0));
      setIssuedAt(new Date().toISOString());
    } catch {
      setErrState({ kind: "error", message: humanizeApiError("NETWORK_ERROR", locale) });
    } finally {
      setLoading(false);
    }
  }, [type, asOf, locale]);

  useEffect(() => {
    load();
  }, [load]);

  const handleDownloadCsv = async () => {
    setExporting(true);
    setExportNotice(null);
    try {
      const url = `/api/v1/registry/reports?type=${encodeURIComponent(type)}&asOf=${encodeURIComponent(asOf)}&format=csv`;
      const res = await fetch(url, { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { code?: string } | null;
        setExportNotice({
          tone: "bad",
          text: humanizeApiError(j?.code, locale),
          mfa: j?.code === "MFA_AAL2_REQUIRED",
        });
        return;
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = `skp_${type}_${asOf}.csv`;
      a.click();
      URL.revokeObjectURL(objUrl);
      setExportNotice({ tone: "good", text: t("Report downloaded as a spreadsheet file.", "रिपोर्ट स्प्रेडशीट फ़ाइल के रूप में डाउनलोड हुई।") });
    } catch {
      setExportNotice({ tone: "bad", text: humanizeApiError("NETWORK_ERROR", locale) });
    } finally {
      setExporting(false);
    }
  };

  const activeMeta = REPORT_TYPES.find((r) => r.id === type) ?? REPORT_TYPES[0];
  const reportTitle = locale === "hi" ? activeMeta.hi : activeMeta.en;

  const formatDetail = (raw: string | null | undefined) => {
    if (!raw) return "—";
    if (raw === "direct") return t("Direct admission", "सीधा प्रवेश");
    if (raw === "transfer_in") return t("Joined from another school", "दूसरे स्कूल से");
    if (raw === "application") return t("From admission form", "प्रवेश आवेदन से");
    if (raw === "migration") return t("Imported record", "फ़ाइल से जोड़ा गया");
    return raw;
  };

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title={t("Reports", "रिपोर्ट")}
        description={t(
          "Preview, print on A4 paper, or download the exact same list with matching totals.",
          "एक ही सूची को स्क्रीन पर देखें, A4 पर प्रिंट करें या स्प्रेडशीट फ़ाइल डाउनलोड करें।"
        )}
        backHref="/staff/registry"
        backLabel={t("Students", "छात्र")}
        action={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              disabled={loading || Boolean(errState)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA] disabled:opacity-40"
            >
              <Printer size={16} aria-hidden="true" />
              {t("Print A4", "A4 प्रिंट करें")}
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={exporting || loading || Boolean(errState)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#183451] px-4 text-[14px] font-semibold text-white hover:bg-[#12273d] disabled:opacity-40"
            >
              <Download size={16} aria-hidden="true" />
              {exporting ? t("Preparing…", "तैयार हो रही है…") : t("Download CSV", "CSV डाउनलोड करें")}
            </button>
          </div>
        }
      />

      {exportNotice && (
        <div className="print:hidden">
          <InlineNotice tone={exportNotice.tone}>
            <span>{exportNotice.text}</span>
            {exportNotice.mfa && (
              <Link href="/auth/mfa?next=/staff/registry/reports" className="ml-2 underline font-semibold">
                {t("Verify now", "अभी सत्यापित करें")}
              </Link>
            )}
          </InlineNotice>
        </div>
      )}

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 print:hidden">
        <div className="space-y-1">
          <label htmlFor="rep-type" className="block text-[14px] font-medium text-[#172B40]">{t("Report", "रिपोर्ट चुनें")}</label>
          <select id="rep-type" value={type} onChange={(e) => setType(e.target.value)} className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-[15px] text-[#172B40]">
            {REPORT_TYPES.map((r) => <option key={r.id} value={r.id}>{locale === "hi" ? r.hi : r.en}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="rep-asof" className="block text-[14px] font-medium text-[#172B40]">{t("Date", "तिथि")}</label>
          <input id="rep-asof" type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-[15px] text-[#172B40]" />
        </div>
      </div>

      {errState ? (
        <StatePanel kind={errState.kind} message={errState.message} nextPath="/staff/registry/reports" supportRef={errState.ref} onRetry={load} />
      ) : loading ? (
        <StatePanel kind="loading" title={t("Preparing report…", "रिपोर्ट तैयार हो रही है…")} />
      ) : (
        <section className="rounded-xl border border-slate-200 bg-white p-5 print:border-0 print:p-0">
          <PrintHeader
            schoolName={schoolName}
            title={reportTitle}
            subtitle={`${t("As of", "तिथि अनुसार")}: ${formatIndiaDate(asOf, locale)} · ${t("Total", "कुल")}: ${totalCount}`}
            issuedAt={issuedAt}
            sampleWatermark={isTestSite}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100 print:hidden">
            <div>
              <h2 className="text-[20px] font-bold text-[#183451]">{reportTitle}</h2>
              <p className="text-[13px] text-[#475569]">
                {t("Date", "तिथि")}: {formatIndiaDate(asOf, locale)} · {t("Updated", "जारी समय")}: {formatIndiaDateTime(issuedAt, locale)}
              </p>
            </div>
            <p className="text-[15px] font-semibold text-[#183451]">{t("Total", "कुल")}: {totalCount}</p>
          </div>

          {rows.length === 0 ? (
            <p className="py-10 text-center text-[15px] text-[#475569]">
              {t("No matching students for this report and date.", "इस रिपोर्ट और तिथि के लिए कोई छात्र नहीं मिला।")}
            </p>
          ) : (
            <div className="overflow-x-auto pt-3 print:overflow-visible">
              <table className="w-full text-left text-[14px] border-collapse print:text-[11px] print:text-black">
                <thead className="bg-[#F3F6FA] border-b border-slate-300 print:bg-white print:border-black">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">{t("Adm. no.", "प्रवेश सं.")}</th>
                    <th className="px-3 py-2.5 font-semibold">{t("Student name", "छात्र का नाम")}</th>
                    <th className="px-3 py-2.5 font-semibold">{t("Class / section", "कक्षा / सेक्शन")}</th>
                    <th className="px-3 py-2.5 font-semibold">{t("Roll", "रोल")}</th>
                    <th className="px-3 py-2.5 font-semibold">{t("Dates", "तिथियाँ")}</th>
                    <th className="px-3 py-2.5 font-semibold">{t("Status", "स्थिति")}</th>
                    <th className="px-3 py-2.5 font-semibold">{t("Notes", "विवरण")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 print:divide-black/40">
                  {rows.map((r, i) => (
                    <tr key={`${r.admission_no}-${i}`}>
                      <td className="px-3 py-2 font-mono align-top whitespace-nowrap">{r.admission_no}</td>
                      <td className="px-3 py-2 font-semibold align-top break-words">{r.full_name || "—"}</td>
                      <td className="px-3 py-2 align-top whitespace-nowrap">
                        {r.class_name || "—"}{r.section_name ? ` – ${r.section_name}` : ""}
                      </td>
                      <td className="px-3 py-2 align-top">{r.roll_no ?? "—"}</td>
                      <td className="px-3 py-2 align-top whitespace-nowrap">
                        {r.effective_from ? formatIndiaDate(r.effective_from, locale) : "—"}
                        {r.effective_to ? ` – ${formatIndiaDate(r.effective_to, locale)}` : ""}
                      </td>
                      <td className="px-3 py-2 align-top">
                        {STUDENT_STATUS_LABELS[r.status] ? pickText(locale, STUDENT_STATUS_LABELS[r.status]) : r.status}
                      </td>
                      <td className="px-3 py-2 align-top break-words">{formatDetail(r.detail)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
