import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, mapOpsError, requireOpsStaffApi, sha256HexServer, writeAuditEvent } from "@/server/operations/db";
import { generateCertificatePdf } from "@/server/operations/certificate-pdf";
import { loadDevanagariFontBytes } from "@/server/academics/report-pdf";
import { getUnpublishedSchoolFallback } from "@/lib/school";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { generateOpaqueVerificationCode } = opsDomain;

async function loadSchoolSnapshot(admin: NonNullable<ReturnType<typeof getOpsAdminClient>>, schoolId: string) {
  const { data } = await admin
    .from("school_settings_public")
    .select("school_name, village, road, block_city, district, state, pin_code")
    .eq("school_id", schoolId)
    .maybeSingle();
  const fb = getUnpublishedSchoolFallback();
  return data ?? {
    school_name: fb.schoolName,
    village: fb.village ?? undefined,
    road: fb.road ?? undefined,
    block_city: fb.blockCity ?? undefined,
    district: fb.district ?? undefined,
    state: fb.state ?? undefined,
    pin_code: fb.pinCode ?? undefined,
  };
}

async function renderAndStoreCertificatePdf(params: {
  admin: NonNullable<ReturnType<typeof getOpsAdminClient>>;
  schoolId: string;
  certificateId: string;
  serialNo: string;
  certificateType: string;
  issuedOn: string;
  studentName: string;
  admissionNo?: string;
  purpose: string;
  verifyUrl: string;
  originUrl: string;
  revokedAt?: string | null;
  revokeReason?: string | null;
  attempts: number;
}): Promise<{ ok: boolean; objectKey: string | null; error: string | null }> {
  const objectKey = `${params.schoolId}/${params.certificateId}.pdf`;
  try {
    const [school, devanagariFontBytes] = await Promise.all([
      loadSchoolSnapshot(params.admin, params.schoolId),
      loadDevanagariFontBytes(params.originUrl),
    ]);
    const bytes = await generateCertificatePdf({
      serialNo: params.serialNo,
      certificateType: params.certificateType,
      issuedOn: params.issuedOn,
      studentName: params.studentName,
      admissionNo: params.admissionNo,
      purpose: params.purpose,
      verifyUrl: params.verifyUrl,
      revokedAt: params.revokedAt,
      revokeReason: params.revokeReason,
      school,
      devanagariFontBytes,
    });
    const { error: upErr } = await params.admin.storage.from("certificates").upload(objectKey, bytes, {
      contentType: "application/pdf",
      upsert: true,
    });
    if (upErr) {
      await params.admin
        .from("issued_certificates")
        .update({ pdf_status: "failed", pdf_error: upErr.message.slice(0, 160), pdf_attempts: params.attempts + 1, pdf_updated_at: new Date().toISOString() })
        .eq("id", params.certificateId)
        .eq("school_id", params.schoolId);
      return { ok: false, objectKey: null, error: "Could not save PDF to private storage." };
    }
    await params.admin
      .from("issued_certificates")
      .update({ pdf_status: "ready", pdf_object_key: objectKey, pdf_error: null, pdf_attempts: params.attempts + 1, pdf_updated_at: new Date().toISOString() })
      .eq("id", params.certificateId)
      .eq("school_id", params.schoolId);
    return { ok: true, objectKey, error: null };
  } catch (err) {
    await params.admin
      .from("issued_certificates")
      .update({ pdf_status: "failed", pdf_error: String((err as Error)?.message || "PDF render failed").slice(0, 160), pdf_attempts: params.attempts + 1, pdf_updated_at: new Date().toISOString() })
      .eq("id", params.certificateId)
      .eq("school_id", params.schoolId);
    return { ok: false, objectKey: null, error: "PDF rendering failed." };
  }
}

export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["certificates.read", "certificates.draft", "certificates.approve", "certificates.revoke"], {
    allowSetupWhenFlagOff: true,
  });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const enabled = await isDepartmentEnabled(admin, guard.schoolId, "certificates_enabled");
  const [tplR, reqR, issuedR, stuR] = await Promise.all([
    admin.from("certificate_templates").select("id, code, version_no, certificate_type, title_en, title_hi, status").eq("school_id", guard.schoolId).order("code"),
    admin.from("certificate_requests").select("id, student_id, certificate_type, purpose, status, obligations_snapshot, requested_by, reviewed_by, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
    admin.from("issued_certificates").select("id, request_id, student_id, certificate_type, serial_no, issued_on, pdf_status, pdf_error, pdf_attempts, revoked_at, revoke_reason, replaces_certificate_id, snapshot_json").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
    admin.from("students").select("id, full_name, admission_no, status").eq("school_id", guard.schoolId).order("full_name").limit(100),
  ]);

  const stuMap = new Map((stuR.data ?? []).map((s: { id: string; full_name: string; admission_no: string }) => [s.id, s]));
  const enrichedReqs = (reqR.data ?? []).map((r: { student_id: string }) => ({
    ...r,
    student_name: stuMap.get(r.student_id)?.full_name || "Student",
    admission_no: stuMap.get(r.student_id)?.admission_no || "",
  }));
  interface IssuedCertRow {
    id: string;
    request_id: string;
    student_id: string;
    certificate_type: string;
    serial_no: string;
    issued_on: string;
    pdf_status: string;
    pdf_error: string | null;
    pdf_attempts: number;
    revoked_at: string | null;
    revoke_reason: string | null;
    replaces_certificate_id: string | null;
    snapshot_json?: { studentName?: string; admissionNo?: string } | null;
  }
  const enrichedIssued = ((issuedR.data ?? []) as IssuedCertRow[]).map((c) => ({
    id: c.id,
    request_id: c.request_id,
    student_id: c.student_id,
    student_name: c.snapshot_json?.studentName || stuMap.get(c.student_id)?.full_name || "Student",
    admission_no: c.snapshot_json?.admissionNo || stuMap.get(c.student_id)?.admission_no || "",
    certificate_type: c.certificate_type,
    serial_no: c.serial_no,
    issued_on: c.issued_on,
    pdf_status: c.pdf_status,
    pdf_error: c.pdf_error,
    pdf_attempts: c.pdf_attempts,
    revoked_at: c.revoked_at,
    revoke_reason: c.revoke_reason,
    replaces_certificate_id: c.replaces_certificate_id,
  }));

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      departmentEnabled: enabled,
      templates: tplR.data ?? [],
      requests: enrichedReqs,
      issued: enrichedIssued,
      students: stuR.data ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

/**
 * R5 / D19:
 * - Zero client self-approval bypass (`allowSelfDemo` permanently removed!).
 * - Real pure-JS A4 PDF w/ opaque QR stored strictly in private `certificates` bucket.
 * - Resumable retry (`retry_pdf`), revoke w/ reason, and linked `reissue` replacement!
 */
export async function POST(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["certificates.draft", "certificates.approve", "certificates.revoke"], {
    featureFlagKey: "certificates_enabled",
  });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action || "");
  const origin = process.env.NEXT_PUBLIC_APP_ORIGIN || request.nextUrl.origin;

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
    return privateJson({ success: true, requestId: guard.requestId, request: data, obligations }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "approve_and_issue") {
    if (!guard.hasPerm("certificates.approve")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Certificate approval permission (MFA) required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const reqId = String(body?.requestId || "");
    const { data: reqRow } = await admin.from("certificate_requests").select("*").eq("id", reqId).eq("school_id", guard.schoolId).maybeSingle();
    if (!reqRow) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Certificate request not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    // R5: STRICT independent reviewer enforcement — NO demo exception permitted!
    if (reqRow.requested_by === guard.profileId) {
      return privateJson(errorEnvelope({ code: "SELF_APPROVAL_PROHIBITED", message: "A different reviewer must approve and issue this certificate.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }

    const { data: stu } = await admin.from("students").select("full_name, admission_no").eq("id", reqRow.student_id).maybeSingle();
    const rawCode = generateOpaqueVerificationCode();
    const codeHash = await sha256HexServer(rawCode);
    const prefixMap: Record<string, string> = { bonafide: "SKP-BF", character: "SKP-CH", transfer: "SKP-TC", participation: "SKP-PT", study: "SKP-ST" };
    const issuedOn = new Date().toISOString().slice(0, 10);
    const { data: rpcRes, error: rpcErr } = await admin.rpc("p7_issue_certificate_atomic", {
      p_school_id: guard.schoolId,
      p_request_id: reqRow.id,
      p_prefix: prefixMap[reqRow.certificate_type] || "SKP-CT",
      p_verification_code_hash: codeHash,
      p_issued_on: issuedOn,
      p_snapshot: { studentName: stu?.full_name || "Student", admissionNo: stu?.admission_no || "", type: reqRow.certificate_type, purpose: reqRow.purpose },
      p_actor_id: guard.profileId,
      p_replaces_id: body?.replacesCertificateId ? String(body.replacesCertificateId) : null,
    });
    if (rpcErr || !rpcRes?.ok) {
      return privateJson(errorEnvelope({ code: rpcRes?.code || "ISSUE_FAILED", message: "Could not issue certificate.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    }

    let pdfStatus = "ready";
    let pdfError: string | null = null;
    if (!rpcRes.idempotent) {
      const verifyUrl = `${origin}/verify-certificate?code=${encodeURIComponent(rawCode)}`;
      const pdfRes = await renderAndStoreCertificatePdf({
        admin,
        schoolId: guard.schoolId,
        certificateId: String(rpcRes.certificate_id),
        serialNo: String(rpcRes.serial_no),
        certificateType: reqRow.certificate_type,
        issuedOn,
        studentName: stu?.full_name || "Student",
        admissionNo: stu?.admission_no || "",
        purpose: reqRow.purpose,
        verifyUrl,
        originUrl: request.url,
        attempts: 0,
      });
      pdfStatus = pdfRes.ok ? "ready" : "failed";
      pdfError = pdfRes.error;
    }

    await writeAuditEvent(admin, {
      schoolId: guard.schoolId,
      actorProfileId: guard.profileId,
      action: "certificate.issued",
      entityType: "issued_certificate",
      entityId: String(rpcRes.certificate_id),
      details: { serialNo: rpcRes.serial_no, idempotent: Boolean(rpcRes.idempotent), pdfStatus },
    });

    return privateJson(
      {
        success: true,
        requestId: guard.requestId,
        certificate: { ...rpcRes, pdf_status: pdfStatus, pdf_error: pdfError },
        verificationCodeOnce: rpcRes.idempotent ? null : rawCode,
      },
      rpcRes.idempotent ? 200 : 201,
      guard.requestId,
      guard.routeCtx
    );
  }

  if (action === "retry_pdf") {
    if (!guard.hasPerm("certificates.approve") && !guard.hasPerm("certificates.revoke")) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Permission required to rebuild certificate PDF.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const certId = String(body?.certificateId || "");
    const rawCode = String(body?.verificationCode || "").trim();
    if (!/^[a-f0-9]{48}$/i.test(rawCode)) {
      return privateJson(errorEnvelope({ code: "CODE_REQUIRED", message: "Provide the original verification code to rebuild the QR without changing the serial or rotating validity.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    }
    const { data: cert } = await admin.from("issued_certificates").select("*").eq("id", certId).eq("school_id", guard.schoolId).maybeSingle();
    if (!cert) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Certificate not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    // P8-00.2: Never let concurrent or accidental retries overwrite an already-ready immutable PDF.
    if (cert.pdf_status === "ready" && cert.pdf_object_key) {
      return privateJson(errorEnvelope({ code: "PDF_ALREADY_READY", message: "This certificate PDF is already prepared and locked. Use Reissue to create a replacement.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    }
    const checkHash = await sha256HexServer(rawCode.toLowerCase());
    if (checkHash !== cert.verification_code_hash) {
      return privateJson(errorEnvelope({ code: "CODE_MISMATCH", message: "Provided code does not match this certificate record.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    }
    const snap = (cert.snapshot_json || {}) as { studentName?: string; admissionNo?: string; purpose?: string };
    const pdfRes = await renderAndStoreCertificatePdf({
      admin,
      schoolId: guard.schoolId,
      certificateId: cert.id,
      serialNo: cert.serial_no,
      certificateType: cert.certificate_type,
      issuedOn: cert.issued_on,
      studentName: snap.studentName || "Student",
      admissionNo: snap.admissionNo || "",
      purpose: snap.purpose || "Official verification",
      verifyUrl: `${origin}/verify-certificate?code=${encodeURIComponent(rawCode.toLowerCase())}`,
      originUrl: request.url,
      revokedAt: cert.revoked_at,
      revokeReason: cert.revoke_reason,
      attempts: Number(cert.pdf_attempts || 0),
    });
    return privateJson({ success: pdfRes.ok, requestId: guard.requestId, pdf_status: pdfRes.ok ? "ready" : "failed", pdf_error: pdfRes.error }, pdfRes.ok ? 200 : 500, guard.requestId, guard.routeCtx);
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

  if (action === "reissue") {
    if (!guard.hasPerm("certificates.approve") || !guard.hasPerm("certificates.revoke")) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Approve and revoke permissions (MFA) required to reissue.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const oldCertId = String(body?.certificateId || "");
    const reason = String(body?.reason || "Replacement requested").trim();
    const { data: oldCert } = await admin.from("issued_certificates").select("*").eq("id", oldCertId).eq("school_id", guard.schoolId).maybeSingle();
    if (!oldCert) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Original certificate not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);

    if (!oldCert.revoked_at) {
      await admin.from("issued_certificates").update({ revoked_at: new Date().toISOString(), revoked_by: guard.profileId, revoke_reason: `Superseded by reissue: ${reason.slice(0, 200)}` }).eq("id", oldCert.id);
    }
    const snap = (oldCert.snapshot_json || {}) as { studentName?: string; admissionNo?: string; purpose?: string };
    const { data: newReq, error: reqErr } = await admin
      .from("certificate_requests")
      .insert({
        school_id: guard.schoolId,
        student_id: oldCert.student_id,
        certificate_type: oldCert.certificate_type,
        purpose: String(body?.purpose || snap.purpose || "Replacement certificate").slice(0, 200),
        status: "approved",
        requested_by: oldCert.issued_by,
        reviewed_by: guard.profileId,
      })
      .select("*").single();
    if (reqErr || !newReq) {
      const m = mapOpsError(reqErr);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }

    const rawCode = generateOpaqueVerificationCode();
    const codeHash = await sha256HexServer(rawCode);
    const prefixMap: Record<string, string> = { bonafide: "SKP-BF", character: "SKP-CH", transfer: "SKP-TC", participation: "SKP-PT", study: "SKP-ST" };
    const issuedOn = new Date().toISOString().slice(0, 10);
    const { data: rpcRes, error: rpcErr } = await admin.rpc("p7_issue_certificate_atomic", {
      p_school_id: guard.schoolId,
      p_request_id: newReq.id,
      p_prefix: prefixMap[oldCert.certificate_type] || "SKP-CT",
      p_verification_code_hash: codeHash,
      p_issued_on: issuedOn,
      p_snapshot: { studentName: snap.studentName || "Student", admissionNo: snap.admissionNo || "", type: oldCert.certificate_type, purpose: newReq.purpose },
      p_actor_id: guard.profileId,
      p_replaces_id: oldCert.id,
    });
    if (rpcErr || !rpcRes?.ok) {
      return privateJson(errorEnvelope({ code: rpcRes?.code || "REISSUE_FAILED", message: "Could not reissue certificate.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    }
    const pdfRes = await renderAndStoreCertificatePdf({
      admin,
      schoolId: guard.schoolId,
      certificateId: String(rpcRes.certificate_id),
      serialNo: String(rpcRes.serial_no),
      certificateType: oldCert.certificate_type,
      issuedOn,
      studentName: snap.studentName || "Student",
      admissionNo: snap.admissionNo || "",
      purpose: newReq.purpose,
      verifyUrl: `${origin}/verify-certificate?code=${encodeURIComponent(rawCode)}`,
      originUrl: request.url,
      attempts: 0,
    });
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "certificate.reissued", entityType: "issued_certificate", entityId: String(rpcRes.certificate_id), details: { replaces: oldCert.id, serialNo: rpcRes.serial_no } });
    return privateJson({ success: true, requestId: guard.requestId, certificate: { ...rpcRes, pdf_status: pdfRes.ok ? "ready" : "failed" }, verificationCodeOnce: rawCode }, 201, guard.requestId, guard.routeCtx);
  }

  return privateJson(errorEnvelope({ code: "INVALID_ACTION", message: "Unsupported certificate action.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
}
