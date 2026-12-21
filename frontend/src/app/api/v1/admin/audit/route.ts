import { NextRequest } from "next/server";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["audit.read"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const limitParam = Number(request.nextUrl.searchParams.get("limit") || "50");
  const offsetParam = Number(request.nextUrl.searchParams.get("offset") || "0");
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(Math.trunc(limitParam), 1), 200) : 50;
  const offset = Number.isFinite(offsetParam) ? Math.max(Math.trunc(offsetParam), 0) : 0;

  const { data, error } = await guard.routeCtx.supabase.rpc("get_admin_audit_events", {
    p_school_id: guard.schoolId,
    p_limit: limit,
    p_offset: offset,
  });

  if (error) {
    const isPermissionError =
      error.code === "42501" || /permission denied|forbidden|mfa/i.test(error.message || "");
    const code = /mfa/i.test(error.message || "")
      ? "MFA_AAL2_REQUIRED"
      : isPermissionError
      ? "FORBIDDEN"
      : "AUDIT_QUERY_FAILED";
    return privateJson(
      errorEnvelope({
        code,
        message:
          code === "MFA_AAL2_REQUIRED"
            ? "Verify your identity to continue."
            : code === "FORBIDDEN"
            ? "Your account does not have access to the activity history."
            : "We could not load the activity history right now. Please try again.",
        requestId: guard.requestId,
      }),
      isPermissionError ? 403 : 500,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      items: data ?? [],
      limit,
      offset,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
