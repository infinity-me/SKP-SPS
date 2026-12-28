import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../packages/contracts/src/index.js";
import domain from "../../../../../../packages/domain/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { createPhase3AdminClient, verifySameOriginCsrf } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { resolveServerIdentity } from "@/lib/auth/identity";
import { generateTrackingCode, isLiveFinanceEnabled } from "@/server/finance/db";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;
const { normalizeBankReference, isValidDateOnly } = domain;

const FORBIDDEN_AUTHORITY_FIELDS = [
  "status", "verified", "receiptNo", "receipt_no", "reviewerId", "schoolId", "studentId", "creditId", "settled",
];

const SubmitClaimSchema = z.object({
  instructionId: z.string().uuid(),
  reference: z.string().trim().min(4).max(64),
  transactionId: z.string().trim().max(64).optional().or(z.literal("")),
  amountPaise: z.number().int().positive(),
  transferDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  method: z.enum(["upi", "bank_transfer"]).default("upi"),
  proofIntentId: z.string().uuid().optional().nullable(),
  idempotencyKey: z.string().trim().min(8).max(80).optional(),
});

const PatchClaimSchema = z.object({
  claimId: z.string().uuid(),
  action: z.enum(["withdraw", "clarify"]),
  note: z.string().trim().min(2).max(500),
});

/**
 * Authenticated payer payment claim submission (`POST`) & withdrawal / clarification (`PATCH`).
 * NEVER changes balances, issues receipts, or writes journals!
 */
export async function POST(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  if (!verifySameOriginCsrf(request).ok) {
    return privateJson(errorEnvelope({ code: "CSRF_DENIED", message: "Request rejected for security reasons.", requestId }), 403, requestId);
  }
  if (!isLiveFinanceEnabled()) {
    return privateJson(
      errorEnvelope({
        code: "FINANCE_LIVE_DISABLED",
        message: "Payment claim submissions are currently turned off on this environment.",
        requestId,
      }),
      403,
      requestId
    );
  }

  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) return privateJson(errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Service unavailable.", requestId }), 503, requestId);
  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok || !identity.profile) {
    return privateJson(errorEnvelope({ code: "AUTH_REQUIRED", message: "Please sign in to submit payment details.", requestId }), 401, requestId, routeCtx);
  }

  const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return privateJson(errorEnvelope({ code: "INVALID_JSON", message: "Invalid request body.", requestId }), 422, requestId, routeCtx);
  }

  for (const key of FORBIDDEN_AUTHORITY_FIELDS) {
    if (key in raw && raw[key] !== undefined) {
      return privateJson(
        errorEnvelope({ code: "FORBIDDEN_FIELD", message: `Field "${key}" cannot be supplied by the client.`, requestId }),
        422,
        requestId,
        routeCtx
      );
    }
  }

  const parsed = SubmitClaimSchema.safeParse(raw);
  if (!parsed.success || !isValidDateOnly(parsed.data.transferDate)) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Please check reference number, amount, and transfer date.", requestId }),
      422,
      requestId,
      routeCtx
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId }), 503, requestId, routeCtx);

  const { data: instr } = await admin
    .from("payment_instructions")
    .select("id, school_id, created_by, amount_paise, expires_at, status, destination_id")
    .eq("id", parsed.data.instructionId)
    .maybeSingle();

  if (!instr || instr.created_by !== identity.profile.id) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Payment instruction not found.", requestId }), 404, requestId, routeCtx);
  }

  // Idempotent retry check
  if (parsed.data.idempotencyKey) {
    const { data: existing } = await admin
      .from("payment_claims")
      .select("id, tracking_code, status, amount_paise")
      .eq("school_id", instr.school_id)
      .eq("submitted_by", identity.profile.id)
      .eq("idempotency_key", parsed.data.idempotencyKey)
      .maybeSingle();
    if (existing) {
      return privateJson(
        {
          success: true,
          replayed: true,
          requestId,
          claim: existing,
          messageEn: "Submitted for verification. Your balance will update after the school confirms receipt.",
          messageHi: "सत्यापन के लिए जमा किया गया। स्कूल द्वारा प्राप्ति की पुष्टि के बाद आपका शेष अपडेट होगा।",
        },
        200,
        requestId,
        routeCtx
      );
    }
  }

  // Expired/disabled destination check — allow routing to manual review instead of telling family to pay again!
  const isExpired = new Date(instr.expires_at).getTime() <= Date.now();
  let proofKey: string | null = null;
  if (parsed.data.proofIntentId) {
    const { data: intent } = await admin
      .from("payment_proof_intents")
      .select("id, object_key, uploader_profile_id, instruction_id, scan_status")
      .eq("id", parsed.data.proofIntentId)
      .eq("school_id", instr.school_id)
      .maybeSingle();
    if (
      !intent ||
      intent.uploader_profile_id !== identity.profile.id ||
      intent.instruction_id !== instr.id ||
      intent.scan_status === "rejected"
    ) {
      return privateJson(errorEnvelope({ code: "INVALID_PROOF", message: "Uploaded proof is not linked to this payment instruction.", requestId }), 422, requestId, routeCtx);
    }
    proofKey = intent.object_key;
  }

  const normalizedRef = normalizeBankReference(parsed.data.reference);
  const trackingCode = generateTrackingCode("CLM");

  // Detect duplicate reference silently (NEVER reveal other payer's info!)
  const { count: dupCount } = await admin
    .from("payment_claims")
    .select("id", { head: true, count: "exact" })
    .eq("school_id", instr.school_id)
    .eq("normalized_ref", normalizedRef)
    .neq("status", "withdrawn");

  const { data: claim, error: insErr } = await admin
    .from("payment_claims")
    .insert({
      school_id: instr.school_id,
      instruction_id: instr.id,
      tracking_code: trackingCode,
      original_ref: parsed.data.reference.trim(),
      normalized_ref: normalizedRef,
      transaction_id: parsed.data.transactionId || null,
      method: parsed.data.method,
      amount_paise: parsed.data.amountPaise,
      transfer_date: parsed.data.transferDate,
      proof_object_key: proofKey,
      proof_intent_id: parsed.data.proofIntentId ?? null,
      status: isExpired || (dupCount ?? 0) > 0 ? "reviewing" : "submitted",
      submitted_by: identity.profile.id,
      idempotency_key: parsed.data.idempotencyKey ?? null,
    })
    .select("id, tracking_code, status, amount_paise, transfer_date, method")
    .single();

  if (insErr || !claim) {
    return privateJson(errorEnvelope({ code: "SUBMIT_FAILED", message: "Could not submit your transfer details right now.", requestId }), 500, requestId, routeCtx);
  }

  if (parsed.data.proofIntentId) {
    await admin
      .from("payment_proof_intents")
      .update({ finalized_at: new Date().toISOString(), scan_status: "verified" })
      .eq("id", parsed.data.proofIntentId);
  }

  return privateJson(
    {
      success: true,
      replayed: false,
      requestId,
      claim,
      receiptIssued: false,
      messageEn: "Submitted for verification. Your balance will update after the school confirms receipt.",
      messageHi: "सत्यापन के लिए जमा किया गया। स्कूल द्वारा प्राप्ति की पुष्टि के बाद आपका शेष अपडेट होगा।",
    },
    201,
    requestId,
    routeCtx
  );
}

export async function PATCH(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  if (!verifySameOriginCsrf(request).ok) {
    return privateJson(errorEnvelope({ code: "CSRF_DENIED", message: "Request rejected.", requestId }), 403, requestId);
  }
  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) return privateJson(errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Service unavailable.", requestId }), 503, requestId);
  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok || !identity.profile) {
    return privateJson(errorEnvelope({ code: "AUTH_REQUIRED", message: "Please sign in.", requestId }), 401, requestId, routeCtx);
  }

  const parsed = PatchClaimSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Invalid claim update.", requestId }), 422, requestId, routeCtx);
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId }), 503, requestId, routeCtx);

  const { data: claim } = await admin
    .from("payment_claims")
    .select("id, school_id, submitted_by, status, version")
    .eq("id", parsed.data.claimId)
    .maybeSingle();

  if (!claim || claim.submitted_by !== identity.profile.id) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Claim not found.", requestId }), 404, requestId, routeCtx);
  }

  if (parsed.data.action === "withdraw") {
    if (!["submitted", "clarification"].includes(claim.status)) {
      return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "Only pending claims can be withdrawn.", requestId }), 409, requestId, routeCtx);
    }
    await admin
      .from("payment_claims")
      .update({ status: "withdrawn", withdrawn_at: new Date().toISOString(), withdrawn_reason: parsed.data.note, version: claim.version + 1 })
      .eq("id", claim.id);
    return privateJson({ success: true, requestId, status: "withdrawn" }, 200, requestId, routeCtx);
  }

  if (claim.status !== "clarification") {
    return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "No clarification is currently requested for this claim.", requestId }), 409, requestId, routeCtx);
  }
  await admin
    .from("payment_claims")
    .update({ status: "reviewing", clarification_response: parsed.data.note, version: claim.version + 1 })
    .eq("id", claim.id);
  return privateJson({ success: true, requestId, status: "reviewing" }, 200, requestId, routeCtx);
}
