/**
 * Confirmed official school identity for SKP Sainik Public School.
 * Fields published from `public.school_settings_public` (phone, email, principal name,
 * board affiliation) remain null in the unpublished draft fallback until approved and
 * published in the database.
 */

export const SCHOOL_TIMEZONE = "Asia/Kolkata" as const;

export const CONFIRMED_SCHOOL_INFO = Object.freeze({
  schoolName: "SKP Sainik Public School",
  village: "Manihari",
  road: "Deoria Road",
  blockCity: "Salempur",
  district: "Deoria",
  state: "Uttar Pradesh",
  pinCode: "274509",
  country: "India",
  formattedAddress:
    "Vill: Manihari, Deoria Road, Salempur, Dist: Deoria, Uttar Pradesh, 274509, India",
});

export interface PublicSchoolProjection {
  schoolName: string;
  village: string | null;
  road: string | null;
  blockCity: string | null;
  district: string | null;
  state: string | null;
  pinCode: string | null;
  country: string;
  formattedAddress: string;
  phone: string | null;
  email: string | null;
  officeHours: string | null;
  directorName: string | null;
  principalName: string | null;
  affiliationCode: string | null;
  udiseCode: string | null;
  academicSession: string | null;
  socialLinks: Record<string, string>;
  publishedRowPresent: boolean;
  updatedAt: string | null;
}

export function buildFormattedAddress(parts: {
  village?: string | null;
  road?: string | null;
  blockCity?: string | null;
  district?: string | null;
  state?: string | null;
  pinCode?: string | null;
  country?: string | null;
}): string {
  const segments: string[] = [];
  if (parts.village) segments.push(`Vill: ${parts.village}`);
  if (parts.road) segments.push(parts.road);
  if (parts.blockCity) segments.push(parts.blockCity);
  if (parts.district) segments.push(`Dist: ${parts.district}`);
  if (parts.state) segments.push(parts.state);
  if (parts.pinCode) segments.push(parts.pinCode);
  if (parts.country) segments.push(parts.country);
  return segments.join(", ");
}

export function getUnpublishedSchoolFallback(): PublicSchoolProjection {
  return {
    schoolName: CONFIRMED_SCHOOL_INFO.schoolName,
    village: CONFIRMED_SCHOOL_INFO.village,
    road: CONFIRMED_SCHOOL_INFO.road,
    blockCity: CONFIRMED_SCHOOL_INFO.blockCity,
    district: CONFIRMED_SCHOOL_INFO.district,
    state: CONFIRMED_SCHOOL_INFO.state,
    pinCode: CONFIRMED_SCHOOL_INFO.pinCode,
    country: CONFIRMED_SCHOOL_INFO.country,
    formattedAddress: CONFIRMED_SCHOOL_INFO.formattedAddress,
    phone: null,
    email: null,
    officeHours: null,
    directorName: null,
    principalName: null,
    affiliationCode: null,
    udiseCode: null,
    academicSession: null,
    socialLinks: {},
    publishedRowPresent: false,
    updatedAt: null,
  };
}

export function getSchoolTodayIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SCHOOL_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day}`;
}

/**
 * Unverified / disproven affiliation numbers that must NEVER appear on public pages or bot replies.
 * - `2131950` belongs to M.D. International School (Bijnor) in CBSE SARAS.
 * - `1031234` belongs to Aditya World School (Gwalior) in CBSE SARAS.
 * - `2260123` is unverified for SKP Sainik Public School.
 */
const BLOCKED_AFFILIATION_CODES = new Set(["2131950", "1031234", "2260123"]);

export function sanitizePublishedAffiliationCode(raw: string | null | undefined): string | null {
  const clean = typeof raw === "string" ? raw.trim() : "";
  if (!clean) return null;
  const digits = clean.replace(/\s+/g, "");
  if (BLOCKED_AFFILIATION_CODES.has(digits)) return null;
  return clean;
}

/**
 * Formats an approved board affiliation string cleanly without duplicating prefixes.
 * Preserves Hindi meaning for "Affiliated to <Board>" phrasing generically without
 * hardcoding any institution-specific value.
 */
export function formatBoardAffiliationLabel(
  raw: string | null | undefined,
  locale: "en" | "hi"
): string | null {
  const clean = sanitizePublishedAffiliationCode(raw);
  if (!clean) return null;
  const affiliatedMatch = clean.match(/^affiliated\s+to\s+(.+)$/i);
  if (affiliatedMatch) {
    const board = affiliatedMatch[1].trim();
    return locale === "hi" ? `${board} से संबद्ध` : clean;
  }
  return locale === "hi" ? `बोर्ड संबद्धता: ${clean}` : `Board affiliation: ${clean}`;
}

export function sanitizePublishedDirectorName(raw: string | null | undefined): string | null {
  const clean = typeof raw === "string" ? raw.trim() : "";
  if (!clean || clean.length > 120) return null;
  if (/[\x00-\x1F\x7F]/.test(clean)) return null;
  return clean;
}

export function sanitizePublishedUdiseCode(raw: string | null | undefined): string | null {
  const clean = typeof raw === "string" ? raw.trim() : "";
  if (!clean) return null;
  // Exact 11 ASCII digits preserved as text (keeps leading zeroes intact).
  return /^[0-9]{11}$/.test(clean) ? clean : null;
}

export function sanitizePublishedPhone(raw: string | null | undefined): string | null {
  const clean = typeof raw === "string" ? raw.trim() : "";
  if (!clean) return null;
  const digits = clean.replace(/\D/g, "");
  if (digits.length < 7 || /^(0+|910+)$/.test(digits)) return null;
  return clean;
}

export function sanitizePublishedEmail(raw: string | null | undefined): string | null {
  const clean = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!clean || !clean.includes("@")) return null;
  if (clean === "support@skp.com" || clean.endsWith("@example.com") || clean.endsWith(".local")) {
    return null;
  }
  return typeof raw === "string" ? raw.trim() : null;
}

export function isSafeInternalPath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.includes("\\") &&
    !path.includes("://")
  );
}
