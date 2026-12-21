import { NextRequest } from "next/server";
import { z } from "zod";
import { flattenFieldErrors, privateJson } from "@/lib/auth/admin-guard";
import { mapPgError, nonDisclosingNotFound, requireRegistryApi } from "@/lib/auth/registry-guard";
import contracts from "../../../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const ALLOWED_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;

const RegisterDocSchema = z.object({
  doc_type: z.enum(["birth_certificate", "tc", "photo", "id_proof", "marksheet", "other"]),
  file_name: z.string().trim().min(1).max(160),
  mime_type: z.enum(ALLOWED_MIME_TYPES),
  byte_size: z.number().int().min(1).max(10 * 1024 * 1024),
  sha256_hex: z.string().regex(/^[0-9a-f]{64}$/, "Provide lowercase 64-char SHA-256 hex digest."),
  object_key: z.string().trim().min(10).max(260).optional(),
});

/**
 * Private student document metadata registry (bytes live ONLY in private `student-documents` bucket).
 * Folder convention strictly matches Storage RLS (`000013`): `<school_id>/<student_id>/<random_key>`.
 * Zero permanent public pupil media URLs!
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: studentId } = await context.params;
  const guard = await requireRegistryApi(request, [
    "students.read",
    "records.read_all",
    "records.write_registry",
  ]);
  if (!guard.ok) return guard.response;

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;

  const { data: docs, error } = await supabase
    .from("student_documents")
    .select("id, doc_type, file_name, mime_type, byte_size, sha256_hex, scan_status, object_key, created_at, archived_at")
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .is("archived_at", null)
    .order("created_at", { ascending: false });

  if (error) return mapPgError(error, guard.requestId, guard.routeCtx);

  const docId = request.nextUrl.searchParams.get("downloadId")?.trim();
  if (docId) {
    const target = (docs ?? []).find((d) => d.id === docId);
    if (!target) return nonDisclosingNotFound(guard.requestId, guard.routeCtx);

    const { data: signed, error: signErr } = await supabase.storage
      .from("student-documents")
      .createSignedUrl(target.object_key, 60);

    if (signErr || !signed?.signedUrl) {
      return privateJson(
        errorEnvelope({
          code: "DOCUMENT_UNAVAILABLE",
          message: "Private document object is not yet uploaded or is unavailable.",
          requestId: guard.requestId,
        }),
        404,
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
        fileName: target.file_name,
        sha256Hex: target.sha256_hex,
      },
      200,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      items: (docs ?? []).map((d) => ({
        id: d.id,
        doc_type: d.doc_type,
        file_name: d.file_name,
        mime_type: d.mime_type,
        byte_size: d.byte_size,
        sha256_hex: d.sha256_hex,
        scan_status: d.scan_status,
        created_at: d.created_at,
        archived_at: d.archived_at,
      })),
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: studentId } = await context.params;
  const guard = await requireRegistryApi(request, ["records.write_registry"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const parsed = RegisterDocSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Provide valid document metadata (type, size <= 10 MB, SHA-256).",
        fieldErrors: flattenFieldErrors(parsed.error.flatten().fieldErrors),
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;

  const { data: student } = await supabase
    .from("students")
    .select("id")
    .eq("school_id", schoolId)
    .eq("id", studentId)
    .maybeSingle();
  if (!student) return nonDisclosingNotFound(guard.requestId, guard.routeCtx);

  const safeName = parsed.data.file_name.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80);
  const expectedPrefix = `${schoolId}/${studentId}/`;
  const objectKey =
    parsed.data.object_key && parsed.data.object_key.startsWith(expectedPrefix)
      ? parsed.data.object_key
      : `${expectedPrefix}${crypto.randomUUID()}-${safeName}`;

  const { data: doc, error } = await supabase
    .from("student_documents")
    .insert({
      school_id: schoolId,
      student_id: studentId,
      doc_type: parsed.data.doc_type,
      object_key: objectKey,
      file_name: parsed.data.file_name,
      mime_type: parsed.data.mime_type,
      byte_size: parsed.data.byte_size,
      sha256_hex: parsed.data.sha256_hex,
      scan_status: "pending",
      uploaded_by: guard.identity.profile?.id ?? null,
    })
    .select("id, doc_type, file_name, mime_type, byte_size, sha256_hex, scan_status, created_at")
    .single();

  if (error || !doc) return mapPgError(error, guard.requestId, guard.routeCtx);

  await supabase.from("student_events").insert({
    school_id: schoolId,
    student_id: studentId,
    actor_profile_id: guard.identity.profile?.id ?? null,
    event_type: "document_added",
    reason: `Registered ${parsed.data.doc_type} metadata`,
    redacted_diff: { docId: doc.id, docType: doc.doc_type, byteSize: doc.byte_size },
  });

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      document: doc,
      uploadBucket: "student-documents",
    },
    201,
    guard.requestId,
    guard.routeCtx
  );
}
