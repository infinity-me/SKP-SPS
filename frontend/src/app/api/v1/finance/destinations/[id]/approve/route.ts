import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFinanceApi } from "@/server/finance/guard";
import { asFinanceClient, mapFinanceRpcError } from "@/server/finance/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const DecideSchema = z.object({
  action: z.enum(["approve", "return", "disable"]),
  expectedVersion: z.number().int().positive(),
  reason: z.string().trim().min(3).max(400),
});

/**
 * Calls `public.finance_decide_destination` using the REAL authenticated user JWT (`routeCtx.supabase`)!
 * Postgres enforces `auth.uid()`, `aal2`, `session_not_revoked()`, and `created_by <> approved_by`!
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireFinanceApi(
    request,
    ["finance.destination.approve", "finance.destination.change"],
    { requireAal2: true, requireLiveFinance: true }
  );
  if (!guard.ok) return guard.response;

  const parsed = DecideSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Provide a valid action, version, and reason.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const db = asFinanceClient(guard.routeCtx.supabase);
  const { data, error } = await db.rpc("finance_decide_destination", {
    p_school_id: guard.schoolId,
    p_destination_id: id,
    p_action: parsed.data.action,
    p_expected_version: parsed.data.expectedVersion,
    p_reason: parsed.data.reason,
  });

  if (error) {
    const mapped = mapFinanceRpcError(error);
    return privateJson(
      errorEnvelope({ code: mapped.code, message: mapped.message, requestId: guard.requestId }),
      mapped.status,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
}
