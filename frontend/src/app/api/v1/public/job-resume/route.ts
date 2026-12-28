import { NextRequest } from "next/server";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import {
  asAnyClient,
  createPhase3AdminClient,
  detectAllowedFileMime,
  isExternalDeliveryEnabled,
  makeReferenceCode,
  resolvePrimarySchoolId,
  safeJsonResponse,
  sha256Hex,
  verifySameOriginCsrf,
} from "@/lib/phase3/server-db";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

/**
 * GET /api/v1/public/job-resume?id=<jobApplicationId>
 * Strictly HR-only (`hr.read` / `hr.manage`). Returns a 60s signed download URL from private `staff-records`.
 */
export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["hr.read", "hr.manage"], { requireAal2: false });
  if (!guard.ok) return guard.response;

  const id = request.nextUrl.searchParams.get("id") || "";
  if (!id) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Application ID is required.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const db = asAnyClient(guard.routeCtx.supabase);
  const { data: app } = await db
    .from("job_applications")
    .select("id, resume_object_key, resume_mime, applicant_name")
    .eq("id", id)
    .eq("school_id", guard.schoolId)
    .maybeSingle();

  if (!app?.resume_object_key) {
    return privateJson(
      errorEnvelope({ code: "NOT_FOUND", message: "No résumé attached to this application.", requestId: guard.requestId }),
      404,
      guard.requestId,
      guard.routeCtx
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) {
    return privateJson(
      errorEnvelope({ code: "UNAVAILABLE", message: "Private résumé storage is unavailable.", requestId: guard.requestId }),
      503,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { data: signed, error: sErr } = await admin.storage
    .from("staff-records")
    .createSignedUrl(app.resume_object_key, 60, { download: false });

  if (sErr || !signed?.signedUrl) {
    return privateJson(
      errorEnvelope({ code: "SIGN_FAILED", message: "Could not open résumé link right now.", requestId: guard.requestId }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      signedUrl: signed.signedUrl,
      expiresInSeconds: 60,
      mimeType: app.resume_mime,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

/**
 * POST /api/v1/public/job-resume
 * Multipart job application submission with optional private PDF/JPEG/PNG résumé uploaded to `staff-records`.
 * Cleans up the uploaded object immediately if the DB insert fails.
 */
export async function POST(request: NextRequest) {
  const csrf = verifySameOriginCsrf(request);
  if (!csrf.ok) {
    return safeJsonResponse({ success: false, code: "CSRF_REJECTED", message: "Request rejected for security reasons." }, 403);
  }

  const form = await request.formData().catch(() => null);
  if (!form) return safeJsonResponse({ success: false, message: "Invalid application submission." }, 400);

  const vacancyId = String(form.get("vacancyId") || "").trim();
  const applicantName = String(form.get("applicantName") || "").trim();
  const phone = String(form.get("phone") || "").trim();
  const email = String(form.get("email") || "").trim();
  const summary = String(form.get("summary") || "").trim();
  const resume = form.get("resume");

  if (!vacancyId || applicantName.length < 2 || !/^[0-9+\-\s]{7,20}$/.test(phone) || summary.length < 10) {
    return safeJsonResponse(
      { success: false, code: "VALIDATION_FAILED", message: "Fill in name, valid phone, and a short summary (at least 10 characters)." },
      422
    );
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return safeJsonResponse({ success: false, code: "VALIDATION_FAILED", message: "Enter a valid email address." }, 422);
  }

  const admin = createPhase3AdminClient();
  if (!admin) {
    return safeJsonResponse(
      { success: false, code: "SERVICE_UNAVAILABLE", message: "Job applications are temporarily unavailable." },
      503
    );
  }
  const schoolId = await resolvePrimarySchoolId(admin);
  if (!schoolId) return safeJsonResponse({ success: false, message: "School configuration unavailable." }, 503);

  const { data: vac } = await admin
    .from("job_vacancies")
    .select("id, status, closes_on")
    .eq("school_id", schoolId)
    .eq("id", vacancyId)
    .maybeSingle();

  if (!vac || vac.status !== "open") {
    return safeJsonResponse({ success: false, message: "This vacancy is no longer open for applications." }, 409);
  }

  let resumeKey: string | null = null;
  let resumeMime: string | null = null;
  let resumeBytes: number | null = null;
  let resumeSha: string | null = null;

  if (resume instanceof File && resume.size > 0) {
    if (resume.size > MAX_BYTES) {
      return safeJsonResponse({ success: false, message: "Résumé must be 5 MB or smaller." }, 422);
    }
    const buf = new Uint8Array(await resume.arrayBuffer());
    const mime = detectAllowedFileMime(buf);
    if (!mime || !(mime in ALLOWED_EXT)) {
      return safeJsonResponse({ success: false, message: "Résumé must be a real PDF, JPEG, or PNG file." }, 422);
    }
    resumeMime = mime;
    resumeBytes = resume.size;
    resumeSha = await sha256Hex(buf);
    resumeKey = `resumes/${schoolId}/${crypto.randomUUID()}.${ALLOWED_EXT[mime]}`;

    const { error: upErr } = await admin.storage
      .from("staff-records")
      .upload(resumeKey, buf, { contentType: mime, upsert: false });

    if (upErr) {
      return safeJsonResponse({ success: false, message: "Could not store résumé securely right now." }, 500);
    }
  }

  const ref = makeReferenceCode("JOB");
  const { error: dbErr } = await admin.from("job_applications").insert({
    school_id: schoolId,
    vacancy_id: vac.id,
    reference_code: ref,
    applicant_name: applicantName.slice(0, 120),
    contact_phone: phone.slice(0, 20),
    contact_email: email || null,
    summary: summary.slice(0, 3000),
    resume_object_key: resumeKey,
    resume_mime: resumeMime,
    resume_bytes: resumeBytes,
    resume_sha256: resumeSha,
    status: "received",
  });

  if (dbErr) {
    if (resumeKey) {
      await admin.storage.from("staff-records").remove([resumeKey]).catch(() => undefined);
    }
    return safeJsonResponse({ success: false, message: "Could not submit your application right now." }, 500);
  }

  const deliveryNote = isExternalDeliveryEnabled()
    ? "A confirmation message has been queued."
    : "Email and WhatsApp notifications are currently off on this site — please save your reference number below.";

  return safeJsonResponse(
    {
      success: true,
      referenceCode: ref,
      hasResume: Boolean(resumeKey),
      deliveryNote,
    },
    201
  );
}
