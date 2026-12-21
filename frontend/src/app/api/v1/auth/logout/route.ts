import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { isSameOriginRequest } from "@/lib/security/csrf";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;

/**
 * Server-managed logout supporting both current-device (`local`) and
 * lost-device / all-sessions revocation (`global`).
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
      errorEnvelope({
        code: "CSRF_ORIGIN_DENIED",
        message: "Cross-origin logout requests are not permitted.",
        requestId,
      }),
      { status: 403, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
    );
  }

  const scopeParam = request.nextUrl.searchParams.get("scope");
  const scope: "local" | "global" = scopeParam === "global" ? "global" : "local";

  const routeCtx = createSupabaseRouteClient(request);
  if (routeCtx) {
    try {
      if (scope === "global") {
        // Record DB-side session invalidation timestamp so stale access tokens
        // fail sensitive operations immediately even before JWT expiry!
        await routeCtx.supabase.rpc("revoke_my_other_sessions");
      }
      await routeCtx.supabase.auth.signOut({ scope });
    } catch {
      // Return cleared cookie state even if upstream session already expired.
    }
    return routeCtx.applyCookies(
      NextResponse.json(
        { success: true, requestId, scope },
        { status: 200, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
      )
    );
  }

  return NextResponse.json(
    { success: true, requestId, scope },
    { status: 200, headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId } }
  );
}
