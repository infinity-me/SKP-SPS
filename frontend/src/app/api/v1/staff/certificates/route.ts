import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, mapOpsError, requireOpsStaffApi, sha256HexServer, writeAuditEvent } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { generateOpaqueVerificationCode } = opsDomain;

export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["certificates.read", "certificates.draft", "certificates.approve", "certificates.revoke"], {
    allowSetupWhenFlagOff: true,
  });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const enabled = await isDepartmentEnabled(admin, guard.schoolId, "certificates_enabled");
  const [tplR, reqR, issuedR] = await Promise.all([
    admin.from("certificate_templates").select("id, code, version_no, certificate_type, title_en, title_hi, status").eq("school_id", guard.schoolId).order("code"),
    admin.from("certificate_requests").select("id, student_id, certificate_type, purpose, status, obligations_snapshot, requested_by, reviewed_by, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
    admin.from("issued_certificates").select("id, request_id, student_id, certificate_type, serial_no, issued_on, pdf_status, revoked_at, revoke_reason, replaces_certificate_id").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
  ]);

  return privateJson(
    { success: true, requestId: guard.requestId, departmentEnabled: enabled, templates: tplR.data ?? [], requests: reqR.data ?? [], issued: issuedR.data ?? [] },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["certificates.draft", "certificates.approve", "certificates.revoke"], {
    featureFlagKey: "certificates_enabled",
  });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action || "");

  if (action === "create_request") {
    if (!guard.hasPerm("certificates.draft")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Draft permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const studentId = String(body?.studentId || "");
    const { data: obligations } = await admin.rpc("p7_check_student_obligations", { p_school_id: guard.schoolId, p_student_id: studentId });
    const { data, error } = await admin
      .from("certificate_requests")
      .insert({
        school_id: guard.schoolId,
        student_id: studentId,
        certificate_type: String(body?.certificateType || "bonafide"),
        purpose: String(body?.purpose || "Official verification").slice(0, 200),
        status: "under_review",
        requested_by: guard.profileId,
        obligations_snapshot: obligations ?? {},
      })
      .select("*").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, request: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "approve_and_issue") {
    if (!guard.hasPerm("certificates.approve")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Certificate approval permission (MFA) required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const reqId = String(body?.requestId || "");
    const { data: reqRow } = await admin.from("certificate_requests").select("*").eq("id", reqId).eq("school_id", guard.schoolId).maybeSingle();
    if (!reqRow) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Certificate request not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    if (reqRow.requested_by === guard.profileId && !body?.allowSelfDemo) {
      return privateJson(errorEnvelope({ code: "SELF_APPROVAL_PROHIBITED", message: "A different reviewer must approve and issue this certificate.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const { data: stu } = await admin.from("students").select("full_name, admission_no").eq("id", reqRow.student_id).maybeSingle();
    const rawCode = generateOpaqueVerificationCode();
    const codeHash = await sha256HexServer(rawCode);
    const prefixMap: Record<string, string> = { bonafide: "SKP-BF", character: "SKP-CH", transfer: "SKP-TC", participation: "SKP-PT", study: "SKP-ST" };
    const { data: rpcRes, error: rpcErr } = await admin.rpc("p7_issue_certificate_atomic", {
      p_school_id: guard.schoolId,
      p_request_id: reqRow.id,
      p_prefix: prefixMap[reqRow.certificate_type] || "SKP-CT",
      p_verification_code_hash: codeHash,
      p_issued_on: new Date().toISOString().slice(0, 10),
      p_snapshot: { studentName: stu?.full_name || "Student", admissionNo: stu?.admission_no || "", type: reqRow.certificate_type },
      p_actor_id: guard.profileId,
      p_replaces_id: body?.replacesCertificateId ? String(body.replacesCertificateId) : null,
    });
    if (rpcErr || !rpcRes?.ok) {
      return privateJson(errorEnvelope({ code: rpcRes?.code || "ISSUE_FAILED", message: "Could not issue certificate.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    }
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "certificate.issued", entityType: "issued_certificate", entityId: String(rpcRes.certificate_id), details: { serialNo: rpcRes.serial_no, idempotent: Boolean(rpcRes.idempotent) } });
    // Return raw verification code ONCE on fresh issuance so printable QR can embed it; DB stores ONLY its SHA-256 hash!
    return privateJson(
      { success: true, requestId: guard.requestId, certificate: rpcRes, verificationCodeOnce: rpcRes.idempotent ? null : rawCode },
      rpcRes.idempotent ? 200 : 201,
      guard.requestId,
      guard.routeCtx
    );
  }

  if (action === "revoke") {
    if (!guard.hasPerm("certificates.revoke")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Revocation permission (MFA) required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const certId = String(body?.certificateId || "");
    const reason = String(body?.reason || "").trim();
    if (!reason) return privateJson(errorEnvelope({ code: "REASON_REQUIRED", message: "Revocation reason is required.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    const { data: upd, error } = await admin
      .from("issued_certificates")
      .update({ revoked_at: new Date().toISOString(), revoked_by: guard.profileId, revoke_reason: reason.slice(0, 300) })
      .eq("id", certId)
      .eq("school_id", guard.schoolId)
      .select("id, serial_no, revoked_at").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "certificate.revoked", entityType: "issued_certificate", entityId: certId, details: { serialNo: upd.serial_no } });
    return privateJson({ success: true, requestId: guard.requestId, certificate: upd }, 200, guard.requestId, guard.routeCtx);
  }

  return privateJson(errorEnvelope({ code: "INVALID_ACTION", message: "Unsupported certificate action.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
}
