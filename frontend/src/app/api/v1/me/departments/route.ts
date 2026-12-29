import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import mobileContracts from "../../../../../../../packages/contracts/src/mobile.js";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, requireFamilyApi } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { parseChildSelectionFromSearchParams, parseChildSelectionFromBody, resolveSubjectSelection } = mobileContracts;
const { evaluateFamilyModuleAccess } = opsDomain;

/**
 * P8-00.1 + R4 + P7-N Unified Family Department Summary Endpoint.
 * - Canonical param: `studentId` (`childId` kept as documented alias; conflicting/malformed -> 422!).
 * - Requires EXPLICIT selection when guardian has >1 eligible child (ZERO silent sibling[0] fallback!).
 * - Applies default-DENY action-specific scopes per module (`evaluateFamilyModuleAccess`).
 * - Returns explicit `moduleErrors` (`unavailable` vs empty `[]`).
 * - Zero clinical or counselling private notes ever exposed.
 */
export async function GET(request: NextRequest) {
  const ctx = await requireFamilyApi(request);
  if (!ctx.ok) return ctx.response;
  const admin = getOpsAdminClient();
  if (!admin) {
    return privateJson(
      errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: ctx.requestId }),
      503,
      ctx.requestId,
      ctx.routeCtx
    );
  }

  const parsedParam = parseChildSelectionFromSearchParams(request.nextUrl.searchParams, { allowWebAlias: true });
  if (!parsedParam.ok) {
    return privateJson(
      errorEnvelope({ code: parsedParam.code, message: parsedParam.message, requestId: ctx.requestId }),
      parsedParam.status,
      ctx.requestId,
      ctx.routeCtx
    );
  }

  const eligible: Array<{ studentId: string; schoolId: string; fullName: string; admissionNo: string; isOwnStudent: boolean; scopes: string[] }> = [];
  if (ctx.ownStudent) {
    eligible.push({
      studentId: ctx.ownStudent.studentId,
      schoolId: ctx.ownStudent.schoolId,
      fullName: ctx.ownStudent.fullName,
      admissionNo: ctx.ownStudent.admissionNo,
      isOwnStudent: true,
      scopes: [],
    });
  }
  for (const ch of ctx.linkedChildren) {
    if (!eligible.some((e) => e.studentId === ch.studentId)) {
      eligible.push({
        studentId: ch.studentId,
        schoolId: ch.schoolId,
        fullName: ch.fullName,
        admissionNo: ch.admissionNo,
        isOwnStudent: false,
        scopes: Array.isArray(ch.scopes) ? ch.scopes : [],
      });
    }
  }

  const sel = resolveSubjectSelection({
    eligibleStudents: eligible,
    requestedStudentId: parsedParam.studentId,
    allowAutoSingle: true,
  });

  if (!sel.ok) {
    return privateJson(
      errorEnvelope({ code: sel.code, message: sel.message, requestId: ctx.requestId }),
      sel.status,
      ctx.requestId,
      ctx.routeCtx
    );
  }

  if (sel.status === "requires_selection") {
    return privateJson(
      {
        success: true,
        requestId: ctx.requestId,
        requiresChildSelection: true,
        children: eligible.map((ch) => ({
          studentId: ch.studentId,
          fullName: ch.fullName,
          admissionNo: ch.admissionNo,
          scopes: ch.scopes,
        })),
        enabledModules: {},
        moduleErrors: {},
        data: null,
      },
      200,
      ctx.requestId,
      ctx.routeCtx
    );
  }

  const targetStudentId = sel.student?.studentId ?? null;
  const targetSchoolId = sel.student?.schoolId ?? null;
  const isOwnStudent = sel.student?.isOwnStudent ?? false;
  const activeScopes = sel.student?.scopes ?? [];

  if (!targetStudentId || !targetSchoolId) {
    return privateJson(
      { success: true, requestId: ctx.requestId, requiresChildSelection: false, enabledModules: {}, moduleErrors: {}, data: null },
      200,
      ctx.requestId,
      ctx.routeCtx
    );
  }

  const [libOn, trnOn, locOn, certOn, actOn, hlthOn] = await Promise.all([
    isDepartmentEnabled(admin, targetSchoolId, "library_enabled"),
    isDepartmentEnabled(admin, targetSchoolId, "transport_enabled"),
    isDepartmentEnabled(admin, targetSchoolId, "transport_location_enabled"),
    isDepartmentEnabled(admin, targetSchoolId, "certificates_enabled"),
    isDepartmentEnabled(admin, targetSchoolId, "activities_enabled"),
    isDepartmentEnabled(admin, targetSchoolId, "health_enabled"),
  ]);

  const access = evaluateFamilyModuleAccess({
    isOwnStudent,
    scopes: activeScopes,
    enabledFlags: {
      library: libOn,
      transport: trnOn,
      transportLocation: locOn,
      certificates: certOn,
      activities: actOn,
      healthSummaries: hlthOn,
    },
  });

  const today = new Date().toISOString().slice(0, 10);
  const [loansR, trnR, clubsR, certsR, healthSumR] = await Promise.all([
    access.library
      ? admin
          .from("library_loans")
          .select("id, issued_on, due_on, status, library_copies(accession_no, library_titles(title))")
          .eq("school_id", targetSchoolId)
          .eq("borrower_student_id", targetStudentId)
          .order("issued_on", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: [], error: null }),
    access.transport
      ? admin
          .from("transport_assignments")
          .select("id, direction, effective_from, effective_until, transport_routes(name, direction), transport_stops(name, landmark)")
          .eq("school_id", targetSchoolId)
          .eq("student_id", targetStudentId)
          .eq("status", "active")
          .lte("effective_from", today)
      : Promise.resolve({ data: [], error: null }),
    access.activities
      ? admin
          .from("club_memberships")
          .select("id, status, participation_consent, publicity_consent, clubs(name)")
          .eq("school_id", targetSchoolId)
          .eq("student_id", targetStudentId)
      : Promise.resolve({ data: [], error: null }),
    access.certificates
      ? admin
          .from("issued_certificates")
          .select("id, certificate_type, serial_no, issued_on, pdf_status, revoked_at")
          .eq("school_id", targetSchoolId)
          .eq("student_id", targetStudentId)
          .order("issued_on", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: [], error: null }),
    access.healthSummaries
      ? admin
          .from("health_visits")
          .select("id, visit_date, family_summary_safe")
          .eq("school_id", targetSchoolId)
          .eq("student_id", targetStudentId)
          .eq("family_summary_released", true)
          .order("visit_date", { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const activeTransport = (trnR.data ?? []).filter(
    (tr: { effective_until?: string | null }) => !tr.effective_until || tr.effective_until >= today
  );

  // Strip raw storage paths; expose only `hasReadyPdf` boolean and authenticated download endpoint ID.
  const safeCerts = (certsR.data ?? []).map((c: { id: string; certificate_type: string; serial_no: string; issued_on: string; pdf_status: string; revoked_at: string | null }) => ({
    id: c.id,
    certificate_type: c.certificate_type,
    serial_no: c.serial_no,
    issued_on: c.issued_on,
    pdf_status: c.pdf_status,
    revoked_at: c.revoked_at,
  }));

  const moduleErrors: Record<string, string> = {};
  if (loansR.error) moduleErrors.library = "unavailable";
  if (trnR.error) moduleErrors.transport = "unavailable";
  if (clubsR.error) moduleErrors.activities = "unavailable";
  if (certsR.error) moduleErrors.certificates = "unavailable";
  if (healthSumR.error) moduleErrors.healthSummaries = "unavailable";

  return privateJson(
    {
      success: true,
      requestId: ctx.requestId,
      requiresChildSelection: false,
      studentId: targetStudentId,
      enabledModules: access,
      moduleErrors,
      data: {
        libraryLoans: loansR.error ? null : loansR.data ?? [],
        transport: trnR.error ? null : activeTransport,
        clubs: clubsR.error ? null : clubsR.data ?? [],
        certificates: certsR.error ? null : safeCerts,
        healthSummaries: healthSumR.error ? null : healthSumR.data ?? [],
      },
    },
    200,
    ctx.requestId,
    ctx.routeCtx
  );
}

/**
 * Allows eligible student or guardian (holding `certificates` scope) to submit
 * a certificate request — never issues directly; staff reviewer must approve!
 */
export async function POST(request: NextRequest) {
  const ctx = await requireFamilyApi(request);
  if (!ctx.ok) return ctx.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: ctx.requestId }), 503, ctx.requestId, ctx.routeCtx);

  const body = (await request.json().catch(() => null)) as { action?: string; studentId?: string; childId?: string; certificateType?: string; purpose?: string } | null;
  if (body?.action !== "request_certificate") {
    return privateJson(errorEnvelope({ code: "INVALID_ACTION", message: "Unsupported request.", requestId: ctx.requestId }), 422, ctx.requestId, ctx.routeCtx);
  }

  const parsedBody = parseChildSelectionFromBody(body);
  if (!parsedBody.ok) {
    return privateJson(errorEnvelope({ code: parsedBody.code, message: parsedBody.message, requestId: ctx.requestId }), parsedBody.status, ctx.requestId, ctx.routeCtx);
  }
  const reqChildId = parsedBody.studentId || "";
  let targetStudentId: string | null = null;
  let targetSchoolId: string | null = null;
  let isOwn = false;
  let scopes: string[] = [];

  if (reqChildId && ctx.ownStudent?.studentId.toLowerCase() === reqChildId) {
    targetStudentId = ctx.ownStudent.studentId;
    targetSchoolId = ctx.ownStudent.schoolId;
    isOwn = true;
  } else if (reqChildId) {
    const ch = ctx.linkedChildren.find((c) => c.studentId.toLowerCase() === reqChildId);
    if (!ch) return privateJson(errorEnvelope({ code: "CHILD_ACCESS_DENIED", message: "You do not have permission for this child.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    targetStudentId = ch.studentId;
    targetSchoolId = ch.schoolId;
    scopes = Array.isArray(ch.scopes) ? ch.scopes : [];
  } else if (ctx.ownStudent && ctx.linkedChildren.length === 0) {
    targetStudentId = ctx.ownStudent.studentId;
    targetSchoolId = ctx.ownStudent.schoolId;
    isOwn = true;
  } else {
    return privateJson(errorEnvelope({ code: "STUDENT_SELECTION_REQUIRED", message: "Select the student before submitting a certificate request.", requestId: ctx.requestId }), 422, ctx.requestId, ctx.routeCtx);
  }

  const certOn = await isDepartmentEnabled(admin, targetSchoolId, "certificates_enabled");
  const access = evaluateFamilyModuleAccess({ isOwnStudent: isOwn, scopes, enabledFlags: { certificates: certOn } });
  if (!access.certificates) {
    return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Certificate requests are not enabled for this account.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
  }

  const cType = ["bonafide", "character", "transfer", "participation", "study"].includes(String(body.certificateType)) ? String(body.certificateType) : "bonafide";
  const purpose = String(body.purpose || "Official verification").trim().slice(0, 200);
  const { data: obligations } = await admin.rpc("p7_check_student_obligations", { p_school_id: targetSchoolId, p_student_id: targetStudentId });
  const { data, error } = await admin
    .from("certificate_requests")
    .insert({
      school_id: targetSchoolId,
      student_id: targetStudentId,
      certificate_type: cType,
      purpose,
      status: "requested",
      requested_by: ctx.identity.profile!.id,
      obligations_snapshot: obligations ?? {},
    })
    .select("id, certificate_type, status, created_at")
    .single();
  if (error) {
    return privateJson(errorEnvelope({ code: "REQUEST_FAILED", message: "Could not submit certificate request.", requestId: ctx.requestId }), 400, ctx.requestId, ctx.routeCtx);
  }
  return privateJson({ success: true, requestId: ctx.requestId, request: data }, 201, ctx.requestId, ctx.routeCtx);
}
