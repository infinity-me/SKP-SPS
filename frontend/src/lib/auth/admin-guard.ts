import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { isSameOriginRequest } from "@/lib/security/csrf";
import {
  hasSchoolCapability,
  resolveServerIdentity,
  type IdentityResolutionResult,
} from "@/lib/auth/identity";

const { createRequestId, errorEnvelope } = contracts;

export type AdminApiContext =
  | { ok: false; response: NextResponse }
  | {
      ok: true;
      requestId: string;
      schoolId: string;
      identity: Extract<IdentityResolutionResult, { ok: true }>;
      routeCtx: NonNullable<ReturnType<typeof createSupabaseRouteClient>>;
    };

export function flattenFieldErrors(
  fieldErrors: Record<string, string[] | undefined>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fieldErrors)) {
    if (v && v.length > 0) out[k] = v[0];
  }
  return out;
}

export function privateJson(
  body: unknown,
  status: number,
  requestId: string,
  routeCtx?: NonNullable<ReturnType<typeof createSupabaseRouteClient>>
) {
  const res = NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Request-Id": requestId,
    },
  });
  return routeCtx ? routeCtx.applyCookies(res) : res;
}

/**
 * Shared server-side guard for `/api/v1/admin/*`.
 * Verifies:
 *  1. CSRF same-origin on cookie mutations (`POST`, `PATCH`, `PUT`, `DELETE`).
 *  2. Verified Supabase Auth session via `getUser()` (never `getSession()` alone).
 *  3. Active `profiles` row (`403 ACCOUNT_SUSPENDED` if suspended/archived).
 *  4. Active school membership holding at least one of `requiredPermissions`.
 *  5. TOTP MFA (`aal2`) when `requireAal2` is true (default `true` for admin workspace!).
 */
export async function requireAdminApi(
  request: NextRequest,
  requiredPermissions: string[],
  options: { requireAal2?: boolean; checkCsrf?: boolean } = {}
): Promise<AdminApiContext> {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const requireAal2 = options.requireAal2 ?? true;
  const isMutation = !["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase());

  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) {
    return {
      ok: false,
      response: privateJson(
        errorEnvelope({
          code: "AUTH_UNCONFIGURED",
          message: "Authentication service is not configured for this environment.",
          requestId,
        }),
        503,
        requestId
      ),
    };
  }

  if (routeCtx.authError) {
    return {
      ok: false,
      response: privateJson(
        errorEnvelope({
          code: routeCtx.authError.code,
          message: routeCtx.authError.message,
          requestId,
        }),
        routeCtx.authError.status,
        requestId
      ),
    };
  }

  // Enforce same-origin CSRF strictly on cookie-authenticated mutations.
  // Pure Bearer-token native API requests are immune to browser CSRF (and reject mixed cookie+Bearer above).
  const checkCsrf =
    routeCtx.authMode === "cookie" && (options.checkCsrf ?? isMutation);

  if (
    checkCsrf &&
    !isSameOriginRequest({
      requestUrl: request.url,
      originHeader: request.headers.get("origin"),
      refererHeader: request.headers.get("referer"),
      appOriginEnv: process.env.NEXT_PUBLIC_APP_ORIGIN,
    })
  ) {
    return {
      ok: false,
      response: privateJson(
        errorEnvelope({
          code: "CSRF_ORIGIN_DENIED",
          message: "Cross-origin administrative requests are not permitted.",
          requestId,
        }),
        403,
        requestId
      ),
    };
  }

  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok) {
    return {
      ok: false,
      response: privateJson(
        errorEnvelope({ code: identity.code, message: identity.message, requestId }),
        identity.status,
        requestId,
        routeCtx
      ),
    };
  }

  // Pick first active membership school satisfying at least one required permission
  const matchingMembership = identity.memberships.find((m) =>
    requiredPermissions.some((perm) => hasSchoolCapability(identity, m.schoolId, perm))
  );

  if (!matchingMembership) {
    return {
      ok: false,
      response: privateJson(
        errorEnvelope({
          code: "FORBIDDEN",
          message: "You do not have permission to perform this administrative action.",
          requestId,
        }),
        403,
        requestId,
        routeCtx
      ),
    };
  }

  if (requireAal2 && identity.mfa.currentLevel !== "aal2") {
    return {
      ok: false,
      response: privateJson(
        errorEnvelope({
          code: "MFA_AAL2_REQUIRED",
          message:
            "Two-factor authenticator verification (AAL2) is required before accessing administrative operations.",
          requestId,
        }),
        403,
        requestId,
        routeCtx
      ),
    };
  }

  return {
    ok: true,
    requestId,
    schoolId: matchingMembership.schoolId,
    identity,
    routeCtx,
  };
}
