import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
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
      errorEnvelope({
        code: "CSRF_ORIGIN_DENIED",
        message: "Cross-origin sign-in requests are not permitted.",
        requestId,
      }),
      { status: 403, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
    );
  }

  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) {
    return NextResponse.json(
      errorEnvelope({
        code: "AUTH_UNCONFIGURED",
        message: "Authentication service is not configured for this environment.",
        requestId,
      }),
      { status: 503, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
    );
  }

  const rawBody = await request.json().catch(() => null);
  const body =
    rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : null;

  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (!email || !email.includes("@") || !password) {
    return NextResponse.json(
      errorEnvelope({
        code: "CREDENTIALS_REQUIRED",
        message: "Valid email address and password are required.",
        requestId,
      }),
      { status: 422, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
    );
  }

  const { error: signInError } = await routeCtx.supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (signInError) {
    // Generic message prevents account enumeration.
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({
          code: "INVALID_CREDENTIALS",
          message: "Invalid email or password. Please check your credentials and try again.",
          requestId,
        }),
        { status: 401, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
      )
    );
  }

  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok) {
    if (identity.code === "ACCOUNT_SUSPENDED") {
      await routeCtx.supabase.auth.signOut({ scope: "local" }).catch(() => {});
    }
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({ code: identity.code, message: identity.message, requestId }),
        {
          status: identity.status,
          headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId },
        }
      )
    );
  }

  return routeCtx.applyCookies(
    NextResponse.json(
      {
        success: true,
        requestId,
        activeRoles: identity.activeRoles,
        mfa: identity.mfa,
        dashboardRoute: identity.dashboardRoute,
        targetPortal: identity.targetPortal,
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId },
      }
    )
  );
}
