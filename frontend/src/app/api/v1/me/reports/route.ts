import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFamilyApi, resolveScopedStudent } from "@/server/academics/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

/**
 * Lists released & superseded report card revisions strictly for the authenticated student
 * OR permitted academic-scoped linked child. Never exposes draft/unpublished reports.
 */
export async function GET(request: NextRequest) {
  const ctx = await requireFamilyApi(request);
  if (!ctx.ok) return ctx.response;

  const scoped = resolveScopedStudent(ctx, request.nextUrl.searchParams.get("studentId"), "academic");
  if (!scoped) {
    return privateJson(
      errorEnvelope({ code: "FORBIDDEN", message: "No active academic report access for this student.", requestId: ctx.requestId }),
      403,
      ctx.requestId,
      ctx.routeCtx
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: ctx.requestId }), 503, ctx.requestId, ctx.routeCtx);

  const { data: enrols } = await admin
    .from("enrolments")
    .select("id")
    .eq("school_id", scoped.schoolId)
    .eq("student_id", scoped.studentId);
  const enrolIds = (enrols ?? []).map((e: { id: string }) => e.id);
  if (enrolIds.length === 0) {
    return privateJson({ success: true, requestId: ctx.requestId, studentId: scoped.studentId, reports: [] }, 200, ctx.requestId, ctx.routeCtx);
  }

  const { data: reports } = await admin
    .from("report_snapshots")
    .select("id, examination_id, enrolment_id, revision, state, is_current, snapshot, school_snapshot, revision_reason, released_at, superseded_by_id")
    .eq("school_id", scoped.schoolId)
    .in("enrolment_id", enrolIds)
    .in("state", ["released", "superseded"])
    .order("released_at", { ascending: false })
    .order("revision", { ascending: false });

  return privateJson(
    {
      success: true,
      requestId: ctx.requestId,
      studentId: scoped.studentId,
      reports: reports ?? [],
    },
    200,
    ctx.requestId,
    ctx.routeCtx
  );
}
