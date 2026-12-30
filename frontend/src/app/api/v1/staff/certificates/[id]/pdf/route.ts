import { NextRequest } from "next/server";
import contracts from "../../../../../../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { privateJson } from "@/lib/auth/admin-guard";
import { resolveAuthorizedChildren, resolveServerIdentity } from "@/lib/auth/identity";
import { getOpsAdminClient, isDepartmentEnabled } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;

/**
 * P8-00.2 / R5 / D19 / D27: Authenticated private certificate PDF download stream.
 * - Never exposes raw Storage URLs or bucket keys.
 * - For guardians: requires the EXACT active `certificates` grant (NO `academic` fallback!).
 * - Verifies department state (`certificates_enabled`) for non-staff family downloads.
 * - Marks revoked originals clearly via `X-Certificate-Status: revoked` without overwriting historical bytes.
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
    .select("id, school_id, student_id, serial_no, pdf_status, pdf_object_key, revoked_at")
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
    const certEnabled = await isDepartmentEnabled(admin, cert.school_id, "certificates_enabled");
    if (!certEnabled) {
      return privateJson(errorEnvelope({ code: "DEPARTMENT_DISABLED", message: "Certificates are not currently active for this school.", requestId }), 403, requestId, routeCtx);
    }
    const allowOwnStudent =
      identity.authEntryMode === "student_id" || identity.authEntryMode === null;
    const allowGuardianChildren =
      identity.authEntryMode === "guardian_email" || identity.authEntryMode === null;
    const { data: ownStu } = allowOwnStudent
      ? await admin
          .from("students")
          .select("id")
          .eq("school_id", cert.school_id)
          .eq("profile_id", identity.profile.id)
          .eq("id", cert.student_id)
          .maybeSingle()
      : { data: null };
    if (ownStu) {
      isFamilyAllowed = true;
    } else if (allowGuardianChildren) {
      const children = await resolveAuthorizedChildren(routeCtx.supabase, identity.profile.id);
      // P8-00.2: STRICT `certificates` scope — `academic` alone NEVER grants certificate PDF access!
      isFamilyAllowed = children.some(
        (c) =>
          c.schoolId === cert.school_id &&
          c.studentId === cert.student_id &&
          Array.isArray(c.scopes) &&
          c.scopes.includes("certificates")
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
  const safeSerial = String(cert.serial_no || "certificate").replace(/[^a-zA-Z0-9._-]/g, "_");
  return new Response(ab, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${safeSerial}${cert.revoked_at ? "_REVOKED" : ""}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Certificate-Status": cert.revoked_at ? "revoked" : "valid",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Request-Id": requestId,
    },
  });
}
