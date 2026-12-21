/**
 * CSRF protection for cookie-authenticated mutations.
 * Verifies Origin / Referer matches the request host (or explicit allowed origin).
 * Safe on Cloudflare Workers (`workerd`) with zero Node-only APIs.
 */

export function isSameOriginRequest(params: {
  requestUrl: string;
  originHeader: string | null;
  refererHeader: string | null;
  appOriginEnv?: string | null;
}): boolean {
  const reqOrigin = new URL(params.requestUrl).origin;
  const allowed = new Set<string>([reqOrigin]);

  if (params.appOriginEnv) {
    try {
      allowed.add(new URL(params.appOriginEnv).origin);
    } catch {
      // Ignore malformed env origin; fail closed to request origin only.
    }
  }

  if (params.originHeader) {
    try {
      return allowed.has(new URL(params.originHeader).origin);
    } catch {
      return false;
    }
  }

  if (params.refererHeader) {
    try {
      return allowed.has(new URL(params.refererHeader).origin);
    } catch {
      return false;
    }
  }

  // Reject cookie mutations missing both Origin and Referer headers.
  return false;
}
