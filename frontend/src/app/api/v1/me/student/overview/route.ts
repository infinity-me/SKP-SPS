import { NextRequest } from "next/server";
import contracts from "../../../../../../../../packages/contracts/src/index.js";
import academicsDomain from "../../../../../../../../packages/domain/src/academics.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFamilyApi } from "@/server/academics/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { computeAttendanceMetrics } = academicsDomain;

/**
 * Combined Student Overview (`GET /api/v1/me/student/overview`).
 * Returns strictly the authenticated student's own records — never leaks unreleased marks,
 * staff notes, or another student's data.
 */
export async function GET(request: NextRequest) {
  const ctx = await requireFamilyApi(request);
  if (!ctx.ok) return ctx.response;
  if (!ctx.ownStudent) {
    return privateJson(
      errorEnvelope({ code: "FORBIDDEN", message: "No active student record is linked to this login.", requestId: ctx.requestId }),
      403,
      ctx.requestId,
      ctx.routeCtx
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: ctx.requestId }), 503, ctx.requestId, ctx.routeCtx);

  const st = ctx.ownStudent;
  const { data: enrol } = await admin
    .from("enrolments")
    .select("id, section_id, roll_no, class_id, academic_year_id, classes(name), sections(name)")
    .eq("school_id", st.schoolId)
    .eq("student_id", st.studentId)
    .eq("status", "active")
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();

  const [attR, polR, reportsR, asgR, noticesR, inboxR, debtorR] = await Promise.all([
    enrol
      ? admin
          .from("attendance_entries")
          .select("status, attendance_sessions!inner(state)")
          .eq("school_id", st.schoolId)
          .eq("enrolment_id", enrol.id)
          .in("attendance_sessions.state", ["finalised", "corrected"])
      : Promise.resolve({ data: [] }),
    admin.from("academic_policies").select("rules").eq("school_id", st.schoolId).eq("kind", "attendance").eq("status", "approved").order("effective_from", { ascending: false }).limit(1).maybeSingle(),
    enrol
      ? admin
          .from("report_snapshots")
          .select("id, examination_id, revision, state, is_current, snapshot, released_at")
          .eq("school_id", st.schoolId)
          .eq("enrolment_id", enrol.id)
          .in("state", ["released", "superseded"])
          .order("released_at", { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] }),
    enrol
      ? admin
          .from("assignments")
          .select("id, title, due_at, state, subjects(name)")
          .eq("school_id", st.schoolId)
          .eq("section_id", enrol.section_id)
          .eq("state", "published")
          .order("due_at", { ascending: true })
          .limit(10)
      : Promise.resolve({ data: [] }),
    enrol
      ? admin.from("class_notices").select("id, title, body, published_at").eq("school_id", st.schoolId).eq("section_id", enrol.section_id).order("published_at", { ascending: false }).limit(10)
      : Promise.resolve({ data: [] }),
    admin.from("inbox_messages").select("id", { count: "exact", head: true }).eq("recipient_profile_id", ctx.profileId).is("read_at", null),
    admin.from("debtor_accounts").select("id").eq("school_id", st.schoolId).eq("student_id", st.studentId).maybeSingle(),
  ]);

  let pendingFeePaise: number | null = null;
  if (debtorR.data?.id) {
    const { data: invs } = await admin.from("invoices").select("total_paise, concession_paise, state").eq("school_id", st.schoolId).eq("debtor_id", debtorR.data.id).in("state", ["open", "partial"]);
    pendingFeePaise = (invs ?? []).reduce((acc: number, i: { total_paise: number; concession_paise: number }) => acc + Math.max(0, Number(i.total_paise) - Number(i.concession_paise)), 0);
  }

  const attendance = computeAttendanceMetrics(
    (attR.data ?? []).map((r: { status: "present" | "absent" | "late" | "leave" }) => ({ status: r.status })),
    polR.data?.rules ?? { lateCountsAsPresent: true, excludeApprovedLeave: true }
  );

  return privateJson(
    {
      success: true,
      requestId: ctx.requestId,
      student: {
        ...st,
        className: (enrol?.classes as { name?: string } | null)?.name ?? null,
        sectionName: (enrol?.sections as { name?: string } | null)?.name ?? null,
        rollNo: enrol?.roll_no ?? null,
      },
      attendance,
      reports: reportsR.data ?? [],
      upcomingAssignments: asgR.data ?? [],
      classNotices: noticesR.data ?? [],
      unreadInboxCount: inboxR.count ?? 0,
      pendingFeePaise,
    },
    200,
    ctx.requestId,
    ctx.routeCtx
  );
}
