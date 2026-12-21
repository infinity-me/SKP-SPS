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

  const { data: intake, error: iErr } = await admin
    .from("admission_intakes")
    .select("id, academic_year_id, class_id, opens_at, closes_at, status, payable_on_apply, application_fee_paise")
    .eq("school_id", schoolId)
    .eq("id", parsed.data.intakeId)
    .maybeSingle();

  if (iErr || !intake || intake.status !== "open") {
    return safeJsonResponse(
      { success: false, code: "INTAKE_CLOSED", message: "Admissions for the selected class are currently closed. Please send an enquiry instead." },
      409
    );
  }

  const nowMs = Date.now();
  if (intake.opens_at && new Date(intake.opens_at).getTime() > nowMs) {
    return safeJsonResponse(
      { success: false, code: "INTAKE_NOT_OPEN", message: "Admissions for this class have not opened yet." },
      409
    );
  }
  if (intake.closes_at && new Date(intake.closes_at).getTime() <= nowMs) {
    return safeJsonResponse(
      { success: false, code: "DEADLINE_PASSED", message: "The deadline for this admission intake has passed." },
      409
    );
  }

  const referenceCode = makeReferenceCode("APP");
  const { token, tokenHash } = await generateHashedToken();
  const expiresAt = new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString();
  const nowIso = new Date(nowMs).toISOString();

  const { data: created, error: cErr } = await admin
    .from("applications")
    .insert({
      school_id: schoolId,
      intake_id: intake.id,
      reference_code: referenceCode,
      academic_year_id: intake.academic_year_id,
      target_class_id: intake.class_id,
      applicant_name: parsed.data.applicantName,
      applicant_dob: parsed.data.applicantDob,
      guardian_name: parsed.data.guardianName,
      contact_phone: parsed.data.contactPhone,
      contact_email: parsed.data.contactEmail || null,
      payload: {
        gender: parsed.data.gender ?? null,
        previousSchool: parsed.data.previousSchool || null,
        address: parsed.data.address,
        declarationAcceptedAt: nowIso,
      },
      status: "submitted",
      payment_required_paise: intake.payable_on_apply ? intake.application_fee_paise : 0,
      submitted_at: nowIso,
    })
    .select("id, reference_code, status, submitted_at, payment_required_paise")
    .single();

  if (cErr || !created) {
    return safeJsonResponse({ success: false, message: "Could not submit your application right now. Please try again." }, 500);
  }

  await Promise.all([
    admin.from("application_events").insert({
      school_id: schoolId,
      application_id: created.id,
      from_status: "draft",
      to_status: "submitted",
      is_family_visible: true,
      reason: "Application received by SKP Sainik Public School.",
    }),
    admin.from("application_access_tokens").insert({
      school_id: schoolId,
      application_id: created.id,
      token_hash: tokenHash,
      scope: "status",
      expires_at: expiresAt,
      max_attempts: 10,
    }),
  ]);

  return safeJsonResponse(
    {
      success: true,
      referenceCode: created.reference_code,
      statusAccessToken: token,
      tokenExpiresAt: expiresAt,
      status: created.status,
      submittedAt: created.submitted_at,
      paymentPending: created.payment_required_paise > 0,
      deliveryNote: isExternalDeliveryEnabled()
        ? "An acknowledgement message has been queued."
        : "Email and WhatsApp notifications are off right now — please print or save both your reference code and private tracking code above.",
    },
    201
  );
}
