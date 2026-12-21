import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { isSameOriginRequest } from "@/lib/security/csrf";
import { resolveServerIdentity } from "@/lib/auth/identity";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;

/**
 * Handles both invitation/recovery password activation and authenticated password changes.
 * Requires a verified HttpOnly server session and enforces min 12-character passwords.
 */
export async function POST(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();

  if (
    !isSameOriginRequest({
      requestUrl: request.url,
      originHeader: request.headers.get("origin"),
      refererHeader: request.headers.get("referer"),
      appOriginEnv: process.env.NEXT_PUBLIC_APP_ORIGIN,
    })
  ) {
    return NextResponse.json(
      errorEnvelope({ code: "CSRF_ORIGIN_DENIED", message: "Cross-origin request denied.", requestId }),
      { status: 403, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
    );
  }

  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) {
    return NextResponse.json(
      errorEnvelope({
        code: "AUTH_UNCONFIGURED",
        message: "Authentication service is not configured.",
        requestId,
      }),
      { status: 503, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
    );
  }

  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok) {
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({ code: identity.code, message: identity.message, requestId }),
        { status: identity.status, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
      )
    );
  }

  const rawBody = await request.json().catch(() => null);
  const body =
    rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : null;
  const password = typeof body?.password === "string" ? body.password : "";

  if (password.length < 12) {
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({
          code: "WEAK_PASSWORD",
          message: "Password must be at least 12 characters long.",
          requestId,
        }),
        { status: 422, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
      )
    );
  }

  const { error: updateErr } = await routeCtx.supabase.auth.updateUser({ password });
  if (updateErr) {
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({
          code: "PASSWORD_UPDATE_FAILED",
          message: "Could not update password. Your session or invitation link may have expired.",
          requestId,
        }),
        { status: 400, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
      )
    );
  }

  return routeCtx.applyCookies(
    NextResponse.json(
      {
        success: true,
        requestId,
        mfa: identity.mfa,
        dashboardRoute: identity.dashboardRoute,
      },
      { status: 200, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
    )
  );
}
