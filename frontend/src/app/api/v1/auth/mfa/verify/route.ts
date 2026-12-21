import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { isSameOriginRequest } from "@/lib/security/csrf";
import { resolveServerIdentity } from "@/lib/auth/identity";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;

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
      errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Authentication service is not configured.", requestId }),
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
  const factorId = typeof body?.factorId === "string" ? body.factorId.trim() : "";
  const code = typeof body?.code === "string" ? body.code.trim() : "";

  if (!factorId || !/^\d{6}$/.test(code)) {
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({
          code: "INVALID_MFA_CODE",
          message: "Provide a valid factor ID and 6-digit authenticator code.",
          requestId,
        }),
        { status: 422, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
      )
    );
  }

  const { data: challenge, error: chErr } = await routeCtx.supabase.auth.mfa.challenge({ factorId });
  if (chErr || !challenge) {
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({ code: "MFA_CHALLENGE_FAILED", message: "Could not start MFA challenge.", requestId }),
        { status: 400, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
      )
    );
  }

  const { error: verErr } = await routeCtx.supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code,
  });

  if (verErr) {
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({
          code: "MFA_INVALID_CODE",
          message: "Invalid verification code. Please check your authenticator clock and retry.",
          requestId,
        }),
        { status: 401, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
      )
    );
  }

  const upgraded = await resolveServerIdentity(routeCtx.supabase);
  return routeCtx.applyCookies(
    NextResponse.json(
      {
        success: true,
        requestId,
        mfa: upgraded.ok ? upgraded.mfa : identity.mfa,
        dashboardRoute: upgraded.ok ? upgraded.dashboardRoute : identity.dashboardRoute,
      },
      { status: 200, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
    )
  );
}
