"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Download, FileCheck2, Lock, UploadCloud } from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import { InlineNotice, PageHeader, StatePanel, StatusPill } from "@/components/office/OfficePrimitives";
import {
  CSV_COLUMN_MEANINGS,
  IMPORT_OUTCOME_LABELS,
  formatIndiaDateTime,
  humanizeApiError,
  pickText,
} from "@/lib/i18n/school-labels";

interface PreviewResponse {
  success: boolean;
  writesExecuted: number;
  detectedColumns?: string[];
  recognizedColumns?: string[];
  ignoredColumns?: string[];
  excludedHeaders: string[];
  accounting: { total: number; balanced: boolean; counts: Record<string, number> };
  previewLimit?: number;
  previewTotal?: number;
  previewTruncated?: boolean;
  preview: Array<{
    rowNumber: number;
    terminalLabel: string;
    reason: string;
    admissionNo: string;
    namePreview: string;
    className: string | null;
    section: string | null;
    maskedContact: string | null;
  }>;
}

const MAX_BYTES = 5 * 1024 * 1024;
const OUTCOME_ORDER = ["CREATE", "UNCHANGED", "DUPLICATE", "CONFLICT", "REJECT", "UPDATE", "LINK", "EXCLUDED"];

function columnMeaning(col: string, locale: "en" | "hi"): string {
  const key = col.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  const m = CSV_COLUMN_MEANINGS[key];
  return m ? pickText(locale, m) : locale === "hi" ? "अतिरिक्त कॉलम (उपयोग नहीं होगा)" : "Extra column (ignored)";
}

export default function ImportStudentsPage() {
  const { locale, t } = useOfficeLocale();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [policyLoaded, setPolicyLoaded] = useState(false);
  const [errState, setErrState] = useState<{ kind: "mfa" | "denied" | "error"; message: string; ref?: string } | null>(null);
  const [batches, setBatches] = useState<Array<{ id: string; total_rows: number; created_at: string }>>([]);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [dlError, setDlError] = useState<string | null>(null);

  const loadPolicy = useCallback(async () => {
    setErrState(null);
    try {
      const res = await fetch("/api/v1/registry/imports", { credentials: "same-origin", cache: "no-store" });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        code?: string;
        requestId?: string;
        batches?: Array<{ id: string; total_rows: number; created_at: string }>;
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
      setBatches(json.batches ?? []);
      setPolicyLoaded(true);
    } catch {
      setErrState({ kind: "error", message: humanizeApiError("NETWORK_ERROR", locale) });
    }
  }, [locale]);

  useEffect(() => {
    loadPolicy();
  }, [loadPolicy]);

  const downloadCsv = async (kind: "template" | "sample") => {
    setDlError(null);
    try {
      const res = await fetch(`/api/v1/registry/imports?download=${kind}`, { credentials: "same-origin" });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { code?: string } | null;
        setDlError(humanizeApiError(j?.code, locale));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = kind === "sample" ? "skp_sample_students_preview_only.csv" : "skp_blank_students_template.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setDlError(humanizeApiError("NETWORK_ERROR", locale));
    }
  };

  // Clear previous results immediately whenever the file changes!
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPreview(null);
    setFileError(null);
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_BYTES) {
      setSelectedFile(null);
      setFileError(t("This file is larger than 5 MB. Please choose a smaller CSV file.", "यह फ़ाइल 5 MB से बड़ी है। कृपया छोटी CSV फ़ाइल चुनें।"));
      return;
    }
    setSelectedFile(file);
  };

  const handleCheckFile = async () => {
    if (!selectedFile) return;
    setBusy(true);
    setFileError(null);
    setPreview(null);
    try {
      const csvText = await selectedFile.text();
      const res = await fetch("/api/v1/registry/imports", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "dry_run", source: "vidyaone_csv", csvText }),
      });
      const json = (await res.json().catch(() => null)) as (PreviewResponse & { code?: string }) | null;
      if (!res.ok || !json?.success) {
        setFileError(humanizeApiError(json?.code, locale));
        return;
      }
      setPreview(json);
    } catch {
      setFileError(humanizeApiError("NETWORK_ERROR", locale));
    } finally {
      setBusy(false);
    }
  };

  if (errState) {
    return (
      <div className="space-y-4">
        <PageHeader title={t("Import students", "छात्र फ़ाइल जाँच")} backHref="/staff/registry" backLabel={t("Students", "छात्र")} />
        <StatePanel kind={errState.kind} message={errState.message} nextPath="/staff/registry/imports" supportRef={errState.ref} onRetry={loadPolicy} />
      </div>
    );
  }
  if (!policyLoaded) return <StatePanel kind="loading" title={t("Checking import rules…", "फ़ाइल जाँच नियम लोड हो रहे हैं…")} />;

  const needsAttentionCount = preview
    ? (preview.accounting.counts.REJECT || 0) + (preview.accounting.counts.CONFLICT || 0) + (preview.accounting.counts.DUPLICATE || 0)
    : 0;
  const totalPreviewRows = preview?.previewTotal ?? preview?.accounting.total ?? 0;
  const shownRows = preview?.preview.length ?? 0;
  const isTruncated = Boolean(preview?.previewTruncated || totalPreviewRows > shownRows);

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title={t("Import students", "छात्र फ़ाइल जाँच")}
        description={t(
          "Use this guided check with a sample file. Saving real students from a spreadsheet is turned off on this test site.",
          "इस सरल जाँच का उपयोग नमूना फ़ाइल देखने के लिए करें। इस परीक्षण साइट पर फ़ाइल से असली छात्र सहेजना बंद है।"
        )}
        backHref="/staff/registry"
        backLabel={t("Students", "छात्र")}
      />

      {/* Preview-only notice shown BEFORE selecting any file */}
      <InlineNotice tone="warn" title={t("Preview only — no students will be added", "केवल पूर्वावलोकन — कोई छात्र नहीं जोड़ा जाएगा")}>
        <p>
          {t(
            "Preview only. You can check a sample file here. No students will be added, no login accounts will be made, and the file is not saved anywhere.",
            "केवल पूर्वावलोकन। यहाँ नमूना फ़ाइल जाँची जा सकती है। कोई छात्र नहीं जोड़ा जाएगा, कोई खाता नहीं बनेगा और फ़ाइल कहीं सहेजी नहीं जाती।"
          )}
        </p>
      </InlineNotice>

      {/* Step 1: Download template or sample */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-[20px] font-bold text-[#183451]">1. {t("Prepare your file", "अपनी फ़ाइल तैयार करें")}</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[14px] text-[#334155]">
          <div className="space-y-1.5">
            <p className="font-semibold text-[#172B40]">{t("Required columns", "आवश्यक कॉलम")}</p>
            <p>{t("Admission number, Student name, Class, and Section.", "प्रवेश संख्या, छात्र का नाम, कक्षा और सेक्शन।")}</p>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-[#172B40]">{t("Dates and file limits", "तिथियाँ और फ़ाइल सीमा")}</p>
            <p>{t("Use YYYY-MM-DD dates (like 2015-05-12). CSV files up to 5 MB and 5,000 rows.", "तिथि YYYY-MM-DD रूप में लिखें (जैसे 2015-05-12)। अधिकतम 5 MB और 5,000 पंक्तियाँ।")}</p>
          </div>
        </div>
        <p className="text-[14px] text-[#475569] flex items-center gap-2">
          <Lock size={15} className="shrink-0" aria-hidden="true" />
          <span>{t("Private columns such as Aadhaar, caste category, religion, and passwords are ignored automatically.", "आधार, जाति श्रेणी, धर्म और पासवर्ड जैसे निजी कॉलम स्वतः छोड़ दिए जाते हैं।")}</span>
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => downloadCsv("template")}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA]"
          >
            <Download size={16} aria-hidden="true" />
            {t("Download blank template", "खाली टेम्पलेट डाउनलोड करें")}
          </button>
          <button
            type="button"
            onClick={() => downloadCsv("sample")}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-[14px] font-semibold text-[#183451] hover:bg-[#F3F6FA]"
          >
            <Download size={16} aria-hidden="true" />
            {t("Download sample file (preview only)", "नमूना फ़ाइल डाउनलोड करें (केवल जाँच हेतु)")}
          </button>
        </div>
        {dlError && <InlineNotice tone="bad">{dlError}</InlineNotice>}
      </section>

      {/* Step 2: Choose and check file */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-[20px] font-bold text-[#183451]">2. {t("Choose a file to check", "जाँचने के लिए फ़ाइल चुनें")}</h2>
        <div className="space-y-2">
          <label htmlFor="import-csv-file" className="block text-[14px] font-medium text-[#172B40]">
            {t("CSV spreadsheet file (sample files only)", "CSV स्प्रेडशीट फ़ाइल (केवल नमूना फ़ाइल)")}
          </label>
          <input
            ref={fileInputRef}
            id="import-csv-file"
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileChange}
            className="block w-full text-[15px] text-[#172B40] file:mr-4 file:min-h-[44px] file:rounded-xl file:border file:border-slate-300 file:bg-[#F3F6FA] file:px-4 file:font-semibold file:text-[#183451]"
          />
          {selectedFile && (
            <p className="text-[14px] text-[#475569]">
              {t("Selected", "चुनी गई फ़ाइल")}: <span className="font-semibold text-[#172B40]">{selectedFile.name}</span> ({Math.max(1, Math.round(selectedFile.size / 1024))} KB)
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={!selectedFile || busy}
            onClick={handleCheckFile}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#183451] px-6 text-[15px] font-semibold text-white hover:bg-[#12273d] disabled:opacity-40"
          >
            <UploadCloud size={17} aria-hidden="true" />
            {busy ? t("Checking file…", "फ़ाइल जाँची जा रही है…") : t("Check file", "फ़ाइल जाँचें")}
          </button>
          {(selectedFile || preview) && (
            <button
              type="button"
              onClick={() => {
                setSelectedFile(null);
                setPreview(null);
                setFileError(null);
                if (fileInputRef.current) fileInputRef.current.value = "";
              }}
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 text-[14px] font-semibold text-[#183451]"
            >
              {t("Choose a different file", "दूसरी फ़ाइल चुनें")}
            </button>
          )}
        </div>

        {fileError && <InlineNotice tone="bad">{fileError}</InlineNotice>}
      </section>

      {/* Step 3: Results */}
      {preview && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[20px] font-bold text-[#183451] flex items-center gap-2">
                <FileCheck2 size={20} aria-hidden="true" />
                {t("File check results", "फ़ाइल जाँच के परिणाम")}
              </h2>
              <StatusPill tone="info" label={t("Preview only — nothing saved", "केवल पूर्वावलोकन — कुछ सहेजा नहीं गया")} />
            </div>

            {needsAttentionCount > 0 ? (
              <InlineNotice tone="warn">
                {t(
                  `${needsAttentionCount} row${needsAttentionCount === 1 ? "" : "s"} in this file need fixing or review before a future upload.`,
                  `इस फ़ाइल की ${needsAttentionCount} पंक्तियों में सुधार या समीक्षा की आवश्यकता है।`
                )}
              </InlineNotice>
            ) : (
              <InlineNotice tone="good">
                {t(
                  `All ${preview.accounting.total} rows passed formatting checks. No students have been added.`,
                  `सभी ${preview.accounting.total} पंक्तियाँ जाँच में सही पाई गईं। अभी कोई छात्र जोड़ा नहीं गया है।`
                )}
              </InlineNotice>
            )}
          </div>

          {/* Full-file disjoint totals */}
          <div className="space-y-2">
            <h3 className="text-[16px] font-semibold text-[#172B40]">
              {t(`Full file totals (${preview.accounting.total} rows)`, `पूरी फ़ाइल का योग (${preview.accounting.total} पंक्तियाँ)`)}
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {OUTCOME_ORDER.filter((k) => (preview.accounting.counts[k] ?? 0) > 0 || ["CREATE", "REJECT", "DUPLICATE", "CONFLICT"].includes(k)).map((label) => {
                const info = IMPORT_OUTCOME_LABELS[label];
                const count = preview.accounting.counts[label] ?? 0;
                return (
                  <div key={label} className="rounded-xl border border-slate-200 bg-[#F3F6FA] p-3.5 space-y-1">
                    <p className="text-[24px] font-bold leading-none text-[#183451]">{count}</p>
                    <p className="text-[14px] font-semibold text-[#172B40]">{pickText(locale, info.label)}</p>
                    <p className="text-[12px] text-[#475569] leading-snug">{pickText(locale, info.note)}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Detected & ignored columns */}
          {(preview.detectedColumns?.length ?? 0) > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[14px]">
              <div className="rounded-xl bg-[#F3F6FA] p-4 space-y-2">
                <h3 className="font-semibold text-[#183451]">{t("Columns found in your file", "फ़ाइल में मिले कॉलम")}</h3>
                <ul className="space-y-1 text-[#334155]">
                  {(preview.recognizedColumns ?? []).map((col) => (
                    <li key={col}>• <span className="font-medium text-[#172B40]">{col}</span> — {columnMeaning(col, locale)}</li>
                  ))}
                </ul>
              </div>
              {((preview.ignoredColumns?.length ?? 0) > 0 || preview.excludedHeaders.length > 0) && (
                <div className="rounded-xl bg-[#F3F6FA] p-4 space-y-2">
                  <h3 className="font-semibold text-[#183451]">{t("Ignored or private columns", "छोड़े गए या निजी कॉलम")}</h3>
                  {preview.excludedHeaders.length > 0 && (
                    <p className="text-[#334155]">
                      {t("Left out automatically for privacy", "गोपनीयता हेतु स्वतः छोड़े गए")}: {preview.excludedHeaders.join(", ")}
                    </p>
                  )}
                  {(preview.ignoredColumns?.length ?? 0) > 0 && (
                    <p className="text-[#334155]">
                      {t("Not needed for student records", "आवश्यक नहीं")}: {(preview.ignoredColumns ?? []).join(", ")}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Row preview table with truthful 50-row cap notice */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[16px] font-semibold text-[#172B40]">
                {t("Row-by-row preview", "पंक्तिवार पूर्वावलोकन")}
              </h3>
              <p className="text-[14px] text-[#475569]">
                {isTruncated
                  ? t(`Showing first ${shownRows} of ${totalPreviewRows} rows.`, `${totalPreviewRows} में से पहली ${shownRows} पंक्तियाँ दिख रही हैं।`)
                  : t(`Showing all ${shownRows} rows.`, `सभी ${shownRows} पंक्तियाँ दिख रही हैं।`)}
              </p>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-[14px]">
                <thead className="bg-[#F3F6FA] border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">{t("Row", "पंक्ति")}</th>
                    <th className="px-3 py-2.5 font-semibold">{t("Result", "परिणाम")}</th>
                    <th className="px-3 py-2.5 font-semibold">{t("Adm. no.", "प्रवेश सं.")}</th>
                    <th className="px-3 py-2.5 font-semibold">{t("Student name", "छात्र का नाम")}</th>
                    <th className="px-3 py-2.5 font-semibold">{t("Class / section", "कक्षा / सेक्शन")}</th>
                    <th className="px-3 py-2.5 font-semibold">{t("Contact (masked)", "संपर्क (छुपा हुआ)")}</th>
                    <th className="px-3 py-2.5 font-semibold">{t("What to check", "विवरण")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.preview.map((r) => {
                    const info = IMPORT_OUTCOME_LABELS[r.terminalLabel];
                    return (
                      <tr key={r.rowNumber}>
                        <td className="px-3 py-2">{r.rowNumber}</td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <StatusPill tone={info?.tone || "neutral"} label={info ? pickText(locale, info.label) : r.terminalLabel} />
                        </td>
                        <td className="px-3 py-2 font-mono">{r.admissionNo || "—"}</td>
                        <td className="px-3 py-2 break-words">{r.namePreview || "—"}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{r.className || "—"} / {r.section || "—"}</td>
                        <td className="px-3 py-2 font-mono text-[#475569]">{r.maskedContact || "—"}</td>
                        <td className="px-3 py-2 text-[#334155] break-words">{r.reason}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Honest deferred status */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-2">
        <h2 className="text-[18px] font-bold text-[#183451]">{t("Past file checks", "पिछली फ़ाइल जाँचें")}</h2>
        {batches.length === 0 ? (
          <p className="text-[14px] text-[#475569]">
            {t(
              "No saved imports yet. Real student onboarding is deferred and will happen through this panel in a later approved release.",
              "अभी कोई सहेजा गया आयात नहीं है। वास्तविक छात्र जोड़ने का काम अगले मंज़ूर संस्करण में इसी पैनल से होगा।"
            )}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 text-[14px]">
            {batches.map((b) => (
              <li key={b.id} className="py-2.5 flex justify-between gap-2">
                <span>{t(`${b.total_rows} rows checked`, `${b.total_rows} पंक्तियाँ जाँची गईं`)}</span>
                <span className="text-[#475569]">{formatIndiaDateTime(b.created_at, locale)}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="pt-2">
          <Link href="/staff/registry/new" className="text-[14px] font-semibold text-[#183451] hover:underline">
            {t("Or add one student directly →", "या एक छात्र सीधे जोड़ें →")}
          </Link>
        </div>
      </section>
    </div>
  );
}
