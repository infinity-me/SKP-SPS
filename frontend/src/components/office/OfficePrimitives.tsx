"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Info, Lock, RefreshCw, ShieldAlert } from "lucide-react";
import { useOfficeLocale } from "./LocaleContext";
import { COMMON_LABELS, CONFIRMED_ADDRESS_FALLBACK, formatIndiaDateTime, pickText } from "@/lib/i18n/school-labels-helper";

export function PageHeader({
  title,
  description,
  backHref,
  backLabel,
  action,
}: {
  title: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between print:hidden">
      <div className="min-w-0 space-y-1">
        {backHref && backLabel && (
          <Link
            href={backHref}
            className="inline-flex min-h-[36px] items-center text-sm font-medium text-[#183451]/80 hover:text-[#183451] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#183451] rounded"
          >
            ← {backLabel}
          </Link>
        )}
        <h1 className="text-[26px] leading-tight font-bold tracking-tight text-[#183451] break-words">
          {title}
        </h1>
        {description && (
          <p className="text-[15px] leading-relaxed text-[#475569] max-w-3xl break-words">
            {description}
          </p>
        )}
      </div>
      {action && <div className="shrink-0 flex flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}

export function StatusPill({
  tone = "neutral",
  label,
}: {
  tone?: "good" | "warn" | "bad" | "neutral" | "info";
  label: string;
}) {
  const styles: Record<typeof tone, string> = {
    good: "bg-emerald-50 text-emerald-900 border-emerald-200",
    warn: "bg-amber-50 text-amber-900 border-amber-200",
    bad: "bg-red-50 text-red-900 border-red-200",
    info: "bg-sky-50 text-sky-900 border-sky-200",
    neutral: "bg-slate-100 text-[#172B40] border-slate-200",
  };
  const dot: Record<typeof tone, string> = {
    good: "bg-emerald-600",
    warn: "bg-amber-600",
    bad: "bg-red-600",
    info: "bg-sky-600",
    neutral: "bg-slate-500",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[13px] font-semibold leading-snug whitespace-normal ${styles[tone]}`}
    >
      <span className={`h-2 w-2 rounded-full shrink-0 ${dot[tone]}`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function InlineNotice({
  tone = "info",
  title,
  children,
}: {
  tone?: "good" | "warn" | "bad" | "info";
  title?: string;
  children: React.ReactNode;
}) {
  const palette: Record<typeof tone, { box: string; icon: React.ReactNode; role: "status" | "alert" }> = {
    good: { box: "bg-emerald-50 border-emerald-200 text-emerald-950", icon: <CheckCircle2 size={18} className="text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />, role: "status" },
    warn: { box: "bg-amber-50 border-amber-200 text-amber-950", icon: <ShieldAlert size={18} className="text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />, role: "status" },
    bad: { box: "bg-red-50 border-red-200 text-red-950", icon: <AlertCircle size={18} className="text-red-700 shrink-0 mt-0.5" aria-hidden="true" />, role: "alert" },
    info: { box: "bg-[#F3F6FA] border-slate-200 text-[#172B40]", icon: <Info size={18} className="text-[#183451] shrink-0 mt-0.5" aria-hidden="true" />, role: "status" },
  };
  const p = palette[tone];
  return (
    <div role={p.role} className={`flex items-start gap-3 rounded-xl border p-4 text-[15px] leading-relaxed ${p.box}`}>
      {p.icon}
      <div className="min-w-0 space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        <div className="break-words">{children}</div>
      </div>
    </div>
  );
}

export function StatePanel({
  kind,
  title,
  message,
  nextPath,
  supportRef,
  onRetry,
  action,
}: {
  kind: "loading" | "empty" | "no_matches" | "denied" | "mfa" | "error" | "stale";
  title?: string;
  message?: string;
  nextPath?: string;
  supportRef?: string;
  onRetry?: () => void;
  action?: React.ReactNode;
}) {
  const { locale, t } = useOfficeLocale();

  if (kind === "loading") {
    return (
      <div role="status" className="rounded-xl border border-slate-200 bg-white p-8 text-[15px] text-[#475569]">
        {title || pickText(locale, COMMON_LABELS.loading)}
      </div>
    );
  }

  const defaults: Record<Exclude<typeof kind, "loading">, { heading: string; body: string; icon: React.ReactNode; tone: string }> = {
    empty: {
      heading: t("Nothing here yet", "अभी यहाँ कोई जानकारी नहीं है"),
      body: t("Add the first item to get started.", "शुरू करने के लिए पहली प्रविष्टि जोड़ें।"),
      icon: <Info size={22} className="text-[#183451]" aria-hidden="true" />,
      tone: "border-slate-200 bg-white",
    },
    no_matches: {
      heading: t("No matching records found", "कोई मिलता-जुलता रिकॉर्ड नहीं मिला"),
      body: t("Try changing your search or clearing filters.", "खोज शब्द बदलें या फ़िल्टर हटाकर देखें।"),
      icon: <Info size={22} className="text-[#183451]" aria-hidden="true" />,
      tone: "border-slate-200 bg-white",
    },
    denied: {
      heading: t("Access not permitted", "अनुमति नहीं है"),
      body: t("Your account cannot open this page. Ask the school administrator if you need access.", "आपका खाता यह पेज नहीं खोल सकता। आवश्यकता हो तो स्कूल प्रशासक से संपर्क करें।"),
      icon: <Lock size={22} className="text-amber-700" aria-hidden="true" />,
      tone: "border-amber-200 bg-amber-50/70",
    },
    mfa: {
      heading: t("Verify your identity to continue", "आगे बढ़ने के लिए अपनी पहचान सत्यापित करें"),
      body: t("This area protects sensitive school records. Enter the code from your authenticator app.", "यह भाग संवेदनशील स्कूल रिकॉर्ड की सुरक्षा करता है। अपने ऑथेंटिकेटर ऐप का 6 अंकों का कोड दर्ज करें।"),
      icon: <ShieldAlert size={22} className="text-amber-700" aria-hidden="true" />,
      tone: "border-amber-200 bg-amber-50/70",
    },
    error: {
      heading: t("We could not load this information", "यह जानकारी लोड नहीं हो सकी"),
      body: t("Nothing was changed. Please check your connection and try again.", "कोई बदलाव नहीं हुआ। कृपया कनेक्शन जाँचकर फिर से कोशिश करें।"),
      icon: <AlertCircle size={22} className="text-red-700" aria-hidden="true" />,
      tone: "border-red-200 bg-red-50/70",
    },
    stale: {
      heading: t("Information may be out of date", "यह जानकारी पुरानी हो सकती है"),
      body: t("Someone updated this record while you were viewing it. Refresh to see the latest version.", "आपके देखते समय यह रिकॉर्ड बदला गया है। नया रूप देखने के लिए ताज़ा करें।"),
      icon: <RefreshCw size={22} className="text-amber-700" aria-hidden="true" />,
      tone: "border-amber-200 bg-amber-50/70",
    },
  };

  const d = defaults[kind];
  const mfaHref = nextPath ? `/auth/mfa?next=${encodeURIComponent(nextPath)}` : "/auth/mfa";

  return (
    <div role={kind === "error" ? "alert" : "status"} className={`rounded-xl border p-6 space-y-4 ${d.tone}`}>
      <div className="flex items-start gap-3">
        <div className="mt-0.5 shrink-0">{d.icon}</div>
        <div className="space-y-1 min-w-0">
          <h2 className="text-[18px] font-bold text-[#172B40]">{title || d.heading}</h2>
          <p className="text-[15px] leading-relaxed text-[#334155] break-words">{message || d.body}</p>
          {supportRef && (
            <p className="text-[13px] text-[#64748B]">
              {pickText(locale, COMMON_LABELS.supportRef)}: <span className="font-mono">{supportRef}</span>
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        {kind === "mfa" && (
          <Link
            href={mfaHref}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#183451] px-5 py-2.5 text-[15px] font-semibold text-white hover:bg-[#12273d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#183451]"
          >
            {pickText(locale, COMMON_LABELS.verifyNow)}
          </Link>
        )}
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-[15px] font-semibold text-[#183451] hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#183451]"
          >
            <RefreshCw size={16} aria-hidden="true" />
            {pickText(locale, COMMON_LABELS.retry)}
          </button>
        )}
        {action}
      </div>
    </div>
  );
}

export function ErrorSummary({
  errors,
}: {
  errors: Array<{ fieldId: string; message: string }>;
}) {
  const { t } = useOfficeLocale();
  if (errors.length === 0) return null;
  return (
    <div role="alert" tabIndex={-1} className="rounded-xl border border-red-200 bg-red-50 p-4 space-y-2 text-[14px] text-red-950">
      <p className="font-semibold">{t("Please fix these details before continuing:", "आगे बढ़ने से पहले इन जानकारियों को सुधारें:")}</p>
      <ul className="list-disc pl-5 space-y-1">
        {errors.map((err) => (
          <li key={err.fieldId}>
            <a
              href={`#${err.fieldId}`}
              className="underline font-medium hover:text-red-800 focus-visible:outline-2 focus-visible:outline-red-700"
            >
              {err.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FormField({
  id,
  label,
  hint,
  error,
  required,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  const { t } = useOfficeLocale();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[14px] font-semibold text-[#172B40]">
        {label}{" "}
        {required ? (
          <span className="text-red-700" aria-hidden="true">*</span>
        ) : (
          <span className="text-[13px] font-normal text-[#64748B]">({t("optional", "वैकल्पिक")})</span>
        )}
      </label>
      {hint && <p className="text-[13px] leading-snug text-[#475569]">{hint}</p>}
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-[13px] font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive,
  busy,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  const { locale } = useOfficeLocale();
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    triggerRef.current = document.activeElement as HTMLElement | null;
    confirmBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      triggerRef.current?.focus?.();
    };
  }, [open, onCancel]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#183451]/45 p-4" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="office-confirm-title"
        className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
      >
        <h2 id="office-confirm-title" className="text-[20px] font-bold text-[#183451]">
          {title}
        </h2>
        <p className="text-[15px] leading-relaxed text-[#334155]">{description}</p>
        {children}
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-[15px] font-semibold text-[#172B40] hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#183451] disabled:opacity-50"
          >
            {cancelLabel || pickText(locale, COMMON_LABELS.cancel)}
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`min-h-[44px] rounded-xl px-5 py-2.5 text-[15px] font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 ${
              destructive
                ? "bg-red-700 hover:bg-red-800 focus-visible:outline-red-700"
                : "bg-[#183451] hover:bg-[#12273d] focus-visible:outline-[#183451]"
            }`}
          >
            {confirmLabel || pickText(locale, COMMON_LABELS.confirm)}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PrintHeader({
  schoolName,
  address,
  title,
  subtitle,
  issuedAt,
  sampleWatermark,
}: {
  schoolName: string;
  address?: string;
  title: string;
  subtitle?: string;
  issuedAt?: string;
  sampleWatermark?: boolean;
}) {
  const { locale, t } = useOfficeLocale();
  return (
    <div className="hidden print:block border-b-2 border-[#183451] pb-3 mb-4 text-black">
      {sampleWatermark && (
        <p className="text-center text-xs font-bold uppercase tracking-widest border border-black py-1 mb-2">
          {t("Sample Test Printout — Not Official School Data", "नमूना परीक्षण मुद्रण — आधिकारिक स्कूल डेटा नहीं")}
        </p>
      )}
      <div className="flex items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/logo.svg?v=3" alt="" className="h-14 w-14 object-contain" />
        <div className="flex-1 min-w-0">
          <p className="text-lg font-bold leading-tight">{schoolName}</p>
          <p className="text-xs leading-snug">{address || CONFIRMED_ADDRESS_FALLBACK}</p>
          <p className="text-sm font-semibold mt-1">{title}</p>
          {subtitle && <p className="text-xs">{subtitle}</p>}
        </div>
        <div className="text-right text-[11px] shrink-0">
          <p>{t("Issued", "जारी समय")}: {formatIndiaDateTime(issuedAt || new Date().toISOString(), locale)}</p>
        </div>
      </div>
    </div>
  );
}
