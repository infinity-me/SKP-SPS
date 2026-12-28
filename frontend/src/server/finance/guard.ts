import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../packages/contracts/src/index.js";
import { privateJson, requireAdminApi, type AdminApiContext } from "@/lib/auth/admin-guard";
import { isLiveFinanceEnabled } from "./db";

const { errorEnvelope, createRequestId } = contracts;

/**
 * Guard for all authenticated Finance staff & configuration routes.
 * - Enforces CSRF same-origin on mutations, active session, live school membership,
 *   capability match, and AAL2 MFA.
 * - When `requireLiveFinance` is true (default for live mutations), fails closed with
 *   `403 FINANCE_LIVE_DISABLED` unless `ENABLE_LIVE_FINANCE === "true"` on the server.
 */
export async function requireFinanceApi(
  request: NextRequest,
  requiredPermissions: string[],
  options: { requireAal2?: boolean; requireLiveFinance?: boolean } = {}
): Promise<AdminApiContext> {
  const requireLive = options.requireLiveFinance ?? false;
  if (requireLive && !isLiveFinanceEnabled()) {
    const requestId = request.headers.get("x-request-id") || createRequestId();
    return {
      ok: false,
      response: privateJson(
        errorEnvelope({
          code: "FINANCE_LIVE_DISABLED",
          message:
            "Live fee collections and postings are turned off on this environment until the school completes its trial-day approval.",
          requestId,
        }),
        403,
        requestId
      ),
    };
  }
  return requireAdminApi(request, requiredPermissions, {
    requireAal2: options.requireAal2 ?? true,
  });
}

export function financeDisabledResponse(request: NextRequest): NextResponse {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  return privateJson(
    errorEnvelope({
      code: "FINANCE_LIVE_DISABLED",
      message:
        "Live fee collections are currently turned off on this environment. Please contact the school office counter.",
      requestId,
    }),
    403,
    requestId
  );
}
