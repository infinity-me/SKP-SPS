import { NextRequest } from "next/server";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import {
  asAnyClient,
  createPhase3AdminClient,
  detectAllowedFileMime,
  resolvePrimarySchoolId,
  safeJsonResponse,
  sha256Hex,
  verifySameOriginCsrf,
} from "@/lib/phase3/server-db";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "birth_certificate",
  "transfer_certificate",
  "previous_marksheet",
  "passport_photo",
  "address_proof",
  "other",
]);
const CLOSED_APP_STATUSES = new Set(["enrolled", "declined", "withdrawn", "expired"]);

/**
 * GET /api/v1/admissions/documents?id=<uuid>
 * Authenticated STAFF ONLY — returns a 60s signed download URL for private `application-files`.
 * Families use POST JSON `{ action: "signed_url", referenceCode, accessToken, docId }` so secret
 * tracking tokens are NEVER placed in query strings or HTTP access logs.
 */
export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["admission.review", "admission.decide", "admission.enrol"], {
    requireAal2: false,
  });
  if (!guard.ok) return guard.response;

  const docId = request.nextUrl.searchParams.get("id") || "";
  if (!docId) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Document ID is required.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const db = asAnyClient(guard.routeCtx.supabase);
  const { data: doc } = await db
    .from("application_documents")
    .select("id, object_key, original_filename, mime_type")
    .eq("school_id", guard.schoolId)
    .eq("id", docId)
    .maybeSingle();

  if (!doc?.object_key) {
    return privateJson(
      errorEnvelope({ code: "NOT_FOUND", message: "Document not found.", requestId: guard.requestId }),
      404,
      guard.requestId,
      guard.routeCtx
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) {
    return privateJson(
      errorEnvelope({ code: "UNAVAILABLE", message: "Private document storage is unavailable.", requestId: guard.requestId }),
      503,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { data: signed, error: sErr } = await admin.storage
    .from("application-files")
    .createSignedUrl(doc.object_key, 60, { download: false });

  if (sErr || !signed?.signedUrl) {
    return privateJson(
      errorEnvelope({ code: "SIGN_FAILED", message: "Could not prepare temporary document link.", requestId: guard.requestId }),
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
      filename: doc.original_filename,
      mimeType: doc.mime_type,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

/**
 * POST /api/v1/admissions/documents
 * - JSON `{ action: "signed_url", referenceCode, accessToken, docId }`: 60s family preview URL.
 * - multipart/form-data: uploads a versioned private document with magic-byte check & orphan cleanup.
 */
export async function POST(request: NextRequest) {
  const csrf = verifySameOriginCsrf(request);
  if (!csrf.ok) {
    return safeJsonResponse({ success: false, message: "Request rejected for security reasons." }, 403);
  }

  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (body?.action !== "signed_url") {
      return safeJsonResponse({ success: false, message: "Unsupported document action." }, 400);
    }
    const referenceCode = String(body.referenceCode || "").trim().toUpperCase();
    const accessToken = String(body.accessToken || "").trim();
    const docId = String(body.docId || "").trim();
    if (!referenceCode || accessToken.length < 20 || !docId) {
      return safeJsonResponse({ success: false, message: "Unable to verify your application access." }, 403);
    }

    const admin = createPhase3AdminClient();
    if (!admin) return safeJsonResponse({ success: false, message: "Document service unavailable." }, 503);
    const schoolId = await resolvePrimarySchoolId(admin);
    if (!schoolId) return safeJsonResponse({ success: false, message: "School configuration unavailable." }, 503);

    const tokenHash = await sha256Hex(accessToken);
    const { data: app } = await admin
      .from("applications")
      .select("id")
      .eq("school_id", schoolId)
      .eq("reference_code", referenceCode)
      .maybeSingle();

    const { data: tok } = app
      ? await admin
          .from("application_access_tokens")
          .select("id, expires_at, revoked_at, failed_attempts, max_attempts")
          .eq("school_id", schoolId)
          .eq("application_id", app.id)
          .eq("token_hash", tokenHash)
          .maybeSingle()
      : { data: null };

    if (!app || !tok || tok.revoked_at || tok.failed_attempts >= tok.max_attempts || new Date(tok.expires_at).getTime() <= Date.now()) {
      return safeJsonResponse({ success: false, message: "Unable to verify your application access." }, 403);
    }

    const { data: doc } = await admin
      .from("application_documents")
      .select("object_key, original_filename")
      .eq("school_id", schoolId)
      .eq("application_id", app.id)
      .eq("id", docId)
      .maybeSingle();

    if (!doc?.object_key) {
      return safeJsonResponse({ success: false, message: "Document not found." }, 404);
    }

    const { data: signed, error: sErr } = await admin.storage
      .from("application-files")
      .createSignedUrl(doc.object_key, 60, { download: false });

    if (sErr || !signed?.signedUrl) {
      return safeJsonResponse({ success: false, message: "Could not open document right now." }, 500);
    }
    return safeJsonResponse({ success: true, signedUrl: signed.signedUrl, expiresInSeconds: 60 });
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
        .select("id, expires_at, revoked_at, failed_attempts, max_attempts")
        .eq("school_id", schoolId)
        .eq("application_id", app.id)
        .eq("token_hash", tokenHash)
        .maybeSingle()
    : { data: null };

  if (!app || !tok || tok.revoked_at || tok.failed_attempts >= tok.max_attempts || new Date(tok.expires_at).getTime() <= Date.now()) {
    return safeJsonResponse({ success: false, message: "Unable to verify your application access." }, 403);
  }

  if (CLOSED_APP_STATUSES.has(app.status)) {
    return safeJsonResponse({ success: false, message: "This application is closed and no longer accepts document uploads." }, 409);
  }

  const { data: prevDocs } = await admin
    .from("application_documents")
    .select("version_no")
    .eq("school_id", schoolId)
    .eq("application_id", app.id)
    .eq("doc_type", docType)
    .order("version_no", { ascending: false })
    .limit(1);

  const nextVersion = Number(prevDocs?.[0]?.version_no ?? 0) + 1;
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
      version_no: nextVersion,
    })
    .select("id, doc_type, validation_status, version_no")
    .single();

  if (dbErr) {
    // Clean up orphaned object if metadata insert fails.
    await admin.storage.from("application-files").remove([objectKey]).catch(() => undefined);
    return safeJsonResponse({ success: false, message: "Uploaded file could not be recorded." }, 500);
  }

  return safeJsonResponse({ success: true, document: row }, 201);
}
