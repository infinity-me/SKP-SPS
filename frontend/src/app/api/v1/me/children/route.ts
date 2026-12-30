import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { resolveAuthorizedChildren, resolveServerIdentity } from "@/lib/auth/identity";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;

/**
 * Returns ONLY verified, non-revoked, date-active children explicitly linked
 * to the authenticated guardian via `public.guardian_student_links`.
 * Zero access via phone, email, surname, or admission number matching.
 */
export async function GET(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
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

  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok) {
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

  const allowGuardianChildren =
    identity.authEntryMode === "guardian_email" || identity.authEntryMode === null;
  const items =
    identity.profile && allowGuardianChildren
      ? await resolveAuthorizedChildren(routeCtx.supabase, identity.profile.id)
      : [];

  return routeCtx.applyCookies(
    NextResponse.json(
      {
        success: true,
        requestId,
        items,
        nextCursor: null,
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId },
      }
    )
  );
}
