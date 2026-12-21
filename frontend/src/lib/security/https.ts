/**
 * Pure HTTPS / proxy-header trust guard for auth cookie security (Phase P1.6).
 * Zero framework / Next.js dependencies so it is directly unit-testable in Node.
 *
 * - NEVER allows an untrusted `X-Forwarded-Proto: http` header to downgrade
 *   cookie security on an HTTPS URL, behind Cloudflare HTTPS (`cf-visitor`),
 *   or on any non-loopback host in production.
 * - Returns `false` ONLY for genuine plain `http://localhost` / `127.0.0.1` / `[::1]`
 *   local preview requests so local cookie jars work cleanly.
 */

export function isLoopbackHost(hostHeader: string | null | undefined): boolean {
  if (!hostHeader) return false;
  const lower = hostHeader.trim().toLowerCase();
  return (
    lower === "localhost" ||
    lower.startsWith("localhost:") ||
    lower === "127.0.0.1" ||
    lower.startsWith("127.0.0.1:") ||
    lower === "[::1]" ||
    lower.startsWith("[::1]:")
  );
}

export function isRequestHttps(request: {
  nextUrl: { protocol: string; host: string };
  headers: Headers;
}): boolean {
  if (request.nextUrl.protocol === "https:") return true;
  const cfVisitor = request.headers.get("cf-visitor");
  if (cfVisitor && cfVisitor.includes('"https"')) return true;

  const host = request.headers.get("host") || request.nextUrl.host;
  if (!isLoopbackHost(host) && process.env.NODE_ENV === "production") {
    return true;
  }

  return false;
}
