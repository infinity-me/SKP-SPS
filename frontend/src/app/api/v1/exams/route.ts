import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../packages/contracts/src/index.js";
import academicsDomain from "../../../../../../packages/domain/src/academics.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import {
  asAcademicsClient,
  isTeacherAuthorizedForSectionDate,
  mapAcademicsError,
  requireAcademicsStaffApi,
} from "@/server/academics/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { parseMarksCsv } = academicsDomain;

const ExamActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_grading_version"),
    code: z.string().trim().min(2).max(40),
    description: z.string().trim().max(240).optional(),
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    rules: z.object({
      absentCountsAsZero: z.boolean().default(true),
      roundingDecimals: z.number().int().min(0).max(2).default(2),
      gradeBands: z.array(z.object({ grade: z.string().trim().min(1).max(8), minPercent: z.number().min(0).max(100) })).min(1),
    }),
  }),
  z.object({
    action: z.literal("create_exam"),
    academicYearId: z.string().uuid(),
    termId: z.string().uuid(),
    gradingVersionId: z.string().uuid(),
    name: z.string().trim().min(2).max(120),
  }),
  z.object({
    action: z.literal("add_paper"),
    examinationId: z.string().uuid(),
    sectionId: z.string().uuid(),
    subjectId: z.string().uuid(),
    componentCode: z.string().trim().min(1).max(24).default("MAIN"),
    componentType: z.enum(["theory", "practical", "internal", "overall"]).default("overall"),
    maxScore: z.number().positive().max(1000),
    weight: z.number().positive().max(1000),
    passScore: z.number().nonnegative().max(1000).nullable().optional(),
    examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    roomId: z.string().uuid().nullable().optional(),
  }),
  z.object({
    action: z.literal("assign_seat"),
    paperId: z.string().uuid(),
    enrolmentId: z.string().uuid(),
    seatLabel: z.string().trim().min(1).max(24),
  }),
  z.object({
    action: z.literal("enter_marks"),
    paperId: z.string().uuid(),
    entries: z.array(
      z.object({
        enrolmentId: z.string().uuid(),
        outcome: z.enum(["scored", "absent", "exempt", "missing"]),
        score: z.number().nonnegative().max(1000).nullable().optional(),
        reason: z.string().trim().max(240).optional(),
      })
    ).min(1),
  }),
  z.object({
    action: z.literal("preview_marks_csv"),
    paperId: z.string().uuid(),
    csvText: z.string().min(4).max(500_000),
  }),
  z.object({
    action: z.literal("set_exam_state"),
    examinationId: z.string().uuid(),
    state: z.enum(["scheduled", "marks_open", "review", "locked"]),
  }),
  z.object({
    action: z.literal("decide_reeval"),
    reevalId: z.string().uuid(),
    status: z.enum(["under_review", "rejected"]),
    decisionNote: z.string().trim().min(3).max(300),
  }),
  z.object({
    action: z.literal("publish_reports"),
    examinationId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("request_reeval"),
    examinationId: z.string().uuid(),
    enrolmentId: z.string().uuid(),
    paperId: z.string().uuid(),
    reason: z.string().trim().min(5).max(300),
  }),
  z.object({
    action: z.literal("reissue_report"),
    reevalId: z.string().uuid(),
    newOutcome: z.enum(["scored", "absent", "exempt"]),
    newScore: z.number().nonnegative().max(1000).nullable().optional(),
    reason: z.string().trim().min(5).max(300),
  }),
]);

export async function GET(request: NextRequest) {
  const guard = await requireAcademicsStaffApi(request, [
    "results.read",
    "results.enter",
    "results.review",
    "results.publish",
    "results.correct",
    "marks.publish",
  ]);
  if (!guard.ok) return guard.response;

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const examId = request.nextUrl.searchParams.get("examinationId");
  const paperIdParam = request.nextUrl.searchParams.get("paperId");
  const actor = guard.identity.profile!.id;
  const canReviewAll = guard.identity.memberships.some(
    (m) =>
      m.schoolId === guard.schoolId &&
      (["admin", "principal", "director", "academic_coordinator"].includes(m.roleCode) ||
        m.permissionCodes.some((p) => ["results.review", "results.publish", "marks.publish", "results.correct", "reports.reissue"].includes(p)))
  );

  let allowedPaperIds: Set<string> | null = null;
  if (!canReviewAll) {
    const todayIst = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const [taR, subR, allPapersR] = await Promise.all([
      admin.from("teaching_assignments").select("section_id, subject_id").eq("school_id", guard.schoolId).eq("profile_id", actor).eq("status", "active").lte("valid_from", todayIst).or(`valid_to.is.null,valid_to.gte.${todayIst}`),
      admin.from("substitutions").select("timetable_entries(section_id, subject_id)").eq("school_id", guard.schoolId).eq("substitute_profile_id", actor).eq("substitute_date", todayIst).eq("status", "published"),
      admin.from("papers").select("id, section_id, subject_id").eq("school_id", guard.schoolId),
    ]);
    const assignedPairs = new Set<string>();
    const assignedClassSecs = new Set<string>();
    for (const ta of taR.data ?? []) {
      if (ta.section_id) {
        if (ta.subject_id) assignedPairs.add(`${ta.section_id}:${ta.subject_id}`);
        else assignedClassSecs.add(String(ta.section_id));
      }
    }
    for (const s of (subR.data ?? []) as Array<{ timetable_entries?: { section_id?: string; subject_id?: string } }>) {
      const te = s.timetable_entries;
      if (te?.section_id && te?.subject_id) {
        assignedPairs.add(`${te.section_id}:${te.subject_id}`);
      }
    }
    allowedPaperIds = new Set<string>();
    for (const p of allPapersR.data ?? []) {
      if (assignedClassSecs.has(String(p.section_id)) || assignedPairs.has(`${p.section_id}:${p.subject_id}`)) {
        allowedPaperIds.add(String(p.id));
      }
    }
  }

  let paperRoster: Array<{ enrolmentId: string; studentId: string; admissionNo: string; fullName: string; rollNo: number | null; outcome: string; score: number | null; reason: string; revision: number }> = [];

  if (paperIdParam) {
    if (allowedPaperIds && !allowedPaperIds.has(paperIdParam)) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "You are not assigned to view this examination paper.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const { data: paper } = await admin.from("papers").select("id, section_id").eq("school_id", guard.schoolId).eq("id", paperIdParam).maybeSingle();
    if (paper) {
      const [enrolR, pmR] = await Promise.all([
        admin.from("enrolments").select("id, student_id, roll_no, students!inner(admission_no, full_name)").eq("school_id", guard.schoolId).eq("section_id", paper.section_id).in("status", ["active", "promoted", "retained"]).order("roll_no", { ascending: true }),
        admin.from("marks").select("enrolment_id, revision, outcome, score, reason").eq("school_id", guard.schoolId).eq("paper_id", paper.id).order("revision", { ascending: false }),
      ]);
      const latestByEnrol = new Map<string, { outcome: string; score: number | null; reason: string; revision: number }>();
      for (const m of pmR.data ?? []) {
        if (!latestByEnrol.has(m.enrolment_id)) {
          latestByEnrol.set(m.enrolment_id, { outcome: m.outcome, score: m.score, reason: m.reason || "", revision: m.revision });
        }
      }
      paperRoster = ((enrolR.data ?? []) as Array<{ id: string; student_id: string; roll_no: number | null; students?: { admission_no?: string; full_name?: string } | Array<{ admission_no?: string; full_name?: string }> }>).map((e) => {
        const s = Array.isArray(e.students) ? e.students[0] : e.students;
        const lm = latestByEnrol.get(e.id);
        return {
          enrolmentId: e.id,
          studentId: e.student_id,
          admissionNo: s?.admission_no ?? "",
          fullName: s?.full_name ?? "Student",
          rollNo: e.roll_no,
          outcome: lm?.outcome ?? "missing",
          score: lm?.score ?? null,
          reason: lm?.reason ?? "",
          revision: lm?.revision ?? 0,
        };
      });
    }
  }

  const [examsR, gvR, papersR, marksR, reportsR, reevalR, seatR] = await Promise.all([
    admin.from("examinations").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false }),
    admin.from("grading_versions").select("*").eq("school_id", guard.schoolId).order("effective_from", { ascending: false }),
    examId
      ? admin.from("papers").select("*, subjects(name, code), sections(name, classes(name))").eq("school_id", guard.schoolId).eq("examination_id", examId).order("id", { ascending: false })
      : allowedPaperIds && allowedPaperIds.size === 0
      ? Promise.resolve({ data: [], error: null })
      : allowedPaperIds
      ? admin.from("papers").select("*, subjects(name, code), sections(name, classes(name))").eq("school_id", guard.schoolId).in("id", Array.from(allowedPaperIds)).order("exam_date", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).limit(100)
      : admin.from("papers").select("*, subjects(name, code), sections(name, classes(name))").eq("school_id", guard.schoolId).order("exam_date", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).limit(100),
    examId
      ? admin.from("marks").select("id, paper_id, enrolment_id, revision, outcome, score, reason, created_at").eq("school_id", guard.schoolId).order("revision", { ascending: false }).limit(500)
      : Promise.resolve({ data: [] }),
    examId
      ? admin.from("report_snapshots").select("id, examination_id, enrolment_id, revision, state, is_current, snapshot, revision_reason, released_at").eq("school_id", guard.schoolId).eq("examination_id", examId).order("revision", { ascending: false })
      : admin.from("report_snapshots").select("id, examination_id, enrolment_id, revision, state, is_current, snapshot, revision_reason, released_at").eq("school_id", guard.schoolId).order("released_at", { ascending: false }).limit(50),
    admin.from("re_evaluation_requests").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(50),
    admin.from("exam_seating").select("*").eq("school_id", guard.schoolId).limit(200),
  ]);

  const scopedPapers = allowedPaperIds ? (papersR.data ?? []).filter((p: { id: string }) => allowedPaperIds!.has(String(p.id))) : (papersR.data ?? []);
  const scopedMarks = allowedPaperIds ? (marksR.data ?? []).filter((m: { paper_id: string }) => allowedPaperIds!.has(String(m.paper_id))) : (marksR.data ?? []);
  const scopedReevals = allowedPaperIds ? (reevalR.data ?? []).filter((rv: { paper_id: string }) => allowedPaperIds!.has(String(rv.paper_id))) : (reevalR.data ?? []);
  const scopedSeating = allowedPaperIds ? (seatR.data ?? []).filter((st: { paper_id: string }) => allowedPaperIds!.has(String(st.paper_id))) : (seatR.data ?? []);
  const scopedReports = canReviewAll ? (reportsR.data ?? []) : [];

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      canReviewAll,
      examinations: examsR.data ?? [],
      gradingVersions: gvR.data ?? [],
      papers: scopedPapers,
      paperRoster,
      marks: scopedMarks,
      reports: scopedReports,
      reEvaluations: scopedReevals,
      seating: scopedSeating,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const raw = await request.json().catch(() => null);
  const parsed = ExamActionSchema.safeParse(raw);
  const action = parsed.success ? parsed.data.action : null;

  const isPublishOrReissue = action === "publish_reports" || action === "reissue_report";
  const isMarksEntry = action === "enter_marks" || action === "preview_marks_csv" || action === "request_reeval";

  const guard = await requireAcademicsStaffApi(
    request,
    isPublishOrReissue
      ? ["results.publish", "marks.publish", "results.correct", "reports.reissue"]
      : isMarksEntry
      ? ["results.enter", "results.review", "results.publish", "marks.publish"]
      : ["results.review", "results.publish", "marks.publish", "settings.manage"],
    { requireAal2: isPublishOrReissue }
  );
  if (!guard.ok) return guard.response;

  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Review examination inputs.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
  const db = asAcademicsClient(guard.routeCtx.supabase);
  const actor = guard.identity.profile!.id;
  const d = parsed.data;

  if (d.action === "create_grading_version") {
    const { data, error } = await admin.from("grading_versions").insert({
      school_id: guard.schoolId, code: d.code, description: d.description ?? null, effective_from: d.effectiveFrom,
      rules: d.rules, status: "approved", created_by: actor, approved_by: actor, approved_at: new Date().toISOString(),
    }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, gradingVersion: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "create_exam") {
    const { data, error } = await admin.from("examinations").insert({
      school_id: guard.schoolId, academic_year_id: d.academicYearId, term_id: d.termId,
      grading_version_id: d.gradingVersionId, name: d.name, state: "planned",
    }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, examination: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "add_paper") {
    const { data, error } = await admin.from("papers").insert({
      school_id: guard.schoolId, examination_id: d.examinationId, section_id: d.sectionId, subject_id: d.subjectId,
      component_code: d.componentCode.toUpperCase(), component_type: d.componentType,
      max_score: d.maxScore, weight: d.weight, pass_score: d.passScore ?? null, exam_date: d.examDate ?? null, room_id: d.roomId ?? null,
    }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, paper: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "assign_seat") {
    const { data, error } = await admin.from("exam_seating").upsert({
      school_id: guard.schoolId, paper_id: d.paperId, enrolment_id: d.enrolmentId, seat_label: d.seatLabel,
    }, { onConflict: "school_id,paper_id,enrolment_id" }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, seat: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "preview_marks_csv") {
    const { data: paper } = await admin.from("papers").select("id, section_id, max_score").eq("school_id", guard.schoolId).eq("id", d.paperId).maybeSingle();
    if (!paper) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Paper not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    const { data: roster } = await admin.from("enrolments").select("id, students!inner(admission_no)").eq("school_id", guard.schoolId).eq("section_id", paper.section_id).in("status", ["active", "promoted", "retained"]);
    const rosterByAdm = new Map<string, { enrolmentId: string }>();
    for (const r of (roster ?? []) as Array<{ id: string; students?: { admission_no?: string } | Array<{ admission_no?: string }> }>) {
      const stu = Array.isArray(r.students) ? r.students[0] : r.students;
      if (stu?.admission_no) rosterByAdm.set(stu.admission_no, { enrolmentId: r.id });
    }
    const preview = parseMarksCsv(d.csvText, {
      maxScore: Number(paper.max_score),
      rosterByAdmissionNo: rosterByAdm,
    });
    return privateJson({ success: true, requestId: guard.requestId, preview, admissionMapSize: rosterByAdm.size }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "enter_marks") {
    const { data: paper } = await admin.from("papers").select("id, examination_id, section_id, subject_id, max_score").eq("school_id", guard.schoolId).eq("id", d.paperId).maybeSingle();
    if (!paper) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Paper not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    const { data: exam } = await admin.from("examinations").select("state").eq("school_id", guard.schoolId).eq("id", paper.examination_id).maybeSingle();
    if (exam?.state === "locked" || exam?.state === "published") {
      return privateJson(errorEnvelope({ code: "EXAM_LOCKED", message: "Marks are locked. Use re-evaluation to issue a corrected revision.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    }
    const canReview = guard.identity.memberships.some((m) => m.schoolId === guard.schoolId && ["academic_coordinator", "principal"].includes(m.roleCode));
    if (!canReview) {
      const ok = await isTeacherAuthorizedForSectionDate(admin, { schoolId: guard.schoolId, teacherProfileId: actor, sectionId: paper.section_id, subjectId: paper.subject_id });
      if (!ok) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "You are not assigned to enter marks for this subject.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }

    let saved = 0;
    for (const e of d.entries) {
      if (e.outcome === "scored" && (e.score == null || e.score < 0 || e.score > Number(paper.max_score))) {
        return privateJson(errorEnvelope({ code: "INVALID_SCORE", message: `Score must be between 0 and ${paper.max_score}.`, requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
      }
      const { data: prev } = await admin.from("marks").select("revision").eq("school_id", guard.schoolId).eq("paper_id", paper.id).eq("enrolment_id", e.enrolmentId).order("revision", { ascending: false }).limit(1);
      const nextRev = (prev?.[0]?.revision ?? 0) + 1;
      const { error } = await admin.from("marks").insert({
        school_id: guard.schoolId, paper_id: paper.id, enrolment_id: e.enrolmentId, revision: nextRev,
        outcome: e.outcome, score: e.outcome === "scored" ? e.score : null, entered_by: actor, reason: e.reason ?? null,
      });
      if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      saved++;
    }
    return privateJson({ success: true, requestId: guard.requestId, savedCount: saved }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "set_exam_state") {
    const { data, error } = await admin.from("examinations").update({ state: d.state, updated_at: new Date().toISOString() }).eq("school_id", guard.schoolId).eq("id", d.examinationId).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, examination: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "decide_reeval") {
    const { data, error } = await admin.from("re_evaluation_requests").update({ status: d.status, reviewed_by: actor, decision_note: d.decisionNote, resolved_at: d.status === "rejected" ? new Date().toISOString() : null }).eq("school_id", guard.schoolId).eq("id", d.reevalId).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, reeval: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "publish_reports") {
    // Atomic authenticated RPC (AAL2 + results.publish/marks.publish!)
    const { data, error } = await db.rpc("academics_publish_exam_reports", {
      p_school_id: guard.schoolId,
      p_examination_id: d.examinationId,
    });
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "request_reeval") {
    const { data, error } = await admin.from("re_evaluation_requests").insert({
      school_id: guard.schoolId, examination_id: d.examinationId, enrolment_id: d.enrolmentId,
      paper_id: d.paperId, requested_by: actor, reason: d.reason, status: "requested",
    }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, reeval: data }, 201, guard.requestId, guard.routeCtx);
  }

  // reissue_report via atomic authenticated RPC (retains revision 1 untouched!)
  const { data, error } = await db.rpc("academics_reissue_corrected_report", {
    p_school_id: guard.schoolId,
    p_reeval_id: d.reevalId,
    p_new_outcome: d.newOutcome,
    p_new_score: d.newOutcome === "scored" ? d.newScore ?? null : null,
    p_reason: d.reason,
  });
  if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
  return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
}
