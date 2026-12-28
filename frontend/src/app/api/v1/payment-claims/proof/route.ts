import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import {
  createPhase3AdminClient,
  detectAllowedFileMime,
  sha256Hex,
  verifySameOriginCsrf,
} from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { hasSchoolCapability, resolveServerIdentity } from "@/lib/auth/identity";
import { isLiveFinanceEnabled } from "@/server/finance/db";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;
const MAX_PROOF_BYTES = 5 * 1024 * 1024;

/**
 * Private payment proof upload (`POST`, multipart) and short-lived 60s download (`GET`).
 * Stored exclusively in private bucket `payment-proofs` under random keys `<school>/<instruction>/<uuid>.<ext>`.
 * Zero public URLs; magic-byte validation enforced server-side.
 */
export async function POST(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  if (!verifySameOriginCsrf(request).ok) {
    return privateJson(errorEnvelope({ code: "CSRF_DENIED", message: "Request rejected.", requestId }), 403, requestId);
  }
  if (!isLiveFinanceEnabled()) {
    return privateJson(errorEnvelope({ code: "FINANCE_LIVE_DISABLED", message: "Proof uploads are paused on this environment.", requestId }), 403, requestId);
  }

  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) return privateJson(errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Service unavailable.", requestId }), 503, requestId);
  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok || !identity.profile) {
    return privateJson(errorEnvelope({ code: "AUTH_REQUIRED", message: "Please sign in.", requestId }), 401, requestId, routeCtx);
  }

  const form = await request.formData().catch(() => null);
  const instructionId = form ? String(form.get("instructionId") ?? "").trim() : "";
  const file = form?.get("file");
  if (!instructionId || !(file instanceof File)) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Attach a payment proof image or PDF.", requestId }), 422, requestId, routeCtx);
  }
  if (file.size <= 0 || file.size > MAX_PROOF_BYTES) {
    return privateJson(errorEnvelope({ code: "FILE_TOO_LARGE", message: "Proof file must be under 5 MB.", requestId }), 422, requestId, routeCtx);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = detectAllowedFileMime(bytes);
  if (!mime) {
    return privateJson(errorEnvelope({ code: "UNSUPPORTED_TYPE", message: "Only PDF, JPEG, PNG, or WebP payment proofs are accepted.", requestId }), 422, requestId, routeCtx);
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Storage service unavailable.", requestId }), 503, requestId, routeCtx);

  const { data: instr } = await admin
    .from("payment_instructions")
    .select("id, school_id, created_by")
    .eq("id", instructionId)
    .maybeSingle();

  if (!instr || instr.created_by !== identity.profile.id) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Payment instruction not found.", requestId }), 404, requestId, routeCtx);
  }

  const ext = mime === "application/pdf" ? "pdf" : mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const objectKey = `${instr.school_id}/${instr.id}/${crypto.randomUUID()}.${ext}`;
  const digest = await sha256Hex(bytes);

  const { error: upErr } = await admin.storage.from("payment-proofs").upload(objectKey, bytes, {
    contentType: mime,
    upsert: false,
  });
  if (upErr) {
    return privateJson(errorEnvelope({ code: "UPLOAD_FAILED", message: "Could not store proof file. Please try again.", requestId }), 500, requestId, routeCtx);
  }

  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data: intent, error: iErr } = await admin
    .from("payment_proof_intents")
    .insert({
      school_id: instr.school_id,
      instruction_id: instr.id,
      object_key: objectKey,
      original_filename: file.name.slice(0, 120),
      mime_type: mime,
      size_bytes: bytes.byteLength,
      sha256_hex: digest,
      scan_status: "quarantined",
      uploader_profile_id: identity.profile.id,
      expires_at: expiresAt,
    })
    .select("id, mime_type, size_bytes, scan_status")
    .single();

  if (iErr || !intent) {
    await admin.storage.from("payment-proofs").remove([objectKey]).catch(() => {});
    return privateJson(errorEnvelope({ code: "UPLOAD_FAILED", message: "Could not record proof metadata.", requestId }), 500, requestId, routeCtx);
  }

  return privateJson({ success: true, requestId, proofIntent: intent }, 201, requestId, routeCtx);
}

export async function GET(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const claimId = request.nextUrl.searchParams.get("claimId")?.trim() || "";
  if (!claimId) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "claimId is required.", requestId }), 422, requestId);
  }

  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) return privateJson(errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Service unavailable.", requestId }), 503, requestId);
  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok || !identity.profile) {
    return privateJson(errorEnvelope({ code: "AUTH_REQUIRED", message: "Please sign in.", requestId }), 401, requestId, routeCtx);
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId }), 503, requestId, routeCtx);

  const { data: claim } = await admin
    .from("payment_claims")
    .select("id, school_id, submitted_by, proof_object_key")
    .eq("id", claimId)
    .maybeSingle();

  if (!claim || !claim.proof_object_key) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Proof file not found.", requestId }), 404, requestId, routeCtx);
  }

  const isSubmitter = claim.submitted_by === identity.profile.id;
  const isStaffVerifier =
    (hasSchoolCapability(identity, claim.school_id, "fees.verify") ||
      hasSchoolCapability(identity, claim.school_id, "finance.claim.review")) &&
    identity.mfa.currentLevel === "aal2";

  if (!isSubmitter && !isStaffVerifier) {
    return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "You do not have permission to view this proof file.", requestId }), 403, requestId, routeCtx);
  }

  const { data: signed, error: sErr } = await admin.storage
    .from("payment-proofs")
    .createSignedUrl(claim.proof_object_key, 60);

  if (sErr || !signed?.signedUrl) {
    return privateJson(errorEnvelope({ code: "SIGNED_URL_FAILED", message: "Could not prepare secure download link.", requestId }), 500, requestId, routeCtx);
  }

  return privateJson(
    { success: true, requestId, signedUrl: signed.signedUrl, expiresInSeconds: 60 },
    200,
    requestId,
    routeCtx
  );
}
