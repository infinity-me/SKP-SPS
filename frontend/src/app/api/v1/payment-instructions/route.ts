import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../packages/contracts/src/index.js";
import financeDomain from "../../../../../../packages/domain/src/finance.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { createPhase3AdminClient, verifySameOriginCsrf } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { resolveAuthorizedChildren, resolveServerIdentity } from "@/lib/auth/identity";
import { generateTrackingCode, isLiveFinanceEnabled, isVaultRefDecryptable } from "@/server/finance/db";
import { renderQrSvgFromPayload } from "@/server/finance/qr";
import { getSchoolTodayIso } from "@/lib/school";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;
const { buildUpiPaymentUri, validateUpiQrPayload } = financeDomain;

const CreateInstructionSchema = z.object({
  studentId: z.string().uuid(),
  allocations: z
    .array(
      z.object({
        invoiceId: z.string().uuid(),
        amountPaise: z.number().int().positive(),
      })
    )
    .min(1)
    .max(25),
  allowedMethod: z.enum(["upi", "bank_transfer"]).optional(),
});

/**
 * Creates an expiring payment instruction bound to the immutable approved destination version.
 * Returns sanitised school bank/UPI instructions and locally generated SVG QR code.
 * Never exposes `account_number_ref` or disabled/future/draft destinations!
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
        message: "Live fee payment instructions are turned off on this environment. Please contact the school office counter.",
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
    return privateJson(errorEnvelope({ code: "AUTH_REQUIRED", message: "Please sign in to pay fees.", requestId }), 401, requestId, routeCtx);
  }

  const raw = await request.json().catch(() => null);
  const parsed = CreateInstructionSchema.safeParse(raw);
  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Select at least one valid fee item.", requestId }), 422, requestId, routeCtx);
  }

  // Verify student self (student_id session) OR active guardian finance scope (guardian_email session)
  const allowGuardianChildren =
    identity.authEntryMode === "guardian_email" || identity.authEntryMode === null;
  const allowOwnStudent =
    identity.authEntryMode === "student_id" || identity.authEntryMode === null;
  const children = allowGuardianChildren
    ? await resolveAuthorizedChildren(routeCtx.supabase, identity.profile.id)
    : [];
  const linkedChild = children.find(
    (c) => c.studentId === parsed.data.studentId && Array.isArray(c.scopes) && c.scopes.includes("finance")
  );

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Payment instruction service unavailable.", requestId }), 503, requestId, routeCtx);

  let schoolId: string | null = linkedChild?.schoolId ?? null;
  if (!schoolId && allowOwnStudent) {
    const { data: own } = await admin
      .from("students")
      .select("id, school_id")
      .eq("id", parsed.data.studentId)
      .eq("profile_id", identity.profile.id)
      .maybeSingle();
    schoolId = own?.school_id ?? null;
  }
  if (!schoolId) {
    return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "You do not have fee access for this student.", requestId }), 403, requestId, routeCtx);
  }

  const { data: debtor } = await admin
    .from("debtor_accounts")
    .select("id")
    .eq("school_id", schoolId)
    .eq("student_id", parsed.data.studentId)
    .maybeSingle();
  if (!debtor) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "No open fee account was found for this student.", requestId }), 404, requestId, routeCtx);
  }

  // Reject duplicate invoice IDs and recompute remaining balances from server rows
  const seen = new Set<string>();
  for (const a of parsed.data.allocations) {
    if (seen.has(a.invoiceId)) {
      return privateJson(errorEnvelope({ code: "DUPLICATE_INVOICE", message: "Duplicate bill selected.", requestId }), 422, requestId, routeCtx);
    }
    seen.add(a.invoiceId);
  }

  const invoiceIds = Array.from(seen);
  const { data: invRows } = await admin
    .from("invoices")
    .select("id, total_paise, concession_paise, state")
    .eq("school_id", schoolId)
    .eq("debtor_id", debtor.id)
    .in("id", invoiceIds);

  if (!invRows || invRows.length !== invoiceIds.length) {
    return privateJson(errorEnvelope({ code: "INVOICE_NOT_ELIGIBLE", message: "One or more selected bills are unavailable.", requestId }), 422, requestId, routeCtx);
  }

  const { data: allocRows } = await admin
    .from("payment_allocations")
    .select("invoice_id, amount_paise")
    .eq("school_id", schoolId)
    .in("invoice_id", invoiceIds);
  const { data: revRows } = await admin
    .from("reversal_allocations")
    .select("invoice_id, amount_paise, reversals!inner(posted_at)")
    .eq("school_id", schoolId)
    .in("invoice_id", invoiceIds);

  const paidMap = new Map<string, number>();
  for (const a of (allocRows ?? []) as Array<{ invoice_id: string; amount_paise: number }>) {
    paidMap.set(a.invoice_id, (paidMap.get(a.invoice_id) ?? 0) + Number(a.amount_paise ?? 0));
  }
  for (const ra of (revRows ?? []) as unknown as Array<{ invoice_id: string; amount_paise: number; reversals?: { posted_at: string | null } | Array<{ posted_at: string | null }> }>) {
    const posted = Array.isArray(ra.reversals) ? ra.reversals[0]?.posted_at : ra.reversals?.posted_at;
    if (posted) {
      paidMap.set(ra.invoice_id, Math.max(0, (paidMap.get(ra.invoice_id) ?? 0) - Number(ra.amount_paise ?? 0)));
    }
  }

  let totalPaise = 0;
  for (const a of parsed.data.allocations) {
    const inv = invRows.find((r) => r.id === a.invoiceId);
    if (!inv || inv.state === "void") {
      return privateJson(errorEnvelope({ code: "INVOICE_VOID", message: "Cannot pay a cancelled bill.", requestId }), 422, requestId, routeCtx);
    }
    const netCharge = Math.max(0, Number(inv.total_paise) - Number(inv.concession_paise ?? 0));
    const remaining = Math.max(0, netCharge - (paidMap.get(inv.id) ?? 0));
    if (a.amountPaise > remaining) {
      return privateJson(errorEnvelope({ code: "EXCEEDS_BALANCE", message: "Payment amount exceeds the remaining bill balance.", requestId }), 422, requestId, routeCtx);
    }
    totalPaise += a.amountPaise;
  }

  // Pick currently effective APPROVED destination (never draft/returned/disabled/future!)
  const todayIso = getSchoolTodayIso();
  const { data: dest } = await admin
    .from("payment_destinations")
    .select("id, version_no, beneficiary_name, bank_name, account_number_masked, account_number_ref, ifsc_code, upi_id, allowed_modes, reference_instructions, help_contact, effective_from, effective_to")
    .eq("school_id", schoolId)
    .eq("status", "approved")
    .lte("effective_from", todayIso)
    .or(`effective_to.is.null,effective_to.gte.${todayIso}`)
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!dest) {
    return privateJson(
      errorEnvelope({
        code: "NO_ACTIVE_DESTINATION",
        message: "The school has not activated an approved receiving account yet. Please pay at the school office counter.",
        requestId,
      }),
      503,
      requestId,
      routeCtx
    );
  }

  const rawModes = Array.isArray(dest.allowed_modes) ? (dest.allowed_modes as string[]) : [];
  const bankTransferAvailable = rawModes.includes("bank_transfer") && isVaultRefDecryptable(dest.account_number_ref);
  const upiAvailable = Boolean(dest.upi_id && rawModes.includes("upi"));
  const effectiveAllowedModes = [
    ...(upiAvailable ? ["upi"] : []),
    ...(rawModes.includes("bank_transfer") ? ["bank_transfer"] : []),
  ];

  const instructionRef = generateTrackingCode("INS");
  const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

  const { data: created, error: cErr } = await admin
    .from("payment_instructions")
    .insert({
      school_id: schoolId,
      debtor_id: debtor.id,
      destination_id: dest.id,
      destination_version_no: dest.version_no,
      instruction_ref: instructionRef,
      amount_paise: totalPaise,
      proposed_allocations: parsed.data.allocations,
      allowed_modes: effectiveAllowedModes.length ? effectiveAllowedModes : dest.allowed_modes,
      expires_at: expiresAt,
      created_by: identity.profile.id,
      status: "active",
    })
    .select("id, instruction_ref, amount_paise, expires_at, destination_version_no")
    .single();

  if (cErr || !created) {
    return privateJson(errorEnvelope({ code: "CREATE_FAILED", message: "Could not prepare payment details. Please try again.", requestId }), 500, requestId, routeCtx);
  }

  let upiUri: string | null = null;
  let qrSvg: string | null = null;
  if (upiAvailable && dest.upi_id) {
    const uri = buildUpiPaymentUri({
      upiId: dest.upi_id,
      beneficiaryName: dest.beneficiary_name,
      amountPaise: totalPaise,
      reference: instructionRef,
      note: `SKP Fee ${instructionRef}`,
    });
    const check = validateUpiQrPayload(uri, { upiId: dest.upi_id, amountPaise: totalPaise });
    if (check.ok) {
      upiUri = uri;
      qrSvg = renderQrSvgFromPayload(uri, { size: 220 });
    }
  }

  return privateJson(
    {
      success: true,
      requestId,
      instruction: {
        id: created.id,
        instructionRef: created.instruction_ref,
        amountPaise: Number(created.amount_paise),
        expiresAt: created.expires_at,
        destinationVersionNo: created.destination_version_no,
      },
      destination: {
        beneficiaryName: dest.beneficiary_name,
        bankName: dest.bank_name,
        accountNumberMasked: dest.account_number_masked,
        ifscCode: dest.ifsc_code,
        upiId: dest.upi_id,
        allowedModes: effectiveAllowedModes,
        bankTransferAvailable,
        bankTransferUnavailableReason:
          rawModes.includes("bank_transfer") && !bankTransferAvailable
            ? "Full bank account reveal is unavailable until the school sets its secure account vault key and re-approves this account. Use UPI or visit the school office."
            : null,
        upiAvailable,
        referenceInstructions: dest.reference_instructions,
        helpContact: dest.help_contact,
      },
      upiUri,
      qrSvg,
      safetyNotice:
        "Please verify the school beneficiary name in your banking app before authorising. Never share your UPI PIN, OTP, card details, or bank login.",
    },
    201,
    requestId,
    routeCtx
  );
}
