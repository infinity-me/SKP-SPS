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
  hostHeader?: string | null;
}): boolean {
  const reqUrl = new URL(params.requestUrl);
  const allowed = new Set<string>([reqUrl.origin]);

  // Next.js `next start -H 127.0.0.1 -p <altPort>` may keep the build-time origin in `request.url`
  // while serving on the loopback Host header. Only trust loopback host equivalence locally.
  if (params.hostHeader && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(params.hostHeader)) {
    allowed.add(`${reqUrl.protocol}//${params.hostHeader}`);
  }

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
