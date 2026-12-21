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
    return privateJson(
      errorEnvelope({
        code: "AUDIT_QUERY_FAILED",
        message: "Could not read append-only audit trail.",
        requestId: guard.requestId,
      }),
      403,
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
