import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, requireFamilyApi } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

/**
 * P7-N Unified Family Department Summary Endpoint.
 * - Strictly scoped to the authenticated student OR explicitly verified, active linked child!
 * - Hides disabled departments completely (hostel stays silent when OFF!).
 * - Zero clinical or counselling private notes ever exposed (released safe summaries only!).
 */
export async function GET(request: NextRequest) {
  const ctx = await requireFamilyApi(request);
  if (!ctx.ok) return ctx.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: ctx.requestId }), 503, ctx.requestId, ctx.routeCtx);

  const requestedChildId = request.nextUrl.searchParams.get("childId");
  let targetStudentId: string | null = ctx.ownStudent?.studentId ?? null;
  let targetSchoolId: string | null = ctx.ownStudent?.schoolId ?? null;

  if (requestedChildId) {
    const match = ctx.linkedChildren.find((ch) => ch.studentId === requestedChildId);
    if (!match) {
      return privateJson(
        errorEnvelope({ code: "CHILD_ACCESS_DENIED", message: "You do not have active permission to view this child's records.", requestId: ctx.requestId }),
        403,
        ctx.requestId,
        ctx.routeCtx
      );
    }
    targetStudentId = match.studentId;
    targetSchoolId = match.schoolId;
  } else if (!targetStudentId && ctx.linkedChildren.length > 0) {
    targetStudentId = ctx.linkedChildren[0].studentId;
    targetSchoolId = ctx.linkedChildren[0].schoolId;
  }

  if (!targetStudentId || !targetSchoolId) {
    return privateJson({ success: true, requestId: ctx.requestId, enabledModules: {}, data: null }, 200, ctx.requestId, ctx.routeCtx);
  }

  const [libOn, trnOn, locOn, certOn, actOn, hlthOn] = await Promise.all([
    isDepartmentEnabled(admin, targetSchoolId, "library_enabled"),
    isDepartmentEnabled(admin, targetSchoolId, "transport_enabled"),
    isDepartmentEnabled(admin, targetSchoolId, "transport_location_enabled"),
    isDepartmentEnabled(admin, targetSchoolId, "certificates_enabled"),
    isDepartmentEnabled(admin, targetSchoolId, "activities_enabled"),
    isDepartmentEnabled(admin, targetSchoolId, "health_enabled"),
  ]);

  const [loansR, trnR, clubsR, certsR, healthSumR] = await Promise.all([
    libOn
      ? admin.from("library_loans").select("id, issued_on, due_on, status, library_copies(accession_no, library_titles(title))").eq("school_id", targetSchoolId).eq("borrower_student_id", targetStudentId).order("issued_on", { ascending: false }).limit(20)
      : Promise.resolve({ data: [] }),
    trnOn
      ? admin.from("transport_assignments").select("id, direction, effective_from, transport_routes(name, direction), transport_stops(name, landmark)").eq("school_id", targetSchoolId).eq("student_id", targetStudentId).eq("status", "active")
      : Promise.resolve({ data: [] }),
    actOn
      ? admin.from("club_memberships").select("id, status, participation_consent, publicity_consent, clubs(name)").eq("school_id", targetSchoolId).eq("student_id", targetStudentId)
      : Promise.resolve({ data: [] }),
    certOn
      ? admin.from("issued_certificates").select("id, certificate_type, serial_no, issued_on, revoked_at").eq("school_id", targetSchoolId).eq("student_id", targetStudentId).order("issued_on", { ascending: false }).limit(20)
      : Promise.resolve({ data: [] }),
    hlthOn
      ? admin.from("health_visits").select("id, visit_date, family_summary_safe").eq("school_id", targetSchoolId).eq("student_id", targetStudentId).eq("family_summary_released", true).order("visit_date", { ascending: false }).limit(10)
      : Promise.resolve({ data: [] }),
  ]);

  return privateJson(
    {
      success: true,
      requestId: ctx.requestId,
      studentId: targetStudentId,
      enabledModules: { library: libOn, transport: trnOn, transportLocation: locOn, certificates: certOn, activities: actOn, healthSummaries: hlthOn },
      data: {
        libraryLoans: loansR.data ?? [],
        transport: trnR.data ?? [],
        clubs: clubsR.data ?? [],
        certificates: certsR.data ?? [],
        healthSummaries: healthSumR.data ?? [],
      },
    },
    200,
    ctx.requestId,
    ctx.routeCtx
  );
}
