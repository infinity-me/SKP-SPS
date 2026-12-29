import { NextRequest } from "next/server";
import { z } from "zod";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import {
  createPhase3AdminClient,
  resolvePrimarySchoolId,
  safeJsonResponse,
  sha256Hex,
  verifySameOriginCsrf,
} from "@/lib/phase3/server-db";

const { selectCurrentApplicationOffer } = opsDomain;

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
 * Returns identical neutral 403 on missing/invalid/expired/revoked/locked-out codes.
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

  const refUpper = parsed.data.referenceCode.toUpperCase();
  const tokenHash = await sha256Hex(parsed.data.accessToken);
  const neutralDeny = () =>
    safeJsonResponse(
      {
        success: false,
        message: "We could not match that reference and tracking code, or the code has expired. Please contact the school office for assistance.",
      },
      403
    );

  const { data: app } = await admin
    .from("applications")
    .select(
      "id, intake_id, reference_code, applicant_name, status, submitted_at, family_message, payment_required_paise, payment_verified_at, target_class_id, academic_year_id"
    )
    .eq("school_id", schoolId)
    .eq("reference_code", refUpper)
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
    // Record failed attempts against active non-revoked tokens for brute-force lockout, while returning identical neutral 403.
    if (!tok) {
      const { data: activeToks } = await admin
        .from("application_access_tokens")
        .select("id, failed_attempts")
        .eq("school_id", schoolId)
        .eq("application_id", app.id)
        .is("revoked_at", null);
      if (Array.isArray(activeToks)) {
        await Promise.all(
          activeToks.map((t) =>
            admin
              .from("application_access_tokens")
              .update({ failed_attempts: Number(t.failed_attempts ?? 0) + 1 })
              .eq("id", t.id)
          )
        );
      }
    }
    return neutralDeny();
  }

  let currentStatus = app.status;
  if (parsed.data.action !== "view") {
    const { data: mutated, error: mErr } = await admin.rpc("mutate_application_family_action", {
      p_school_id: schoolId,
      p_reference_code: refUpper,
      p_token_hash: tokenHash,
      p_action: parsed.data.action,
      p_note: parsed.data.note ?? null,
    });
    if (mErr) {
      const msg = mErr.message || "";
      if (msg.includes("ACCESS_DENIED")) return neutralDeny();
      return safeJsonResponse(
        { success: false, code: "INVALID_TRANSITION", message: "That action is not available for the current application status." },
        409
      );
    }
    if (mutated && typeof mutated === "object" && "status" in mutated) {
      currentStatus = String((mutated as { status: string }).status);
    }
  }

  const [evR, docR, clsR, intakeR, offerR] = await Promise.all([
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
    app.intake_id
      ? admin.from("admission_intakes").select("required_docs").eq("id", app.intake_id).maybeSingle()
      : Promise.resolve({ data: null }),
    admin
      .from("application_offers")
      .select("id, expires_at, status, offered_at")
      .eq("school_id", schoolId)
      .eq("application_id", app.id)
      .order("offered_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(10),
  ]);

  if (evR.error || docR.error || offerR.error) {
    return safeJsonResponse(
      { success: false, code: "QUERY_FAILED", message: "Could not load your current application details right now. Please try again." },
      503
    );
  }

  const activeOffer = selectCurrentApplicationOffer(offerR.data ?? []);

  return safeJsonResponse({
    success: true,
    application: {
      referenceCode: app.reference_code,
      applicantName: app.applicant_name,
      className: clsR.data?.name ?? "",
      status: currentStatus,
      submittedAt: app.submitted_at,
      familyMessage: app.family_message,
      paymentPending: Number(app.payment_required_paise || 0) > 0 && !app.payment_verified_at,
      requiredDocs: Array.isArray(intakeR.data?.required_docs) ? intakeR.data.required_docs : [],
      offerExpiresAt: activeOffer?.expiresAt ?? null,
      offerStatus: activeOffer ? "active" : null,
      timeline: evR.data ?? [],
      documents: docR.data ?? [],
    },
  });
}
