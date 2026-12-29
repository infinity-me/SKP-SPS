import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFamilyApi, resolveScopedStudent } from "@/server/academics/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

/**
 * Single released/superseded report card snapshot + revision chain.
 * Strictly gated to own-student, academic-scoped guardian, or academic staff.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const ctx = await requireFamilyApi(request);
  if (!ctx.ok) return ctx.response;

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: ctx.requestId }), 503, ctx.requestId, ctx.routeCtx);

  const { data: rep } = await admin
    .from("report_snapshots")
    .select("id, school_id, examination_id, enrolment_id, revision, state, is_current, snapshot, school_snapshot, policy_snapshot, revision_reason, released_at, superseded_by_id, enrolments!inner(student_id)")
    .eq("id", id)
    .in("state", ["released", "superseded"])
    .maybeSingle();

  if (!rep) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Report card not found.", requestId: ctx.requestId }), 404, ctx.requestId, ctx.routeCtx);
  }

  const enrol = Array.isArray(rep.enrolments) ? rep.enrolments[0] : rep.enrolments;
  const studentId = enrol?.student_id as string | undefined;
  const isStaff = ctx.identity.memberships.some((m) =>
    m.schoolId === rep.school_id &&
    ["principal", "academic_coordinator", "director", "admin", "teacher"].includes(m.roleCode)
  );
  const scoped = studentId ? resolveScopedStudent(ctx, studentId, "academic") : null;
  if (!isStaff && !scoped) {
    return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Not authorised to view this report.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
  }

  const { data: revisions } = await admin
    .from("report_snapshots")
    .select("id, revision, state, is_current, revision_reason, released_at")
    .eq("school_id", rep.school_id)
    .eq("examination_id", rep.examination_id)
    .eq("enrolment_id", rep.enrolment_id)
    .in("state", ["released", "superseded"])
    .order("revision", { ascending: false });

  return privateJson(
    {
      success: true,
      requestId: ctx.requestId,
      report: rep,
      revisions: revisions ?? [],
      pdfUrl: `/api/v1/reports/${rep.id}/pdf`,
    },
    200,
    ctx.requestId,
    ctx.routeCtx
  );
}
