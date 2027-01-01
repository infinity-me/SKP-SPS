/**
 * Single source of truth for the opt-in read-only informational preview policy.
 *
 * - Strictly OFF by default in staging and production (`INFORMATIONAL_PREVIEW_MODE !== "true"`).
 * - Safe on Cloudflare Workers (`workerd`), Next.js middleware, RSC, and client components.
 * - Never allow client overrides: server computes `informationalPreview` once and passes it down.
 */

export const PREVIEW_BLOCKED_HTML_PREFIXES = [
  "/login",
  "/signup",
  "/auth",
  "/dashboard",
  "/admin",
  "/teacher",
  "/student",
  "/parent",
  "/staff",
  "/management",
  "/cms",
  "/settings",
  "/profile",
  "/pay-fees",
  "/verify-certificate",
  "/store",
  "/careers",
] as const;

/** Redirect targets that resolve into blocked destinations (e.g. `/apply-teacher` -> `/careers`). */
const PREVIEW_EXTRA_BLOCKED_HREFS = ["/apply-teacher"] as const;

/** Public pages that remain readable in preview mode but hide interactive submission forms. */
export const PREVIEW_NO_FORM_PATHS = ["/admission", "/contact", "/visit", "/alumni"] as const;

export function isInformationalPreviewMode(): boolean {
  return process.env.INFORMATIONAL_PREVIEW_MODE === "true";
}

function normalizePathname(raw: string): string {
  const withoutHash = raw.split("#")[0] || "/";
  const withoutQuery = withoutHash.split("?")[0] || "/";
  return withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
}

export function isPreviewBlockedHtml(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  return PREVIEW_BLOCKED_HTML_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`)
  );
}

export function isPreviewAllowedHref(href: string | null | undefined): boolean {
  if (typeof href !== "string") return false;
  const trimmed = href.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return false;
  }
  const clean = normalizePathname(trimmed);
  if (isPreviewBlockedHtml(clean)) return false;
  return !PREVIEW_EXTRA_BLOCKED_HREFS.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`)
  );
}

export function isPreviewAllowedApi(method: string, pathname: string): boolean {
  const m = method.toUpperCase();
  const clean = normalizePathname(pathname);
  if (
    (m === "GET" || m === "HEAD") &&
    (clean === "/api/v1/health" ||
      clean === "/api/v1/admissions/intakes" ||
      clean.startsWith("/api/v1/public/"))
  ) {
    return true;
  }
  // Read-only deterministic school assistant (skips DB stats write & handoff when preview is ON)
  if (m === "POST" && clean === "/api/v1/bot/respond") {
    return true;
  }
  return false;
}

export const PREVIEW_UNAVAILABLE_COPY = {
  admissions: {
    en: "Online applications and status checks are currently unavailable in this read-only preview. Please review admissions guidance here or check Office & Directions for campus details.",
    hi: "इस रीड-ओनली पूर्वावलोकन में ऑनलाइन आवेदन और स्थिति जाँच फ़िलहाल उपलब्ध नहीं हैं। कृपया प्रवेश संबंधी जानकारी देखें या कार्यालय व दिशा-निर्देश पृष्ठ पर जाएँ।",
  },
  enquiry: {
    en: "Online enquiries are currently unavailable in this read-only preview.",
    hi: "इस रीड-ओनली पूर्वावलोकन में ऑनलाइन पूछताछ फ़िलहाल उपलब्ध नहीं है।",
  },
  visit: {
    en: "Online campus visit bookings are currently unavailable in this read-only preview.",
    hi: "इस रीड-ओनली पूर्वावलोकन में ऑनलाइन परिसर भ्रमण बुकिंग फ़िलहाल उपलब्ध नहीं है।",
  },
  alumni: {
    en: "Online alumni registration is currently unavailable in this read-only preview.",
    hi: "इस रीड-ओनली पूर्वावलोकन में ऑनलाइन पूर्व छात्र पंजीकरण फ़िलहाल उपलब्ध नहीं है।",
  },
  feesPayHint: {
    en: "Online fee payments are currently unavailable in this read-only preview.",
    hi: "इस रीड-ओनली पूर्वावलोकन में ऑनलाइन शुल्क भुगतान फ़िलहाल उपलब्ध नहीं है।",
  },
} as const;
