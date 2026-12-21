import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../../../packages/contracts/src/index.js";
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

  return routeCtx.applyCookies(
    NextResponse.json(
      {
        success: true,
        requestId,
        user: identity.authUser,
        profile: identity.profile,
        activeRoles: identity.activeRoles,
        memberships: identity.memberships.map((m) => ({
          membershipId: m.membershipId,
          schoolId: m.schoolId,
          branchId: m.branchId,
          roleCode: m.roleCode,
          roleName: m.roleName,
          validFrom: m.validFrom,
          validTo: m.validTo,
        })),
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
