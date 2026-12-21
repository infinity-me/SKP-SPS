import { NextRequest } from "next/server";
import { z } from "zod";
import {
  createPhase3AdminClient,
  generateHashedToken,
  isExternalDeliveryEnabled,
  makeReferenceCode,
  resolvePrimarySchoolId,
  safeJsonResponse,
  sha256Hex,
  verifySameOriginCsrf,
} from "@/lib/phase3/server-db";

export const dynamic = "force-dynamic";

const EnquirySchema = z.object({
  kind: z.literal("enquiry"),
  category: z.enum(["general", "admission", "transport", "callback"]).default("general"),
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().regex(/^[0-9+\-\s]{7,20}$/, "Enter a valid phone number."),
  email: z.string().trim().email().optional().or(z.literal("")),
  message: z.string().trim().min(5).max(2000),
});

const VisitBookSchema = z.object({
  kind: z.literal("visit_book"),
  slotId: z.string().uuid(),
  visitorName: z.string().trim().min(2).max(120),
  phone: z.string().trim().regex(/^[0-9+\-\s]{7,20}$/, "Enter a valid phone number."),
  email: z.string().trim().email().optional().or(z.literal("")),
  purpose: z.string().trim().min(2).max(200).default("Campus tour"),
});

const VisitCancelSchema = z.object({
  kind: z.literal("visit_cancel"),
  referenceCode: z.string().trim().min(4).max(40),
  cancelToken: z.string().trim().min(16).max(128),
});

const AlumniSchema = z.object({
  kind: z.literal("alumni"),
  fullName: z.string().trim().min(2).max(120),
  graduationYear: z.number().int().min(1950).max(2100),
  phone: z.string().trim().max(20).optional().or(z.literal("")),
  email: z.string().trim().email().optional().or(z.literal("")),
  currentCity: z.string().trim().max(100).optional().or(z.literal("")),
  occupation: z.string().trim().max(120).optional().or(z.literal("")),
  consentPublicListing: z.boolean().default(false),
});

const JobApplySchema = z.object({
  kind: z.literal("job_application"),
  vacancyId: z.string().uuid(),
  applicantName: z.string().trim().min(2).max(120),
  phone: z.string().trim().regex(/^[0-9+\-\s]{7,20}$/, "Enter a valid phone number."),
  email: z.string().trim().email().optional().or(z.literal("")),
  summary: z.string().trim().min(10).max(3000),
});

const SubmissionSchema = z.discriminatedUnion("kind", [
  EnquirySchema,
  VisitBookSchema,
  VisitCancelSchema,
  AlumniSchema,
  JobApplySchema,
]);

export async function POST(request: NextRequest) {
  const csrf = verifySameOriginCsrf(request);
  if (!csrf.ok) {
    return safeJsonResponse({ success: false, code: "CSRF_REJECTED", message: "Request rejected for security reasons." }, 403);
  }

  const raw = await request.json().catch(() => null);
  const parsed = SubmissionSchema.safeParse(raw);
  if (!parsed.success) {
    return safeJsonResponse(
      { success: false, code: "VALIDATION_FAILED", message: "Please review your form entries.", issues: parsed.error.flatten().fieldErrors },
      422
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) {
    return safeJsonResponse(
      { success: false, code: "SERVICE_UNAVAILABLE", message: "Online submissions are temporarily unavailable. Please contact the school office directly." },
      503
    );
  }

  const schoolId = await resolvePrimarySchoolId(admin);
  if (!schoolId) {
    return safeJsonResponse({ success: false, message: "School configuration unavailable." }, 503);
  }

  const deliveryNote = isExternalDeliveryEnabled()
    ? "A confirmation message has been queued."
    : "Email and WhatsApp notifications are currently off on this site — please save your reference number below.";

  if (parsed.data.kind === "enquiry") {
    const ref = makeReferenceCode("ENQ");
    const { error } = await admin.from("enquiries").insert({
      school_id: schoolId,
      reference_code: ref,
      category: parsed.data.category,
      name: parsed.data.name,
      phone: parsed.data.phone,
      email: parsed.data.email || null,
      message: parsed.data.message,
      status: "new",
    });
    if (error) return safeJsonResponse({ success: false, message: "Could not save your enquiry right now." }, 500);
    return safeJsonResponse({ success: true, referenceCode: ref, deliveryNote }, 201);
  }

  if (parsed.data.kind === "visit_book") {
    const ref = makeReferenceCode("VST");
    const { token, tokenHash } = await generateHashedToken();
    const { data, error } = await admin.rpc("book_visit_slot", {
      p_school_id: schoolId,
      p_slot_id: parsed.data.slotId,
      p_reference_code: ref,
      p_visitor_name: parsed.data.visitorName,
      p_contact_phone: parsed.data.phone,
      p_contact_email: parsed.data.email || null,
      p_purpose: parsed.data.purpose,
      p_cancel_token_hash: tokenHash,
    });
    if (error) {
      if (error.message?.includes("SLOT_FULL")) {
        return safeJsonResponse({ success: false, code: "SLOT_FULL", message: "That visit time was just filled. Please choose another slot." }, 409);
      }
      if (error.code === "23505") {
        return safeJsonResponse({ success: false, code: "ALREADY_BOOKED", message: "A visit is already booked for this phone number in that slot." }, 409);
      }
      return safeJsonResponse({ success: false, message: "This visit slot is no longer available." }, 409);
    }
    return safeJsonResponse({ success: true, booking: data, cancelToken: token, deliveryNote }, 201);
  }

  if (parsed.data.kind === "visit_cancel") {
    const hash = await sha256Hex(parsed.data.cancelToken);
    const { data: booking } = await admin
      .from("visit_bookings")
      .select("id, slot_id, status, cancel_token_hash")
      .eq("school_id", schoolId)
      .eq("reference_code", parsed.data.referenceCode)
      .maybeSingle();

    if (!booking || booking.cancel_token_hash !== hash || booking.status !== "confirmed") {
      return safeJsonResponse({ success: false, message: "Unable to verify that booking reference and cancellation code." }, 404);
    }
    await admin.from("visit_bookings").update({ status: "cancelled" }).eq("id", booking.id);
    const { data: slot } = await admin.from("visit_slots").select("booked_count").eq("id", booking.slot_id).maybeSingle();
    if (slot) {
      await admin.from("visit_slots").update({ booked_count: Math.max(0, (slot.booked_count ?? 1) - 1) }).eq("id", booking.slot_id);
    }
    return safeJsonResponse({ success: true, status: "cancelled", message: "Your visit booking has been cancelled." });
  }

  if (parsed.data.kind === "alumni") {
    const { error } = await admin.from("alumni_registrations").insert({
      school_id: schoolId,
      full_name: parsed.data.fullName,
      graduation_year: parsed.data.graduationYear,
      contact_phone: parsed.data.phone || null,
      contact_email: parsed.data.email || null,
      current_city: parsed.data.currentCity || null,
      occupation: parsed.data.occupation || null,
      consent_public_listing: parsed.data.consentPublicListing,
      status: "pending",
    });
    if (error) return safeJsonResponse({ success: false, message: "Could not save your alumni registration." }, 500);
    return safeJsonResponse({
      success: true,
      message: "Thank you for registering. Your details stay private unless you consented and the school reviews your entry.",
      deliveryNote,
    }, 201);
  }

  if (parsed.data.kind === "job_application") {
    const { data: vac } = await admin
      .from("job_vacancies")
      .select("id, status, closes_on")
      .eq("school_id", schoolId)
      .eq("id", parsed.data.vacancyId)
      .maybeSingle();
    if (!vac || vac.status !== "open") {
      return safeJsonResponse({ success: false, message: "This vacancy is no longer open for applications." }, 409);
    }
    const ref = makeReferenceCode("JOB");
    const { error } = await admin.from("job_applications").insert({
      school_id: schoolId,
      vacancy_id: vac.id,
      reference_code: ref,
      applicant_name: parsed.data.applicantName,
      contact_phone: parsed.data.phone,
      contact_email: parsed.data.email || null,
      summary: parsed.data.summary,
      status: "received",
    });
    if (error) return safeJsonResponse({ success: false, message: "Could not submit your application right now." }, 500);
    return safeJsonResponse({ success: true, referenceCode: ref, deliveryNote }, 201);
  }

  return safeJsonResponse({ success: false, message: "Unsupported submission." }, 400);
}
