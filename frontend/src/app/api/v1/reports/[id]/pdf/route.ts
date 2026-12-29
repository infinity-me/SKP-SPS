import { NextRequest } from "next/server";
import contracts from "../../../../../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFamilyApi, resolveScopedStudent } from "@/server/academics/db";
import { generateReportCardPdf, loadDevanagariFontBytes } from "@/server/academics/report-pdf";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

/**
 * Streams a real, selectable-text A4 PDF report card (`Cache-Control: private, no-store`).
 * Strictly verifies own-student, academic-scoped guardian, OR authorised academic staff!
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const ctx = await requireFamilyApi(request);
  if (!ctx.ok) return ctx.response;

  const admin = createPhase3AdminClient();
  if (!admin) {
    return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: ctx.requestId }), 503, ctx.requestId, ctx.routeCtx);
  }

  const { data: rep } = await admin
    .from("report_snapshots")
    .select("id, school_id, enrolment_id, revision, state, snapshot, school_snapshot, revision_reason, enrolments!inner(student_id)")
    .eq("id", id)
    .in("state", ["released", "superseded"])
    .maybeSingle();

  if (!rep) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Published report card not found.", requestId: ctx.requestId }), 404, ctx.requestId, ctx.routeCtx);
  }

  const enrol = Array.isArray(rep.enrolments) ? rep.enrolments[0] : rep.enrolments;
  const studentId = enrol?.student_id as string | undefined;

  const isStaff = ctx.identity.memberships.some((m) =>
    m.schoolId === rep.school_id &&
    ["principal", "academic_coordinator", "director", "admin", "teacher"].includes(m.roleCode)
  );
  const scoped = studentId ? resolveScopedStudent(ctx, studentId, "academic") : null;

  if (!isStaff && !scoped) {
    return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "You are not authorised to download this report card.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
  }

  const fontBytes = await loadDevanagariFontBytes(request.url);
  const pdfBytes = await generateReportCardPdf({
    reportId: rep.id,
    revision: rep.revision,
    state: rep.state,
    revisionReason: rep.revision_reason,
    school: rep.school_snapshot ?? {},
    snapshot: rep.snapshot ?? {},
    devanagariFontBytes: fontBytes,
  });

  const safeExam = String(rep.snapshot?.examinationName || "report").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 32);
  return new Response(new Uint8Array(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="SKP_${safeExam}_Rev${rep.revision}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Request-Id": ctx.requestId,
    },
  });
}
