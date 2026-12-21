import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import domain from "../../../../../../../packages/domain/src/index.js";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope, validatePaymentClaimPayload } = contracts;
const { normalizeBankReference } = domain;

/**
 * Pure validation dry-check for manual bank-transfer payment claims (/api/v1/payment-claims/validate).
 * Persisted submission (/api/v1/payment-claims) activates once the Supabase project is provisioned.
 * Explicitly rejects client-supplied authority fields (verified, receiptNo, status, schoolId, studentId).
 */
export async function POST(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const rawBody = await request.json().catch(() => null);
  const body =
    rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : null;

  if (!body) {
    return NextResponse.json(
      errorEnvelope({ code: "INVALID_JSON", message: "Request body must be valid JSON.", requestId }),
      { status: 422, headers: { "X-Request-Id": requestId } }
    );
  }

  const check = validatePaymentClaimPayload(body);
  if (!check.valid) {
    return NextResponse.json(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Payment claim payload is invalid.",
        fieldErrors: check.errors,
        requestId,
      }),
      { status: 422, headers: { "X-Request-Id": requestId } }
    );
  }

  return NextResponse.json(
    {
      success: true,
      requestId,
      valid: true,
      normalizedRef: normalizeBankReference(body.reference),
      note: "Payload passes Phase 4 contract rules. Persistence requires the Supabase project to be connected.",
    },
    { status: 200, headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" } }
  );
}
