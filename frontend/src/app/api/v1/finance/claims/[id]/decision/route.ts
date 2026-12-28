import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFinanceApi } from "@/server/finance/guard";
import {
  asFinanceClient,
  computePayloadDigest,
  mapFinanceRpcError,
} from "@/server/finance/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const DecisionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("verify"),
    matchedCreditId: z.string().uuid(),
    expectedVersion: z.number().int().positive(),
    receiptSeries: z.string().trim().min(2).max(24).optional(),
    reason: z.string().trim().min(3).max(400),
    allowUnappliedCredit: z.boolean().default(false),
    idempotencyKey: z.string().trim().min(8).max(80).optional(),
    manualRefConfirmNote: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("clarification"),
    expectedVersion: z.number().int().positive(),
    reason: z.string().trim().min(5).max(400),
  }),
  z.object({
    action: z.literal("reject"),
    expectedVersion: z.number().int().positive(),
    reason: z.string().trim().min(5).max(400),
  }),
]);

/**
 * Verify & post a payment claim (`POST /api/v1/finance/claims/[id]/decision`).
 * Uses **`guard.routeCtx.supabase.rpc("finance_post_verified_claim", ...)`** — the REAL
 * authenticated reviewer JWT reaches PostgreSQL directly (never forged by service_role!).
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireFinanceApi(
    request,
    ["fees.verify", "finance.claim.review"],
    { requireAal2: true, requireLiveFinance: true }
  );
  if (!guard.ok) return guard.response;

  const parsed = DecisionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Check the verification decision details.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  if (parsed.data.action === "verify") {
    const payloadDigest = await computePayloadDigest({
      claimId: id,
      matchedCreditId: parsed.data.matchedCreditId,
      allowUnappliedCredit: parsed.data.allowUnappliedCredit,
      receiptSeries: parsed.data.receiptSeries || "",
    });
    const db = asFinanceClient(guard.routeCtx.supabase);
    const { data, error } = await db.rpc("finance_post_verified_claim", {
      p_school_id: guard.schoolId,
      p_claim_id: id,
      p_matched_credit_id: parsed.data.matchedCreditId,
      p_expected_version: parsed.data.expectedVersion,
      p_receipt_series: parsed.data.receiptSeries || null,
      p_review_reason: parsed.data.reason,
      p_allow_unapplied_credit: parsed.data.allowUnappliedCredit,
      p_idempotency_key: parsed.data.idempotencyKey || null,
      p_request_id: guard.requestId,
      p_payload_digest: payloadDigest,
      p_manual_ref_confirm_note: parsed.data.manualRefConfirmNote || null,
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

  // Clarification or rejection (never posts payment/receipt/journal!)
  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const { data: claim } = await admin
    .from("payment_claims")
    .select("id, status, version, submitted_by")
    .eq("school_id", guard.schoolId)
    .eq("id", id)
    .maybeSingle();

  if (!claim) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Claim not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
  }
  if (claim.submitted_by && claim.submitted_by === guard.identity.profile!.id) {
    return privateJson(errorEnvelope({ code: "SELF_APPROVAL_PROHIBITED", message: "You cannot review your own claim.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
  }
  if (claim.version !== parsed.data.expectedVersion) {
    return privateJson(errorEnvelope({ code: "STALE_VERSION", message: "This claim changed while you were reviewing it. Refresh and retry.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
  }
  if (!["submitted", "reviewing", "clarification"].includes(claim.status)) {
    return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "This claim is already finalised.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
  }

  const nextStatus = parsed.data.action === "clarification" ? "clarification" : "rejected";
  await admin
    .from("payment_claims")
    .update({
      status: nextStatus,
      reviewed_by: guard.identity.profile!.id,
      review_reason: parsed.data.reason,
      clarification_note: nextStatus === "clarification" ? parsed.data.reason : undefined,
      version: claim.version + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("id", claim.id)
    .eq("school_id", guard.schoolId);

  return privateJson({ success: true, requestId: guard.requestId, status: nextStatus }, 200, guard.requestId, guard.routeCtx);
}
