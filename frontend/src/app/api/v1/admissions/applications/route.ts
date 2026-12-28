import { NextRequest } from "next/server";
import { z } from "zod";
import {
  createPhase3AdminClient,
  generateHashedToken,
  isExternalDeliveryEnabled,
  makeReferenceCode,
  resolvePrimarySchoolId,
  safeJsonResponse,
  verifySameOriginCsrf,
} from "@/lib/phase3/server-db";

export const dynamic = "force-dynamic";

const SubmitApplicationSchema = z.object({
  intakeId: z.string().uuid(),
  clientRequestId: z.string().trim().min(8).max(80).optional(),
  applicantName: z.string().trim().min(2).max(140),
  applicantDob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format."),
  gender: z.enum(["male", "female", "other", "prefer_not_to_say"]).optional(),
  previousSchool: z.string().trim().max(160).optional().or(z.literal("")),
  guardianName: z.string().trim().min(2).max(140),
  contactPhone: z.string().trim().regex(/^[0-9+\-\s]{7,20}$/, "Enter a valid phone number."),
  contactEmail: z.string().trim().email().optional().or(z.literal("")),
  address: z.string().trim().min(5).max(400),
  declarationAccepted: z.literal(true, { error: "Please confirm the parent/guardian declaration." }),
});

export async function POST(request: NextRequest) {
  const csrf = verifySameOriginCsrf(request);
  if (!csrf.ok) {
    return safeJsonResponse({ success: false, code: "CSRF_REJECTED", message: "Request rejected for security reasons." }, 403);
  }

  const raw = await request.json().catch(() => null);
  const parsed = SubmitApplicationSchema.safeParse(raw);
  if (!parsed.success) {
    return safeJsonResponse(
      { success: false, code: "VALIDATION_FAILED", message: "Please review the highlighted fields.", issues: parsed.error.flatten().fieldErrors },
      422
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) {
    return safeJsonResponse(
      { success: false, code: "SERVICE_UNAVAILABLE", message: "Online applications are temporarily unavailable. Please visit the school office." },
      503
    );
  }

  const schoolId = await resolvePrimarySchoolId(admin);
  if (!schoolId) return safeJsonResponse({ success: false, message: "School configuration unavailable." }, 503);

  const clientRequestId = parsed.data.clientRequestId || crypto.randomUUID();
  const referenceCode = makeReferenceCode("APP");
  const { token, tokenHash } = await generateHashedToken();
  const nowMs = Date.now();
  const expiresAt = new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString();
  const nowIso = new Date(nowMs).toISOString();

  const { data: result, error: rpcErr } = await admin.rpc("submit_admission_application", {
    p_school_id: schoolId,
    p_intake_id: parsed.data.intakeId,
    p_client_request_id: clientRequestId,
    p_reference_code: referenceCode,
    p_applicant_name: parsed.data.applicantName,
    p_applicant_dob: parsed.data.applicantDob,
    p_guardian_name: parsed.data.guardianName,
    p_contact_phone: parsed.data.contactPhone,
    p_contact_email: parsed.data.contactEmail || null,
    p_payload: {
      gender: parsed.data.gender ?? null,
      previousSchool: parsed.data.previousSchool || null,
      address: parsed.data.address,
      declarationAcceptedAt: nowIso,
    },
    p_token_hash: tokenHash,
    p_token_expires_at: expiresAt,
  });

  if (rpcErr || !result) {
    const msg = rpcErr?.message || "";
    if (msg.includes("INTAKE_NOT_OPEN")) {
      return safeJsonResponse(
        { success: false, code: "INTAKE_NOT_OPEN", message: "Admissions for this class have not opened yet." },
        409
      );
    }
    if (msg.includes("DEADLINE_PASSED")) {
      return safeJsonResponse(
        { success: false, code: "DEADLINE_PASSED", message: "The deadline for this admission intake has passed." },
        409
      );
    }
    if (msg.includes("INTAKE_FULL")) {
      return safeJsonResponse(
        { success: false, code: "INTAKE_FULL", message: "All seats for this class are currently filled and waitlisting is closed." },
        409
      );
    }
    if (msg.includes("INTAKE_CLOSED")) {
      return safeJsonResponse(
        { success: false, code: "INTAKE_CLOSED", message: "Admissions for the selected class are currently closed. Please send an enquiry instead." },
        409
      );
    }
    return safeJsonResponse({ success: false, message: "Could not submit your application right now. Please try again." }, 500);
  }

  const row = result as {
    applicationId: string;
    referenceCode: string;
    status: string;
    submittedAt: string;
    paymentRequiredPaise: number;
    replayed: boolean;
  };

  return safeJsonResponse(
    {
      success: true,
      replayed: Boolean(row.replayed),
      referenceCode: row.referenceCode,
      // On replay of an already-committed request, never reveal or replace the original tracking code.
      statusAccessToken: row.replayed ? null : token,
      tokenExpiresAt: row.replayed ? null : expiresAt,
      status: row.status,
      submittedAt: row.submittedAt,
      paymentPending: Number(row.paymentRequiredPaise || 0) > 0,
      deliveryNote: row.replayed
        ? "This submission was already received earlier. Use your saved reference and tracking code, or contact the school office for a fresh link."
        : isExternalDeliveryEnabled()
          ? "An acknowledgement message has been queued."
          : "Email and WhatsApp notifications are off right now — please print or save both your reference code and private tracking code above.",
    },
    row.replayed ? 200 : 201
  );
}
