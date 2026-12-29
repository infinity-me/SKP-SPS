/**
 * SKP School OS 2.0 — Shared Design Tokens, Formatting & Bilingual Copy (`04-DESIGN-SYSTEM.md`).
 * Zero DOM or React Native runtime imports so both Node tests, Web, and Expo consume identically.
 */

export const SKP_COLORS = {
  navy: "#183451",
  navyDark: "#102338",
  navySoft: "#E8EEF5",
  gold: "#C59B27",
  goldSoft: "#FDF6E1",
  ink: "#172B40",
  muted: "#516275",
  border: "#D5DEE8",
  bg: "#F3F6FA",
  surface: "#FFFFFF",
  successBg: "#ECFDF5",
  successBorder: "#A7F3D0",
  successText: "#065F46",
  warningBg: "#FFFBEB",
  warningBorder: "#FDE68A",
  warningText: "#92400E",
  dangerBg: "#FEF2F2",
  dangerBorder: "#FECACA",
  dangerText: "#991B1B",
} as const;

export const SKP_SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  touchMin: 44,
} as const;

export const SKP_RADIUS = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

export const SKP_TYPE = {
  base: 16,
  label: 14,
  caption: 12,
  h3: 20,
  h2: 24,
  h1: 30,
  fontRegular: "NotoSansDevanagari-Regular",
} as const;

export const SCHOOL_IDENTITY_DEFAULT = {
  name: "SKP Sainik Public School",
  shortName: "SKP SPS",
  address: "Vill: Manihari, Deoria Road, Salempur, Dist: Deoria, Uttar Pradesh, 274509",
  timezone: "Asia/Kolkata",
  currency: "INR",
} as const;

export type AppLocale = "en" | "hi";

export function tr(locale: AppLocale, en: string, hi: string): string {
  return locale === "hi" ? hi : en;
}

/**
 * Formats integer paise strictly as Indian Rupees without floating-point drift.
 */
export function formatInrFromPaise(paise: number | null | undefined, unavailableLabel = "Unavailable"): string {
  if (typeof paise !== "number" || !Number.isFinite(paise)) return unavailableLabel;
  const rounded = Math.round(paise);
  const abs = Math.abs(rounded);
  const rupees = Math.floor(abs / 100);
  const frac = abs % 100;
  const sign = rounded < 0 ? "-" : "";
  const formattedRupees = rupees.toLocaleString("en-IN");
  return frac === 0 ? `${sign}₹${formattedRupees}` : `${sign}₹${formattedRupees}.${String(frac).padStart(2, "0")}`;
}

/**
 * Formats ISO date/timestamp strictly in Asia/Kolkata (IST) for consistent school-day display.
 */
export function formatIstDate(iso: string | null | undefined, fallback = "Not recorded"): string {
  if (!iso) return fallback;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00+05:30`) : new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" });
}

export function getIstTodayIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function statusBadgeTone(state: string): { bg: string; border: string; text: string } {
  const s = state.toLowerCase();
  if (["paid", "ready", "valid", "active", "approved", "finalised", "committed", "present", "completed", "released"].includes(s)) {
    return { bg: SKP_COLORS.successBg, border: SKP_COLORS.successBorder, text: SKP_COLORS.successText };
  }
  if (["pending", "draft", "under_review", "partial", "late", "leave", "unsent", "syncing", "waitlisted", "clarification"].includes(s)) {
    return { bg: SKP_COLORS.warningBg, border: SKP_COLORS.warningBorder, text: SKP_COLORS.warningText };
  }
  if (["failed", "rejected", "revoked", "overdue", "absent", "conflict", "expired", "held", "denied"].includes(s)) {
    return { bg: SKP_COLORS.dangerBg, border: SKP_COLORS.dangerBorder, text: SKP_COLORS.dangerText };
  }
  return { bg: SKP_COLORS.navySoft, border: SKP_COLORS.border, text: SKP_COLORS.navy };
}
