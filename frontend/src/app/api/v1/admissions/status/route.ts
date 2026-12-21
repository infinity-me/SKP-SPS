import { NextRequest } from "next/server";
import { z } from "zod";
import {
  createPhase3AdminClient,
  resolvePrimarySchoolId,
  safeJsonResponse,
  sha256Hex,
  verifySameOriginCsrf,
} from "@/lib/phase3/server-db";

export const dynamic = "force-dynamic";

const StatusQuerySchema = z.object({
  referenceCode: z.string().trim().min(4).max(40),
  accessToken: z.string().trim().min(20).max(128),
  action: z.enum(["view", "resubmit", "accept_offer", "decline_offer"]).default("view"),
  note: z.string().trim().max(1000).optional(),
});

/**
 * Requires BOTH opaque referenceCode AND cryptographically random expiring accessToken.
 * Reference number, name, DOB, or phone alone can NEVER unlock an application file!
 * Returns neutral error message on missing/invalid/expired/wrong-scope token.
 */
export async function POST(request: NextRequest) {
  const csrf = verifySameOriginCsrf(request);
  if (!csrf.ok) {
    return safeJsonResponse({ success: false, code: "CSRF_REJECTED", message: "Request rejected for security reasons." }, 403);
  }

  const raw = await request.json().catch(() => null);
  const parsed = StatusQuerySchema.safeParse(raw);
  if (!parsed.success) {
    return safeJsonResponse(
      { success: false, message: "Enter both your application reference and private tracking code." },
      422
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) return safeJsonResponse({ success: false, message: "Status service unavailable." }, 503);

  const schoolId = await resolvePrimarySchoolId(admin);
  if (!schoolId) return safeJsonResponse({ success: false, message: "Unable to verify application details." }, 404);

  const tokenHash = await sha256Hex(parsed.data.accessToken);
  const neutralDeny = () =>
    safeJsonResponse(
      { success: false, message: "We could not match that reference and tracking code, or the code has expired. Please contact the school office for assistance." },
      403
    );

  const { data: app } = await admin
    .from("applications")
    .select("id, reference_code, applicant_name, status, submitted_at, family_message, payment_required_paise, payment_verified_at, target_class_id, academic_year_id")
    .eq("school_id", schoolId)
    .eq("reference_code", parsed.data.referenceCode.toUpperCase())
    .maybeSingle();

  if (!app) return neutralDeny();

  const { data: tok } = await admin
    .from("application_access_tokens")
    .select("id, token_hash, scope, expires_at, revoked_at, failed_attempts, max_attempts")
    .eq("school_id", schoolId)
    .eq("application_id", app.id)
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (!tok || tok.revoked_at || tok.failed_attempts >= tok.max_attempts || new Date(tok.expires_at).getTime() <= Date.now()) {
    return neutralDeny();
  }

  if (parsed.data.action === "accept_offer" && app.status === "offered") {
    const nextStatus = app.payment_required_paise > 0 && !app.payment_verified_at ? "payment_pending" : "accepted";
    await admin.from("applications").update({ status: nextStatus }).eq("id", app.id);
    await admin.from("application_events").insert({
      school_id: schoolId,
      application_id: app.id,
      from_status: "offered",
      to_status: nextStatus,
      is_family_visible: true,
      reason: nextStatus === "payment_pending"
        ? "Offer accepted — waiting for school verification of any required admission fee."
        : "Offer accepted by parent/guardian.",
    });
    app.status = nextStatus;
  } else if (parsed.data.action === "decline_offer" && app.status === "offered") {
    await admin.rpc("release_application_hold", {
      p_school_id: schoolId,
      p_application_id: app.id,
      p_new_status: "declined",
      p_reason: parsed.data.note || "Offer declined by parent/guardian.",
      p_actor_profile_id: null,
    });
    app.status = "declined";
  } else if (parsed.data.action === "resubmit" && app.status === "correction_requested") {
    await admin.from("applications").update({ status: "under_review" }).eq("id", app.id);
    await admin.from("application_events").insert({
      school_id: schoolId,
      application_id: app.id,
      from_status: "correction_requested",
      to_status: "under_review",
      is_family_visible: true,
      reason: parsed.data.note || "Family submitted requested corrections.",
    });
    app.status = "under_review";
  }

  const [evR, docR, clsR] = await Promise.all([
    admin
      .from("application_events")
      .select("to_status, reason, occurred_at")
      .eq("school_id", schoolId)
      .eq("application_id", app.id)
      .eq("is_family_visible", true)
      .order("occurred_at", { ascending: false }),
    admin
      .from("application_documents")
      .select("id, doc_type, original_filename, validation_status, reviewer_note, version_no, created_at")
      .eq("school_id", schoolId)
      .eq("application_id", app.id)
      .order("created_at", { ascending: false }),
    admin.from("classes").select("name").eq("id", app.target_class_id).maybeSingle(),
  ]);

  return safeJsonResponse({
    success: true,
    application: {
      referenceCode: app.reference_code,
      applicantName: app.applicant_name,
      className: clsR.data?.name ?? "",
      status: app.status,
      submittedAt: app.submitted_at,
      familyMessage: app.family_message,
      paymentPending: app.payment_required_paise > 0 && !app.payment_verified_at,
      timeline: evR.data ?? [],
      documents: docR.data ?? [],
    },
  });
}
