"use client";

import React from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Lock, RefreshCw, ShieldAlert } from "lucide-react";
import OfficeShell from "./OfficeShell";
import { useOfficeLocale } from "./LocaleContext";

interface DepartmentWorkspaceProps {
  titleEn: string;
  titleHi: string;
  subtitleEn: string;
  subtitleHi: string;
  departmentEnabled?: boolean;
  disabledNoticeEn?: string;
  disabledNoticeHi?: string;
  loading: boolean;
  error: string;
  success?: string;
  onRetry?: () => void;
  actions?: React.ReactNode;
  restricted?: boolean;
  children: React.ReactNode;
}

/**
 * Shared plain-language bilingual workspace wrapper for all Phase 7 departments.
 * Guarantees ONE OfficeShell, honest disabled/loading/error/empty states,
 * zero raw JSON/UUID/SQL leaks, and crisp printable A4 styling.
 */
export default function DepartmentWorkspace({
  titleEn,
  titleHi,
  subtitleEn,
  subtitleHi,
  departmentEnabled = true,
  disabledNoticeEn = "This module is currently turned off for families and public visitors. Authorised staff can review setup here; ask the school owner to enable it when confirmed.",
  disabledNoticeHi = "यह मॉड्यूल अभी परिवारों और आम आगंतुकों के लिए बंद है। अधिकृत स्टाफ़ यहाँ सेटअप देख सकते हैं; पुष्टि के बाद स्कूल स्वामी इसे चालू कर सकते हैं।",
  loading,
  error,
  success,
  onRetry,
  actions,
  restricted = false,
  children,
}: DepartmentWorkspaceProps) {
  const { t } = useOfficeLocale();

  return (
    <OfficeShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-2xl font-heading font-black text-[#183451]">
              {t(titleEn, titleHi)}
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">{t(subtitleEn, subtitleHi)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {actions}
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-xl border border-slate-300 bg-white text-[#183451] text-sm font-semibold hover:bg-slate-50"
              >
                <RefreshCw size={15} aria-hidden="true" />
                {t("Refresh", "ताज़ा करें")}
              </button>
            )}
          </div>
        </div>

        {!departmentEnabled && (
          <div
            role="status"
            className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 flex gap-3 items-start"
          >
            <Lock size={18} className="shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
            <div>
              <p className="font-bold">{t("Module currently inactive", "मॉड्यूल अभी निष्क्रिय है")}</p>
              <p className="mt-0.5">{t(disabledNoticeEn, disabledNoticeHi)}</p>
              <Link
                href="/staff/departments"
                className="inline-block mt-2 text-xs font-bold text-[#183451] underline print:hidden"
              >
                {t("Open activation controls", "सक्रियण नियंत्रण खोलें")}
              </Link>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 flex gap-3 items-start"
          >
            {restricted ? (
              <ShieldAlert size={18} className="shrink-0 mt-0.5 text-red-700" aria-hidden="true" />
            ) : (
              <AlertCircle size={18} className="shrink-0 mt-0.5 text-red-700" aria-hidden="true" />
            )}
            <div className="flex-1">
              <p>{error}</p>
            </div>
          </div>
        )}

        {success && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 flex gap-3 items-center"
          >
            <CheckCircle2 size={18} className="shrink-0 text-emerald-700" aria-hidden="true" />
            <span>{success}</span>
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
            {t("Loading workspace records…", "कार्यक्षेत्र रिकॉर्ड लोड हो रहे हैं…")}
          </div>
        ) : (
          children
        )}
      </div>
    </OfficeShell>
  );
}
