import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { resolveServerIdentity } from "@/lib/auth/identity";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;

export async function GET(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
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

  const { data: factors } = await routeCtx.supabase.auth.mfa.listFactors();
  const verifiedTotp = (factors?.totp ?? [])
    .filter((f) => f.status === "verified")
    .map((f) => ({ id: f.id, friendlyName: f.friendly_name ?? "Authenticator", status: f.status }));

  return routeCtx.applyCookies(
    NextResponse.json(
      {
        success: true,
        requestId,
        mfa: identity.mfa,
        verifiedFactors: verifiedTotp,
      },
      { status: 200, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
    )
  );
}
