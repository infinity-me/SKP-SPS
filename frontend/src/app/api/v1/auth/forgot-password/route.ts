import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { isSameOriginRequest } from "@/lib/security/csrf";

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
      errorEnvelope({
        code: "AUTH_UNCONFIGURED",
        message: "Password recovery is not configured for this environment.",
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

  if (!email || !email.includes("@")) {
    return NextResponse.json(
      errorEnvelope({
        code: "EMAIL_REQUIRED",
        message: "Please provide a valid email address.",
        requestId,
      }),
      { status: 422, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
    );
  }

  const redirectTo = `${request.nextUrl.origin}/auth/callback?next=/auth/activate`;
  // Always swallow lookup/delivery discrepancies to avoid account enumeration.
  await routeCtx.supabase.auth.resetPasswordForEmail(email, { redirectTo }).catch(() => {});

  return routeCtx.applyCookies(
    NextResponse.json(
      {
        success: true,
        requestId,
        message:
          "If an active account matches that email and outbound email delivery is enabled, a one-time recovery link will arrive shortly.",
      },
      { status: 200, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
    )
  );
}
