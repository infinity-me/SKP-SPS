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

  const { data: existingFactors } = await routeCtx.supabase.auth.mfa.listFactors();
  const alreadyVerified = (existingFactors?.totp ?? []).some((f) => f.status === "verified");
  if (alreadyVerified) {
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({
          code: "MFA_ALREADY_ENROLLED",
          message: "An authenticator app is already set up. Enter your six-digit code instead.",
          requestId,
        }),
        { status: 409, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
      )
    );
  }

  const { data, error } = await routeCtx.supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: "SKP School OS Authenticator",
  });

  if (error || !data) {
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({
          code: "MFA_ENROLL_FAILED",
          message: "Could not start MFA enrollment. Please try again.",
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
        factorId: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
      },
      { status: 200, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
    )
  );
}
