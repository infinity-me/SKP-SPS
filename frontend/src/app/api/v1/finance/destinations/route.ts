import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import financeDomain from "../../../../../../../packages/domain/src/finance.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFinanceApi } from "@/server/finance/guard";
import {
  asFinanceClient,
  computeStableAccountKey,
  protectAccountNumberRef,
} from "@/server/finance/db";
import { renderQrSvgFromPayload } from "@/server/finance/qr";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const {
  isValidIfsc,
  isValidUpiId,
  maskAccountNumber,
  buildUpiPaymentUri,
  validateUpiQrPayload,
} = financeDomain;

const DraftDestinationSchema = z.object({
  beneficiaryName: z.string().trim().min(2).max(120),
  bankName: z.string().trim().min(2).max(120),
  accountNumber: z.string().trim().min(6).max(32),
  accountNumberConfirm: z.string().trim().min(6).max(32),
  ifscCode: z.string().trim().min(11).max(11),
  upiId: z.string().trim().max(96).optional().or(z.literal("")),
  branchLabel: z.string().trim().max(120).optional().or(z.literal("")),
  allowedModes: z.array(z.enum(["upi", "bank_transfer"])).min(1),
  referenceInstructions: z.string().trim().min(5).max(300),
  helpContact: z.string().trim().max(120).optional().or(z.literal("")),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  bankConfirmationRef: z.string().trim().max(100).optional().or(z.literal("")),
  submitForReview: z.boolean().default(true),
  reauthConfirmed: z.boolean().default(false),
});

export async function GET(request: NextRequest) {
  const guard = await requireFinanceApi(
    request,
    ["finance.destination.change", "finance.destination.approve", "fees.verify", "fees.read"],
    { requireAal2: true, requireLiveFinance: false }
  );
  if (!guard.ok) return guard.response;

  const db = asFinanceClient(guard.routeCtx.supabase);
  const { data, error } = await db
    .from("payment_destinations")
    .select(
      "id, version_no, receiving_account_key, beneficiary_name, bank_name, account_number_masked, ifsc_code, upi_id, branch_label, allowed_modes, reference_instructions, help_contact, effective_from, effective_to, status, created_by, reviewed_by, reviewed_at, approved_by, approved_at, review_reason, disabled_by, disabled_at, disable_reason, bank_confirmation_ref, created_at, updated_at, version"
    )
    .eq("school_id", guard.schoolId)
    .order("created_at", { ascending: false });

  if (error) {
    return privateJson(
      errorEnvelope({ code: "QUERY_FAILED", message: "Could not load payment accounts.", requestId: guard.requestId }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  const items = (data ?? []).map((d: Record<string, unknown>) => {
    let qrSvg: string | null = null;
    if (d.upi_id && Array.isArray(d.allowed_modes) && d.allowed_modes.includes("upi")) {
      try {
        const uri = buildUpiPaymentUri({ upiId: String(d.upi_id), beneficiaryName: String(d.beneficiary_name) });
        if (validateUpiQrPayload(uri, { upiId: String(d.upi_id) }).ok) {
          qrSvg = renderQrSvgFromPayload(uri, { size: 160 });
        }
      } catch {
        qrSvg = null;
      }
    }
    return { ...d, qrSvg };
  });

  return privateJson({ success: true, requestId: guard.requestId, items }, 200, guard.requestId, guard.routeCtx);
}

export async function POST(request: NextRequest) {
  const guard = await requireFinanceApi(request, ["finance.destination.change"], {
    requireAal2: true,
    requireLiveFinance: true,
  });
  if (!guard.ok) return guard.response;

  const parsed = DraftDestinationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Please check all bank account fields.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const d = parsed.data;
  if (d.accountNumber.replace(/\s+/g, "") !== d.accountNumberConfirm.replace(/\s+/g, "")) {
    return privateJson(
      errorEnvelope({ code: "ACCOUNT_MISMATCH", message: "Account number and confirmation do not match.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }
  if (!isValidIfsc(d.ifscCode)) {
    return privateJson(
      errorEnvelope({ code: "INVALID_IFSC", message: "Enter a valid 11-character Indian IFSC code.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }
  if (d.upiId && !isValidUpiId(d.upiId)) {
    return privateJson(
      errorEnvelope({ code: "INVALID_UPI", message: "Enter a valid UPI ID (e.g., school@bank).", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }
  if (d.effectiveTo && d.effectiveTo < d.effectiveFrom) {
    return privateJson(
      errorEnvelope({ code: "INVALID_DATES", message: "End date cannot be earlier than start date.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  let upiQrPayload: string | null = null;
  if (d.upiId) {
    const uri = buildUpiPaymentUri({ upiId: d.upiId, beneficiaryName: d.beneficiaryName });
    const chk = validateUpiQrPayload(uri, { upiId: d.upiId });
    if (!chk.ok) {
      return privateJson(
        errorEnvelope({ code: "INVALID_QR", message: chk.error || "Invalid UPI QR details.", requestId: guard.requestId }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }
    upiQrPayload = uri;
  }

  const admin = createPhase3AdminClient();
  if (!admin) {
    return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Server storage unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
  }

  const accountKey = await computeStableAccountKey({
    ifscCode: d.ifscCode,
    accountNumber: d.accountNumber,
    upiId: d.upiId || null,
  });
  const masked = maskAccountNumber(d.accountNumber);
  const protectedRef = await protectAccountNumberRef(d.accountNumber);

  // Determine next version number for this receiving_account_key
  const { count } = await admin
    .from("payment_destinations")
    .select("id", { head: true, count: "exact" })
    .eq("school_id", guard.schoolId)
    .eq("receiving_account_key", accountKey);

  const { data: created, error: cErr } = await admin
    .from("payment_destinations")
    .insert({
      school_id: guard.schoolId,
      receiving_account_key: accountKey,
      version_no: (count ?? 0) + 1,
      beneficiary_name: d.beneficiaryName,
      bank_name: d.bankName,
      account_number_masked: masked,
      account_number_ref: protectedRef,
      ifsc_code: d.ifscCode.toUpperCase(),
      upi_id: d.upiId || null,
      upi_qr_payload: upiQrPayload,
      branch_label: d.branchLabel || null,
      allowed_modes: d.allowedModes,
      reference_instructions: d.referenceInstructions,
      help_contact: d.helpContact || null,
      effective_from: d.effectiveFrom,
      effective_to: d.effectiveTo || null,
      bank_confirmation_ref: d.bankConfirmationRef || null,
      reauth_confirmed_at: d.reauthConfirmed ? new Date().toISOString() : null,
      status: d.submitForReview ? "in_review" : "draft",
      created_by: guard.identity.profile!.id,
    })
    .select("id, version_no, receiving_account_key, beneficiary_name, bank_name, account_number_masked, ifsc_code, upi_id, effective_from, effective_to, status, version")
    .single();

  if (cErr || !created) {
    return privateJson(
      errorEnvelope({ code: "CREATE_FAILED", message: "Could not save receiving account proposal.", requestId: guard.requestId }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson({ success: true, requestId: guard.requestId, destination: created }, 201, guard.requestId, guard.routeCtx);
}
