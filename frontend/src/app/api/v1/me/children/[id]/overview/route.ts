import { NextRequest } from "next/server";
import contracts from "../../../../../../../../../packages/contracts/src/index.js";
import academicsDomain from "../../../../../../../../../packages/domain/src/academics.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFamilyApi, resolveScopedStudent } from "@/server/academics/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { computeAttendanceMetrics } = academicsDomain;

/**
 * Guardian-scoped child overview (`GET /api/v1/me/children/[id]/overview`).
 * Enforces `guardian_student_links` revocation, expiry, and per-scope (`academic` vs `finance`) masking!
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const ctx = await requireFamilyApi(request);
  if (!ctx.ok) return ctx.response;

  const academicAccess = resolveScopedStudent(ctx, id, "academic");
  const financeAccess = resolveScopedStudent(ctx, id, "finance");
  if (!academicAccess && !financeAccess) {
    return privateJson(
      errorEnvelope({ code: "FORBIDDEN", message: "You do not have active access to this child.", requestId: ctx.requestId }),
      403,
      ctx.requestId,
      ctx.routeCtx
    );
  }

  const scoped = (academicAccess || financeAccess)!;
  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: ctx.requestId }), 503, ctx.requestId, ctx.routeCtx);

  const { data: enrol } = await admin
    .from("enrolments")
    .select("id, section_id, roll_no, classes(name), sections(name)")
    .eq("school_id", scoped.schoolId)
    .eq("student_id", scoped.studentId)
    .eq("status", "active")
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();

  let attendance = null;
  let reports: unknown[] = [];
  let upcomingAssignments: unknown[] = [];
  let classNotices: unknown[] = [];
  let pendingFeePaise: number | null = null;
  let hasFinanceScope = Boolean(financeAccess);

  if (academicAccess && enrol) {
    const [attR, polR, repR, asgR, notR] = await Promise.all([
      admin.from("attendance_entries").select("status, attendance_sessions!inner(state)").eq("school_id", scoped.schoolId).eq("enrolment_id", enrol.id).in("attendance_sessions.state", ["finalised", "corrected"]),
      admin.from("academic_policies").select("rules").eq("school_id", scoped.schoolId).eq("kind", "attendance").eq("status", "approved").order("effective_from", { ascending: false }).limit(1).maybeSingle(),
      admin.from("report_snapshots").select("id, examination_id, revision, state, is_current, snapshot, released_at").eq("school_id", scoped.schoolId).eq("enrolment_id", enrol.id).in("state", ["released", "superseded"]).order("released_at", { ascending: false }).limit(10),
      admin.from("assignments").select("id, title, due_at, state, subjects(name)").eq("school_id", scoped.schoolId).eq("section_id", enrol.section_id).eq("state", "published").order("due_at", { ascending: true }).limit(10),
      admin.from("class_notices").select("id, title, body, published_at").eq("school_id", scoped.schoolId).eq("section_id", enrol.section_id).order("published_at", { ascending: false }).limit(10),
    ]);
    attendance = computeAttendanceMetrics(
      (attR.data ?? []).map((r: { status: "present" | "absent" | "late" | "leave" }) => ({ status: r.status })),
      polR.data?.rules ?? { lateCountsAsPresent: true, excludeApprovedLeave: true }
    );
    reports = repR.data ?? [];
    upcomingAssignments = asgR.data ?? [];
    classNotices = notR.data ?? [];
  }

  if (hasFinanceScope) {
    const { data: debtor } = await admin.from("debtor_accounts").select("id").eq("school_id", scoped.schoolId).eq("student_id", scoped.studentId).maybeSingle();
    if (debtor?.id) {
      const { data: invs } = await admin.from("invoices").select("total_paise, concession_paise, state").eq("school_id", scoped.schoolId).eq("debtor_id", debtor.id).in("state", ["open", "partial"]);
      pendingFeePaise = (invs ?? []).reduce((acc: number, i: { total_paise: number; concession_paise: number }) => acc + Math.max(0, Number(i.total_paise) - Number(i.concession_paise)), 0);
    } else {
      pendingFeePaise = 0;
    }
  }

  return privateJson(
    {
      success: true,
      requestId: ctx.requestId,
      student: {
        studentId: scoped.studentId,
        fullName: scoped.fullName,
        admissionNo: scoped.admissionNo,
        relationship: scoped.relationship,
        scopes: scoped.scopes,
        className: (enrol?.classes as { name?: string } | null)?.name ?? null,
        sectionName: (enrol?.sections as { name?: string } | null)?.name ?? null,
        rollNo: enrol?.roll_no ?? null,
      },
      hasAcademicScope: Boolean(academicAccess),
      hasFinanceScope,
      attendance,
      reports,
      upcomingAssignments,
      classNotices,
      pendingFeePaise,
    },
    200,
    ctx.requestId,
    ctx.routeCtx
  );
}
