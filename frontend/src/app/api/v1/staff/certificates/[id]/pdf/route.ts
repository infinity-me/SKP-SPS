import { NextRequest } from "next/server";
import contracts from "../../../../../../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { privateJson } from "@/lib/auth/admin-guard";
import { resolveAuthorizedChildren, resolveServerIdentity } from "@/lib/auth/identity";
import { getOpsAdminClient } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;

/**
 * R5 / D19 / D27: Authenticated private certificate PDF download stream.
 * - Never exposes raw Storage URLs or bucket keys.
 * - Re-checks LIVE staff capability (`certificates.read`/`approve`/`revoke`) OR own-student OR
 *   active non-revoked guardian link with `certificates`/`academic` scope!
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) {
    return privateJson(errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Service unavailable.", requestId }), 503, requestId);
  }
  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok || !identity.profile) {
    return privateJson(errorEnvelope({ code: identity.ok ? "AUTH_REQUIRED" : identity.code, message: "Sign in to download this certificate.", requestId }), identity.ok ? 401 : identity.status, requestId, routeCtx);
  }
  const admin = getOpsAdminClient();
  if (!admin) {
    return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Storage unavailable.", requestId }), 503, requestId, routeCtx);
  }

  const { data: cert } = await admin
    .from("issued_certificates")
    .select("id, school_id, student_id, serial_no, pdf_status, pdf_object_key")
    .eq("id", id)
    .maybeSingle();

  if (!cert) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Certificate not found.", requestId }), 404, requestId, routeCtx);
  }

  const isStaff = identity.memberships.some(
    (m) =>
      m.schoolId === cert.school_id &&
      (m.permissionCodes.includes("certificates.read") ||
        m.permissionCodes.includes("certificates.approve") ||
        m.permissionCodes.includes("certificates.revoke"))
  );

  let isFamilyAllowed = false;
  if (!isStaff) {
    const { data: ownStu } = await admin
      .from("students")
      .select("id")
      .eq("school_id", cert.school_id)
      .eq("profile_id", identity.profile.id)
      .eq("id", cert.student_id)
      .maybeSingle();
    if (ownStu) {
      isFamilyAllowed = true;
    } else {
      const children = await resolveAuthorizedChildren(routeCtx.supabase, identity.profile.id);
      isFamilyAllowed = children.some(
        (c) =>
          c.schoolId === cert.school_id &&
          c.studentId === cert.student_id &&
          Array.isArray(c.scopes) &&
          (c.scopes.includes("certificates") || c.scopes.includes("academic"))
      );
    }
  }

  if (!isStaff && !isFamilyAllowed) {
    return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "You do not have permission to download this certificate.", requestId }), 403, requestId, routeCtx);
  }

  if (cert.pdf_status !== "ready" || !cert.pdf_object_key) {
    return privateJson(errorEnvelope({ code: "PDF_NOT_READY", message: "Certificate PDF is not ready yet. Ask the school office to retry generation.", requestId }), 409, requestId, routeCtx);
  }

  const { data: blob, error: dlErr } = await admin.storage.from("certificates").download(cert.pdf_object_key);
  if (dlErr || !blob) {
    return privateJson(errorEnvelope({ code: "DOWNLOAD_FAILED", message: "Could not read certificate PDF from private storage.", requestId }), 502, requestId, routeCtx);
  }
  const ab = await blob.arrayBuffer();
  return new Response(ab, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${String(cert.serial_no).replace(/[^A-Za-z0-9\-_]/g, "")}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
