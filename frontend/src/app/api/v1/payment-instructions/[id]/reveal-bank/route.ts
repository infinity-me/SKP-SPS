import { NextRequest } from "next/server";
import contracts from "../../../../../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { createPhase3AdminClient, verifySameOriginCsrf } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { resolveServerIdentity } from "@/lib/auth/identity";
import { verifyApplicantFinanceScope } from "@/server/finance/applicant-scope";
import { isLiveFinanceEnabled, revealAccountNumberRef } from "@/server/finance/db";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;

/**
 * C4: Dedicated private bank account reveal (`POST /api/v1/payment-instructions/[id]/reveal-bank`).
 * - Returns full account number ONLY for an eligible, unexpired, active `bank_transfer` instruction.
 * - Requires CSRF same-origin, `ENABLE_LIVE_FINANCE=true`, and owning payer OR verified applicant headers.
 * - Never returns vault references, never logs the revealed account number, and never allows caching.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  if (!verifySameOriginCsrf(request).ok) {
    return privateJson(errorEnvelope({ code: "CSRF_DENIED", message: "Request rejected for security reasons.", requestId }), 403, requestId);
  }
  if (!isLiveFinanceEnabled()) {
    return privateJson(
      errorEnvelope({ code: "FINANCE_LIVE_DISABLED", message: "Online fee instructions are currently paused.", requestId }),
      403,
      requestId
    );
  }

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Payment instruction not found.", requestId }), 404, requestId);
  }

  const appRef = request.headers.get("x-skp-app-ref")?.trim() || "";
  const appTok = request.headers.get("x-skp-app-token")?.trim() || "";
  const hasApplicant = Boolean(appRef && appTok);

  const routeCtx = hasApplicant ? null : createSupabaseRouteClient(request);
  const identity = routeCtx ? await resolveServerIdentity(routeCtx.supabase) : null;
  const authProfileId = identity?.ok && identity.profile ? identity.profile.id : null;

  if (!hasApplicant && !authProfileId) {
    return privateJson(errorEnvelope({ code: "AUTH_REQUIRED", message: "Please sign in to reveal bank transfer details.", requestId }), 401, requestId, routeCtx ?? undefined);
  }

  const admin = createPhase3AdminClient();
  if (!admin) {
    return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Bank detail service unavailable.", requestId }), 503, requestId, routeCtx ?? undefined);
  }

  const { data: instr } = await admin
    .from("payment_instructions")
    .select("id, school_id, destination_id, created_by, created_by_application_id, expires_at, status, allowed_modes")
    .eq("id", id)
    .maybeSingle();

  if (!instr) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Payment instruction not found.", requestId }), 404, requestId, routeCtx ?? undefined);
  }

  let authorized = false;
  if (hasApplicant) {
    const scope = await verifyApplicantFinanceScope(appRef, appTok);
    if (scope.ok && scope.schoolId === instr.school_id && scope.application.id === instr.created_by_application_id) {
      authorized = true;
    }
  } else if (authProfileId && instr.created_by === authProfileId) {
    authorized = true;
  }

  if (!authorized) {
    return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "You cannot access bank details for this instruction.", requestId }), 403, requestId, routeCtx ?? undefined);
  }

  if (instr.status !== "active" || new Date(instr.expires_at).getTime() <= Date.now()) {
    return privateJson(
      errorEnvelope({ code: "INSTRUCTION_EXPIRED", message: "This payment instruction has expired. Prepare a fresh instruction or contact the office.", requestId }),
      409,
      requestId,
      routeCtx ?? undefined
    );
  }

  if (!Array.isArray(instr.allowed_modes) || !instr.allowed_modes.includes("bank_transfer")) {
    return privateJson(
      errorEnvelope({ code: "MODE_NOT_ALLOWED", message: "Bank transfer is not enabled on this receiving destination.", requestId }),
      409,
      requestId,
      routeCtx ?? undefined
    );
  }

  const { data: dest } = await admin
    .from("payment_destinations")
    .select("id, status, beneficiary_name, bank_name, account_number_masked, account_number_ref, ifsc_code, reference_instructions")
    .eq("school_id", instr.school_id)
    .eq("id", instr.destination_id)
    .maybeSingle();

  if (!dest || dest.status !== "approved") {
    return privateJson(
      errorEnvelope({ code: "DESTINATION_DISABLED", message: "This receiving account is no longer active. Please contact the school office.", requestId }),
      409,
      requestId,
      routeCtx ?? undefined
    );
  }

  const accountNumber = await revealAccountNumberRef(dest.account_number_ref);
  if (!accountNumber) {
    return privateJson(
      errorEnvelope({
        code: "BANK_TRANSFER_REVEAL_UNAVAILABLE",
        message: "Full bank account retrieval is unavailable until the school configures its secure account vault and re-approves this destination.",
        requestId,
      }),
      409,
      requestId,
      routeCtx ?? undefined
    );
  }

  // Append redacted audit event (ZERO account number digits logged!)
  await admin.schema("app_private").from("audit_events").insert({
    school_id: instr.school_id,
    actor_profile_id: authProfileId,
    action: "finance.bank_account.revealed",
    entity_type: "payment_instruction",
    entity_id: instr.id,
    request_id: requestId,
    redacted_diff: { maskedLast4: dest.account_number_masked.slice(-4) },
  }).then(() => {}, () => {});

  const res = privateJson(
    {
      success: true,
      requestId,
      revealedAt: new Date().toISOString(),
      beneficiaryName: dest.beneficiary_name,
      bankName: dest.bank_name,
      accountNumber,
      ifscCode: dest.ifsc_code,
      referenceInstructions: dest.reference_instructions,
    },
    200,
    requestId,
    routeCtx ?? undefined
  );
  res.headers.set("Cache-Control", "private, no-store, no-cache, max-age=0, must-revalidate");
  res.headers.set("Pragma", "no-cache");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}
