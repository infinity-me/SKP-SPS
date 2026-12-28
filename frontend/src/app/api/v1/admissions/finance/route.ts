import { NextRequest } from "next/server";
import { z } from "zod";
import domain from "../../../../../../../packages/domain/src/index.js";
import financeDomain from "../../../../../../../packages/domain/src/finance.js";
import { safeJsonResponse, verifySameOriginCsrf } from "@/lib/phase3/server-db";
import { verifyApplicantFinanceScope } from "@/server/finance/applicant-scope";
import { generateTrackingCode, isLiveFinanceEnabled, isVaultRefDecryptable } from "@/server/finance/db";
import { renderQrSvgFromPayload } from "@/server/finance/qr";
import { getSchoolTodayIso } from "@/lib/school";

export const dynamic = "force-dynamic";

const { normalizeBankReference, isValidDateOnly } = domain;
const { buildUpiPaymentUri, validateUpiQrPayload } = financeDomain;

const ApplicantFinanceSchema = z.object({
  referenceCode: z.string().trim().min(4).max(40),
  accessToken: z.string().trim().min(20).max(128),
  action: z.enum(["summary", "create_instruction", "submit_claim", "withdraw_claim", "clarify_claim"]),
  instructionId: z.string().uuid().optional(),
  claimId: z.string().uuid().optional(),
  reference: z.string().trim().min(4).max(64).optional(),
  transactionId: z.string().trim().max(64).optional(),
  amountPaise: z.number().int().positive().optional(),
  transferDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  method: z.enum(["upi", "bank_transfer"]).optional(),
  note: z.string().trim().max(500).optional(),
  idempotencyKey: z.string().trim().min(8).max(80).optional(),
});

/**
 * Application-scoped finance gateway (`POST /api/v1/admissions/finance`).
 * Requires BOTH opaque referenceCode AND private expiring accessToken on EVERY call.
 * ZERO tokens in URLs, ZERO fake students, ZERO premature enrolment clearance!
 */
export async function POST(request: NextRequest) {
  if (!verifySameOriginCsrf(request).ok) {
    return safeJsonResponse({ success: false, code: "CSRF_REJECTED", message: "Request rejected for security reasons." }, 403);
  }

  const parsed = ApplicantFinanceSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return safeJsonResponse({ success: false, message: "Enter your valid reference and private tracking code." }, 422);
  }

  const scope = await verifyApplicantFinanceScope(parsed.data.referenceCode, parsed.data.accessToken);
  if (!scope.ok) {
    return safeJsonResponse({ success: false, message: scope.message }, scope.status);
  }

  const { admin, schoolId, application, tokenHash } = scope;
  const liveEnabled = isLiveFinanceEnabled();

  if (parsed.data.action === "summary") {
    // Provision single admission fee invoice idempotently ONLY if fee > 0
    let ensured: Record<string, unknown> | null = null;
    if (application.paymentRequiredPaise > 0) {
      const { data: invData } = await admin.rpc("applicant_ensure_admission_invoice", {
        p_school_id: schoolId,
        p_reference_code: application.referenceCode,
        p_token_hash: tokenHash,
      });
      ensured = (invData as Record<string, unknown>) ?? null;
    }

    const debtorId = ensured?.debtorId as string | undefined;
    let claims: unknown[] = [];
    let receipts: unknown[] = [];
    let activeInstruction: unknown = null;

    if (debtorId) {
      const [instrR, payR] = await Promise.all([
        admin
          .from("payment_instructions")
          .select("id, instruction_ref, amount_paise, expires_at, status")
          .eq("school_id", schoolId)
          .eq("debtor_id", debtorId)
          .order("created_at", { ascending: false }),
        admin
          .from("payments")
          .select("id")
          .eq("school_id", schoolId)
          .eq("debtor_id", debtorId),
      ]);
      const instrIds = (instrR.data ?? []).map((i: { id: string }) => i.id);
      const payIds = (payR.data ?? []).map((p: { id: string }) => p.id);
      activeInstruction = (instrR.data ?? []).find((i: { status: string; expires_at: string }) => i.status === "active" && new Date(i.expires_at).getTime() > Date.now()) ?? null;

      const [cR, rR] = await Promise.all([
        instrIds.length > 0
          ? admin
              .from("payment_claims")
              .select("id, instruction_id, tracking_code, amount_paise, transfer_date, method, status, review_reason, clarification_note, created_at")
              .eq("school_id", schoolId)
              .eq("submitted_by_application_id", application.id)
              .order("created_at", { ascending: false })
          : Promise.resolve({ data: [] }),
        payIds.length > 0
          ? admin
              .from("receipts")
              .select("id, series, serial, issued_at, snapshot")
              .eq("school_id", schoolId)
              .in("payment_id", payIds)
              .order("issued_at", { ascending: false })
          : Promise.resolve({ data: [] }),
      ]);
      claims = cR.data ?? [];
      receipts = rR.data ?? [];
    }

    return safeJsonResponse({
      success: true,
      liveFinanceEnabled: liveEnabled,
      application: {
        referenceCode: application.referenceCode,
        applicantName: application.applicantName,
        status: application.status,
        paymentRequiredPaise: application.paymentRequiredPaise,
        paymentVerifiedAt: application.paymentVerifiedAt,
      },
      invoice: ensured,
      activeInstruction,
      claims,
      receipts,
    });
  }

  // All mutating applicant finance actions respect the server live kill switch!
  if (!liveEnabled) {
    return safeJsonResponse(
      { success: false, code: "FINANCE_LIVE_DISABLED", message: "Online fee submissions are currently paused. Please pay at the school office counter." },
      403
    );
  }

  if (parsed.data.action === "create_instruction") {
    if (application.paymentRequiredPaise <= 0) {
      return safeJsonResponse({ success: false, message: "No admission fee is required for this application." }, 422);
    }
    const { data: ensured, error: eErr } = await admin.rpc("applicant_ensure_admission_invoice", {
      p_school_id: schoolId,
      p_reference_code: application.referenceCode,
      p_token_hash: tokenHash,
    });
    if (eErr || !ensured) {
      return safeJsonResponse({ success: false, message: "Could not load your admission bill." }, 500);
    }
    const inv = ensured as { debtorId: string; invoiceId: string; totalPaise: number; netPaidPaise: number };
    const remaining = Math.max(0, Number(inv.totalPaise) - Number(inv.netPaidPaise ?? 0));
    if (remaining <= 0) {
      return safeJsonResponse({ success: false, message: "This admission fee is already paid." }, 409);
    }

    const todayIso = getSchoolTodayIso();
    const { data: dest } = await admin
      .from("payment_destinations")
      .select("id, version_no, beneficiary_name, bank_name, account_number_masked, account_number_ref, ifsc_code, upi_id, allowed_modes, reference_instructions, help_contact")
      .eq("school_id", schoolId)
      .eq("status", "approved")
      .lte("effective_from", todayIso)
      .or(`effective_to.is.null,effective_to.gte.${todayIso}`)
      .order("effective_from", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!dest) {
      return safeJsonResponse({ success: false, message: "No approved receiving account is active yet. Please visit the school office." }, 503);
    }

    const rawModes = Array.isArray(dest.allowed_modes) ? (dest.allowed_modes as string[]) : [];
    const bankTransferAvailable = rawModes.includes("bank_transfer") && isVaultRefDecryptable(dest.account_number_ref);
    const upiAvailable = Boolean(dest.upi_id && rawModes.includes("upi"));

    const instructionRef = generateTrackingCode("AIN");
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const { data: created, error: cErr } = await admin
      .from("payment_instructions")
      .insert({
        school_id: schoolId,
        debtor_id: inv.debtorId,
        destination_id: dest.id,
        destination_version_no: dest.version_no,
        instruction_ref: instructionRef,
        amount_paise: remaining,
        proposed_allocations: [{ invoiceId: inv.invoiceId, amountPaise: remaining }],
        allowed_modes: dest.allowed_modes,
        expires_at: expiresAt,
        created_by: null,
        created_by_application_id: application.id,
        status: "active",
      })
      .select("id, instruction_ref, amount_paise, expires_at")
      .single();

    if (cErr || !created) return safeJsonResponse({ success: false, message: "Could not create payment instructions." }, 500);

    let upiUri: string | null = null;
    let qrSvg: string | null = null;
    if (dest.upi_id && Array.isArray(dest.allowed_modes) && dest.allowed_modes.includes("upi")) {
      const uri = buildUpiPaymentUri({
        upiId: dest.upi_id,
        beneficiaryName: dest.beneficiary_name,
        amountPaise: remaining,
        reference: instructionRef,
        note: `SKP Adm ${application.referenceCode}`,
      });
      if (validateUpiQrPayload(uri, { upiId: dest.upi_id, amountPaise: remaining }).ok) {
        upiUri = uri;
        qrSvg = renderQrSvgFromPayload(uri, { size: 220 });
      }
    }

    return safeJsonResponse({
      success: true,
      instruction: {
        id: created.id,
        instructionRef: created.instruction_ref,
        amountPaise: Number(created.amount_paise),
        expiresAt: created.expires_at,
      },
      destination: {
        beneficiaryName: dest.beneficiary_name,
        bankName: dest.bank_name,
        accountNumberMasked: dest.account_number_masked,
        ifscCode: dest.ifsc_code,
        upiId: dest.upi_id,
        allowedModes: dest.allowed_modes,
        bankTransferAvailable,
        upiAvailable,
        referenceInstructions: dest.reference_instructions,
        helpContact: dest.help_contact,
      },
      upiUri,
      qrSvg,
    }, 201);
  }

  if (parsed.data.action === "submit_claim") {
    if (!parsed.data.instructionId || !parsed.data.reference || !parsed.data.amountPaise || !parsed.data.transferDate || !isValidDateOnly(parsed.data.transferDate)) {
      return safeJsonResponse({ success: false, message: "Enter instruction ID, bank reference/UTR, amount, and transfer date." }, 422);
    }

    const { data: instr } = await admin
      .from("payment_instructions")
      .select("id, school_id, created_by_application_id, expires_at")
      .eq("id", parsed.data.instructionId)
      .eq("school_id", schoolId)
      .maybeSingle();

    if (!instr || instr.created_by_application_id !== application.id) {
      return safeJsonResponse({ success: false, message: "Payment instruction not found for this application." }, 404);
    }

    const trackingCode = generateTrackingCode("CLM");
    const normRef = normalizeBankReference(parsed.data.reference);
    const { data: claim, error: cErr } = await admin
      .from("payment_claims")
      .insert({
        school_id: schoolId,
        instruction_id: instr.id,
        tracking_code: trackingCode,
        original_ref: parsed.data.reference.trim(),
        normalized_ref: normRef,
        transaction_id: parsed.data.transactionId || null,
        method: parsed.data.method || "upi",
        amount_paise: parsed.data.amountPaise,
        transfer_date: parsed.data.transferDate,
        status: new Date(instr.expires_at).getTime() <= Date.now() ? "reviewing" : "submitted",
        submitted_by: null,
        submitted_by_application_id: application.id,
        idempotency_key: parsed.data.idempotencyKey ?? null,
      })
      .select("id, tracking_code, status, amount_paise, transfer_date, method")
      .single();

    if (cErr || !claim) return safeJsonResponse({ success: false, message: "Could not save your transfer details." }, 500);

    await admin.from("application_events").insert({
      school_id: schoolId,
      application_id: application.id,
      from_status: application.status,
      to_status: application.status,
      is_family_visible: true,
      reason: `Payment transfer submitted for verification (${trackingCode}). Balance updates after school confirms receipt.`,
    });

    return safeJsonResponse({
      success: true,
      claim,
      receiptIssued: false,
      messageEn: "Submitted for verification. Your balance will update after the school confirms receipt.",
      messageHi: "सत्यापन के लिए जमा किया गया। स्कूल द्वारा प्राप्ति की पुष्टि के बाद आपका शेष अपडेट होगा।",
    }, 201);
  }

  if (parsed.data.action === "withdraw_claim" || parsed.data.action === "clarify_claim") {
    if (!parsed.data.claimId || !parsed.data.note || parsed.data.note.trim().length < 2) {
      return safeJsonResponse({ success: false, message: "Select a claim and enter a short note." }, 422);
    }
    const { data: cl } = await admin
      .from("payment_claims")
      .select("id, status, version, submitted_by_application_id")
      .eq("school_id", schoolId)
      .eq("id", parsed.data.claimId)
      .maybeSingle();
    if (!cl || cl.submitted_by_application_id !== application.id) {
      return safeJsonResponse({ success: false, message: "Payment claim not found for this application." }, 404);
    }
    if (parsed.data.action === "withdraw_claim") {
      if (!["submitted", "clarification"].includes(cl.status)) {
        return safeJsonResponse({ success: false, message: "Only pending claims can be withdrawn." }, 409);
      }
      await admin
        .from("payment_claims")
        .update({ status: "withdrawn", withdrawn_at: new Date().toISOString(), withdrawn_reason: parsed.data.note.trim(), version: cl.version + 1 })
        .eq("id", cl.id);
      return safeJsonResponse({ success: true, status: "withdrawn" });
    }
    if (cl.status !== "clarification") {
      return safeJsonResponse({ success: false, message: "No clarification is currently requested for this claim." }, 409);
    }
    await admin
      .from("payment_claims")
      .update({ status: "reviewing", clarification_response: parsed.data.note.trim(), version: cl.version + 1 })
      .eq("id", cl.id);
    return safeJsonResponse({ success: true, status: "reviewing" });
  }

  return safeJsonResponse({ success: false, message: "Unsupported action." }, 422);
}
