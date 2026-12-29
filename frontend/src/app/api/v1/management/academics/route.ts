import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import academicsDomain from "../../../../../../../packages/domain/src/academics.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireAcademicsStaffApi } from "@/server/academics/db";
import { getSchoolTodayIso } from "@/lib/school";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { computeAttendanceMetrics, computeRegisterCoverage } = academicsDomain;

/**
 * Principal / Director / Academic Coordinator Management Academic Overview.
 * Every percentage carries explicit numerator & denominator — missing registers
 * NEVER silently render as 0%!
 */
export async function GET(request: NextRequest) {
  const guard = await requireAcademicsStaffApi(request, ["reports.management", "results.review", "results.publish"], {
    requireAal2: true,
  });
  if (!guard.ok) return guard.response;

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const onDate = request.nextUrl.searchParams.get("date") || getSchoolTodayIso();

  const [sectionsR, sessionsR, entriesR, examsR, reevalR, stuLeaveR, teacherLeaveR, casesR, pubTimetableR] =
    await Promise.all([
      admin.from("sections").select("id, name, classes(name)").eq("school_id", guard.schoolId),
      admin.from("attendance_sessions").select("id, section_id, session_date, state, is_cancelled").eq("school_id", guard.schoolId).eq("session_date", onDate).eq("is_cancelled", false),
      admin.from("attendance_entries").select("status, attendance_sessions!inner(session_date, state)").eq("school_id", guard.schoolId).eq("attendance_sessions.session_date", onDate).in("attendance_sessions.state", ["finalised", "corrected"]),
      admin.from("examinations").select("id, name, state, published_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(20),
      admin.from("re_evaluation_requests").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).in("status", ["requested", "under_review"]),
      admin.from("student_leave_requests").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("status", "pending"),
      admin.from("teacher_leave_requests").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("status", "pending"),
      guard.identity.memberships.some((m) => m.schoolId === guard.schoolId && m.roleCode === "principal")
        ? admin.from("family_cases").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).in("status", ["open", "in_progress", "escalated"])
        : Promise.resolve({ count: null }),
      admin.from("timetable_versions").select("id, label, effective_from").eq("school_id", guard.schoolId).eq("status", "published").order("effective_from", { ascending: false }).limit(1).maybeSingle(),
    ]);

  const totalSections = (sectionsR.data ?? []).length;
  const finalisedSessions = (sessionsR.data ?? []).filter((s: { state: string }) => s.state === "finalised" || s.state === "corrected");
  const finalisedSectionIds = new Set(finalisedSessions.map((s: { section_id: string }) => s.section_id));
  const missingSections = ((sectionsR.data ?? []) as Array<{ id: string; name: string; classes?: { name?: string } | Array<{ name?: string }> }>)
    .filter((s) => !finalisedSectionIds.has(s.id))
    .map((s) => {
      const cls = Array.isArray(s.classes) ? s.classes[0] : s.classes;
      return {
        sectionId: s.id,
        label: `${cls?.name || "Class"} - ${s.name}`,
      };
    });

  const coverage = computeRegisterCoverage(finalisedSectionIds.size, totalSections);
  const attendanceToday = computeAttendanceMetrics((entriesR.data ?? []).map((e: { status: "present" | "absent" | "late" | "leave" }) => ({ status: e.status })));

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      asOfDate: onDate,
      registerCoverage: coverage,
      attendanceToday,
      missingRegisters: missingSections,
      publishedTimetable: pubTimetableR.data ?? null,
      examinations: examsR.data ?? [],
      pendingQueues: {
        reEvaluations: reevalR.count ?? 0,
        studentLeaves: stuLeaveR.count ?? 0,
        teacherLeaves: teacherLeaveR.count ?? 0,
        familyCases: casesR.count,
      },
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
