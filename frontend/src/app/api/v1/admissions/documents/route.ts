import { NextRequest } from "next/server";
import {
  createPhase3AdminClient,
  detectAllowedFileMime,
  resolvePrimarySchoolId,
  safeJsonResponse,
  sha256Hex,
  verifySameOriginCsrf,
} from "@/lib/phase3/server-db";

export const dynamic = "force-dynamic";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["birth_certificate", "transfer_certificate", "previous_marksheet", "passport_photo", "address_proof", "other"]);

export async function POST(request: NextRequest) {
  const csrf = verifySameOriginCsrf(request);
  if (!csrf.ok) {
    return safeJsonResponse({ success: false, message: "Request rejected for security reasons." }, 403);
  }

  const form = await request.formData().catch(() => null);
  if (!form) return safeJsonResponse({ success: false, message: "Invalid upload payload." }, 400);

  const referenceCode = String(form.get("referenceCode") || "").trim().toUpperCase();
  const accessToken = String(form.get("accessToken") || "").trim();
  const docType = String(form.get("docType") || "other").trim();
  const file = form.get("file");

  if (!referenceCode || accessToken.length < 20 || !(file instanceof File)) {
    return safeJsonResponse({ success: false, message: "Reference code, tracking code, and file are required." }, 422);
  }
  if (!ALLOWED_TYPES.has(docType)) {
    return safeJsonResponse({ success: false, message: "Choose a valid document category." }, 422);
  }
  if (file.size <= 0 || file.size > MAX_BYTES) {
    return safeJsonResponse({ success: false, message: "Document must be smaller than 5 MB." }, 422);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = detectAllowedFileMime(bytes);
  if (!mime) {
    return safeJsonResponse({ success: false, message: "Only PDF, JPEG, PNG, or WebP files are accepted (verified by file content)." }, 422);
  }

  const admin = createPhase3AdminClient();
  if (!admin) return safeJsonResponse({ success: false, message: "Document upload temporarily unavailable." }, 503);

  const schoolId = await resolvePrimarySchoolId(admin);
  if (!schoolId) return safeJsonResponse({ success: false, message: "School configuration unavailable." }, 503);

  const { data: app } = await admin
    .from("applications")
    .select("id, status")
    .eq("school_id", schoolId)
    .eq("reference_code", referenceCode)
    .maybeSingle();

  const tokenHash = await sha256Hex(accessToken);
  const { data: tok } = app
    ? await admin
        .from("application_access_tokens")
        .select("id, expires_at, revoked_at")
        .eq("school_id", schoolId)
        .eq("application_id", app.id)
        .eq("token_hash", tokenHash)
        .maybeSingle()
    : { data: null };

  if (!app || !tok || tok.revoked_at || new Date(tok.expires_at).getTime() <= Date.now()) {
    return safeJsonResponse({ success: false, message: "Unable to verify your application access." }, 403);
  }

  const ext = mime === "application/pdf" ? "pdf" : mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const objectKey = `${schoolId}/${app.id}/${crypto.randomUUID()}.${ext}`;
  const digest = await sha256Hex(bytes);

  const { error: upErr } = await admin.storage
    .from("application-files")
    .upload(objectKey, bytes, { contentType: mime, upsert: false });

  if (upErr) {
    return safeJsonResponse({ success: false, message: "Could not store document securely right now." }, 500);
  }

  const { data: row, error: dbErr } = await admin
    .from("application_documents")
    .insert({
      school_id: schoolId,
      application_id: app.id,
      doc_type: docType,
      original_filename: file.name.slice(0, 120).replace(/[^\w.\-\s()]/g, "_"),
      object_key: objectKey,
      mime_type: mime,
      byte_size: file.size,
      sha256: digest,
      validation_status: "pending_check",
    })
    .select("id, doc_type, validation_status, version_no")
    .single();

  if (dbErr) {
    return safeJsonResponse({ success: false, message: "Uploaded file could not be recorded." }, 500);
  }

  return safeJsonResponse({ success: true, document: row }, 201);
}
