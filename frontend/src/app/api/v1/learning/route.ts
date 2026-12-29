import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../packages/contracts/src/index.js";
import academicsDomain from "../../../../../../packages/domain/src/academics.js";
import { createPhase3AdminClient, detectAllowedFileMime } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import {
  asAcademicsClient,
  isTeacherAuthorizedForSectionDate,
  mapAcademicsError,
  requireAcademicsStaffApi,
  requireFamilyApi,
  resolveScopedStudent,
} from "@/server/academics/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { evaluateQuizAttempt } = academicsDomain;

const LearningActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_topic"),
    academicYearId: z.string().uuid(),
    classId: z.string().uuid(),
    subjectId: z.string().uuid(),
    code: z.string().trim().min(1).max(32),
    title: z.string().trim().min(2).max(120),
    summary: z.string().trim().max(400).optional(),
    sortOrder: z.number().int().min(1).max(500).default(1),
  }),
  z.object({
    action: z.literal("mark_topic_covered"),
    topicId: z.string().uuid(),
    coveredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    isCovered: z.boolean().default(true),
  }),
  z.object({
    action: z.literal("create_lesson_plan"),
    sectionId: z.string().uuid(),
    subjectId: z.string().uuid(),
    topicId: z.string().uuid().nullable().optional(),
    plannedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    title: z.string().trim().min(2).max(120),
    content: z.string().max(4000).default(""),
    isTemplate: z.boolean().default(false),
    status: z.enum(["draft", "published", "completed"]).default("draft"),
  }),
  z.object({
    action: z.literal("create_assignment"),
    sectionId: z.string().uuid(),
    subjectId: z.string().uuid(),
    topicId: z.string().uuid().nullable().optional(),
    title: z.string().trim().min(2).max(120),
    instructions: z.string().max(4000).default(""),
    dueAt: z.string().nullable().optional(),
    maxScore: z.number().positive().max(1000).nullable().optional(),
    allowLate: z.boolean().default(true),
    state: z.enum(["draft", "scheduled", "published"]).default("draft"),
  }),
  z.object({
    action: z.literal("set_assignment_state"),
    assignmentId: z.string().uuid(),
    state: z.enum(["draft", "published", "closed"]),
    reopenReason: z.string().trim().max(240).optional(),
  }),
  z.object({
    action: z.literal("submit_assignment"),
    assignmentId: z.string().uuid(),
    studentId: z.string().uuid().optional(),
    textBody: z.string().max(4000).optional(),
    idempotencyKey: z.string().trim().min(4).max(80).optional(),
    fileBase64: z.string().max(6_000_000).optional(),
    fileName: z.string().trim().max(120).optional(),
  }),
  z.object({
    action: z.literal("review_submission"),
    submissionId: z.string().uuid(),
    score: z.number().nonnegative().max(1000).nullable().optional(),
    feedback: z.string().trim().max(2000),
    status: z.enum(["reviewed", "returned"]).default("reviewed"),
    releaseNow: z.boolean().default(true),
  }),
  z.object({
    action: z.literal("create_question"),
    subjectId: z.string().uuid(),
    classId: z.string().uuid(),
    topicId: z.string().uuid().nullable().optional(),
    questionType: z.enum(["mcq", "true_false", "short"]),
    prompt: z.string().trim().min(4).max(1000),
    options: z.array(z.string().trim().min(1).max(200)).max(8).default([]),
    correctAnswer: z.string().trim().max(200).optional(),
    explanation: z.string().trim().max(500).optional(),
    maxMarks: z.number().positive().max(100).default(1),
    status: z.enum(["draft", "approved"]).default("approved"),
  }),
  z.object({
    action: z.literal("create_quiz"),
    sectionId: z.string().uuid(),
    subjectId: z.string().uuid(),
    title: z.string().trim().min(2).max(120),
    instructions: z.string().max(1000).default(""),
    questionIds: z.array(z.string().uuid()).min(1).max(50),
    attemptLimit: z.number().int().min(1).max(10).default(1),
    availableUntil: z.string().nullable().optional(),
    releaseAnswersAt: z.string().nullable().optional(),
    status: z.enum(["draft", "published"]).default("published"),
  }),
  z.object({
    action: z.literal("submit_quiz_attempt"),
    quizId: z.string().uuid(),
    studentId: z.string().uuid().optional(),
    answers: z.record(z.string(), z.string()),
  }),
]);

export async function GET(request: NextRequest) {
  const mode = request.nextUrl.searchParams.get("scope") || "family";
  const downloadSubmissionId = request.nextUrl.searchParams.get("downloadSubmissionId");
  const admin = createPhase3AdminClient();
  if (!admin) {
    return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: "no-admin" }), 503, "no-admin");
  }

  // Freshly authorized private file download from `academic-files` bucket
  if (downloadSubmissionId) {
    const ctx = await requireFamilyApi(request);
    if (!ctx.ok) return ctx.response;
    const { data: sub } = await admin
      .from("assignment_submissions")
      .select("id, school_id, student_id, file_object_key, file_name, file_mime")
      .eq("id", downloadSubmissionId)
      .maybeSingle();
    if (!sub || !sub.file_object_key) {
      return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Attachment not found.", requestId: ctx.requestId }), 404, ctx.requestId, ctx.routeCtx);
    }
    const isStaff = ctx.identity.memberships.some((m) =>
      m.schoolId === sub.school_id && ["teacher", "academic_coordinator", "principal", "admin"].includes(m.roleCode)
    );
    const scoped = resolveScopedStudent(ctx, sub.student_id, "academic");
    if (!isStaff && !scoped) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Not authorised to open this attachment.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    }
    const { data: blob, error: dlErr } = await admin.storage.from("academic-files").download(sub.file_object_key);
    if (dlErr || !blob) {
      return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "File could not be retrieved.", requestId: ctx.requestId }), 404, ctx.requestId, ctx.routeCtx);
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": sub.file_mime || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${String(sub.file_name || "submission").replace(/["\\\r\n]/g, "_")}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (mode === "teacher") {
    const guard = await requireAcademicsStaffApi(request, ["learning.manage", "reports.management"]);
    if (!guard.ok) return guard.response;
    const db = asAcademicsClient(guard.routeCtx.supabase);
    const [topicsR, plansR, asgR, subsR, qBankR, quizR, attR] = await Promise.all([
      db.from("lesson_topics").select("*").eq("school_id", guard.schoolId).order("sort_order"),
      db.from("lesson_plans").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(50),
      db.from("assignments").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(50),
      admin.from("assignment_submissions").select("id, assignment_id, student_id, revision_no, text_body, file_name, file_mime, file_size, status, score, feedback, feedback_released_at, is_late, submitted_at, students(full_name, admission_no)").eq("school_id", guard.schoolId).order("submitted_at", { ascending: false }).limit(100),
      db.from("quiz_questions").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
      db.from("quizzes").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(50),
      admin.from("quiz_attempts").select("id, quiz_id, student_id, attempt_no, score, max_score, needs_teacher_review, status, submitted_at").eq("school_id", guard.schoolId).order("submitted_at", { ascending: false }).limit(100),
    ]);
    return privateJson(
      {
        success: true,
        requestId: guard.requestId,
        topics: topicsR.data ?? [],
        lessonPlans: plansR.data ?? [],
        assignments: asgR.data ?? [],
        submissions: subsR.data ?? [],
        questions: qBankR.data ?? [],
        quizzes: quizR.data ?? [],
        quizAttempts: attR.data ?? [],
      },
      200,
      guard.requestId,
      guard.routeCtx
    );
  }

  // Family / Student view: NEVER leaks unreleased feedback or quiz answer keys!
  const ctx = await requireFamilyApi(request);
  if (!ctx.ok) return ctx.response;
  const scoped = resolveScopedStudent(ctx, request.nextUrl.searchParams.get("studentId"), "academic");
  if (!scoped) {
    return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "No active student learning access.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
  }

  const { data: enrol } = await admin
    .from("enrolments")
    .select("section_id, class_id")
    .eq("school_id", scoped.schoolId)
    .eq("student_id", scoped.studentId)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  if (!enrol) {
    return privateJson({ success: true, requestId: ctx.requestId, studentId: scoped.studentId, assignments: [], submissions: [], quizzes: [], attempts: [] }, 200, ctx.requestId, ctx.routeCtx);
  }

  const nowIso = new Date().toISOString();
  const [asgR, subR, quizR, attR] = await Promise.all([
    admin.from("assignments").select("id, subject_id, title, instructions, due_at, max_score, allow_late, state, subjects(name)").eq("school_id", scoped.schoolId).eq("section_id", enrol.section_id).in("state", ["published", "closed"]).order("due_at", { ascending: true }),
    admin.from("assignment_submissions").select("id, assignment_id, revision_no, text_body, file_name, file_size, status, is_late, score, feedback, feedback_released_at, submitted_at").eq("school_id", scoped.schoolId).eq("student_id", scoped.studentId).order("revision_no", { ascending: false }),
    admin.from("quizzes").select("id, subject_id, title, instructions, question_ids, attempt_limit, is_practice, available_until, release_answers_at, status, subjects(name)").eq("school_id", scoped.schoolId).eq("section_id", enrol.section_id).in("status", ["published", "closed"]),
    admin.from("quiz_attempts").select("id, quiz_id, attempt_no, score, max_score, needs_teacher_review, status, submitted_at").eq("school_id", scoped.schoolId).eq("student_id", scoped.studentId),
  ]);

  // Strip unreleased feedback & scores from submissions!
  const safeSubs = (subR.data ?? []).map((s: Record<string, unknown>) => ({
    ...s,
    score: s.feedback_released_at ? s.score : null,
    feedback: s.feedback_released_at ? s.feedback : null,
  }));

  // Strip correct_answer & explanation from quiz questions until release_answers_at has passed!
  const allQIds = Array.from(new Set((quizR.data ?? []).flatMap((q: { question_ids?: string[] }) => q.question_ids ?? [])));
  const { data: qRows } = allQIds.length > 0
    ? await admin.from("quiz_questions").select("id, question_type, prompt, options, max_marks, correct_answer, explanation").eq("school_id", scoped.schoolId).in("id", allQIds)
    : { data: [] };
  const qMap = new Map((qRows ?? []).map((q: Record<string, unknown>) => [String(q.id), q]));

  const safeQuizzes = (quizR.data ?? []).map((qz: { id: string; question_ids?: string[]; release_answers_at?: string | null; [k: string]: unknown }) => {
    const canShowAnswers = Boolean(qz.release_answers_at && qz.release_answers_at <= nowIso);
    const questions = (qz.question_ids ?? []).map((qid) => {
      const q = qMap.get(qid) as Record<string, unknown> | undefined;
      if (!q) return null;
      return {
        id: q.id,
        questionType: q.question_type,
        prompt: q.prompt,
        options: q.options,
        maxMarks: q.max_marks,
        ...(canShowAnswers ? { correctAnswer: q.correct_answer, explanation: q.explanation } : {}),
      };
    }).filter(Boolean);
    return { ...qz, questions, answersReleased: canShowAnswers };
  });

  return privateJson(
    {
      success: true,
      requestId: ctx.requestId,
      studentId: scoped.studentId,
      assignments: asgR.data ?? [],
      submissions: safeSubs,
      quizzes: safeQuizzes,
      attempts: attR.data ?? [],
    },
    200,
    ctx.requestId,
    ctx.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const raw = await request.json().catch(() => null);
  const parsed = LearningActionSchema.safeParse(raw);
  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Review learning submission fields.", requestId: "val-err" }), 422, "val-err");
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: "no-admin" }), 503, "no-admin");

  const d = parsed.data;

  // Student / family actions
  if (d.action === "submit_assignment") {
    const ctx = await requireFamilyApi(request);
    if (!ctx.ok) return ctx.response;
    const scoped = resolveScopedStudent(ctx, d.studentId ?? null, "academic");
    if (!scoped || scoped.isGuardian) {
      return privateJson(
        errorEnvelope({
          code: "FORBIDDEN",
          message: scoped?.isGuardian
            ? "Guardians can view homework progress. Students must submit their own work from their student account."
            : "Not authorised to submit for this student.",
          requestId: ctx.requestId,
        }),
        403,
        ctx.requestId,
        ctx.routeCtx
      );
    }

    const { data: asg } = await admin.from("assignments").select("*").eq("school_id", scoped.schoolId).eq("id", d.assignmentId).maybeSingle();
    if (!asg || asg.state !== "published") {
      return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "This homework is not currently open for submission.", requestId: ctx.requestId }), 409, ctx.requestId, ctx.routeCtx);
    }

    // Idempotent retry check
    if (d.idempotencyKey) {
      const { data: dup } = await admin.from("assignment_submissions").select("*").eq("school_id", scoped.schoolId).eq("assignment_id", asg.id).eq("student_id", scoped.studentId).eq("idempotency_key", d.idempotencyKey).maybeSingle();
      if (dup) {
        return privateJson({ success: true, requestId: ctx.requestId, replayed: true, submission: dup }, 200, ctx.requestId, ctx.routeCtx);
      }
    }

    const isLate = Boolean(asg.due_at && new Date() > new Date(asg.due_at));
    if (isLate && !asg.allow_late) {
      return privateJson(errorEnvelope({ code: "DEADLINE_PASSED", message: "This homework deadline has closed.", requestId: ctx.requestId }), 409, ctx.requestId, ctx.routeCtx);
    }

    let fileKey: string | null = null;
    let fileMime: string | null = null;
    let fileSize: number | null = null;
    if (d.fileBase64) {
      const rawBin = atob(d.fileBase64);
      const bytes = new Uint8Array(rawBin.length);
      for (let i = 0; i < rawBin.length; i++) bytes[i] = rawBin.charCodeAt(i);
      const detected = detectAllowedFileMime(bytes);
      if (!detected || !(asg.allowed_mimes ?? []).includes(detected)) {
        return privateJson(errorEnvelope({ code: "INVALID_FILE_TYPE", message: "Allowed file types: PDF, JPEG, or PNG.", requestId: ctx.requestId }), 422, ctx.requestId, ctx.routeCtx);
      }
      if (bytes.byteLength > 4 * 1024 * 1024) {
        return privateJson(errorEnvelope({ code: "FILE_TOO_LARGE", message: "Maximum upload size is 4 MB.", requestId: ctx.requestId }), 422, ctx.requestId, ctx.routeCtx);
      }
      fileKey = `${scoped.schoolId}/homework/${asg.id}/${scoped.studentId}/${crypto.randomUUID()}`;
      const { error: upErr } = await admin.storage.from("academic-files").upload(fileKey, bytes, { contentType: detected, upsert: false });
      if (upErr) {
        return privateJson(errorEnvelope({ code: "UPLOAD_FAILED", message: "Could not save your file securely. Try again.", requestId: ctx.requestId }), 500, ctx.requestId, ctx.routeCtx);
      }
      fileMime = detected;
      fileSize = bytes.byteLength;
    }

    const { data: prev } = await admin.from("assignment_submissions").select("revision_no").eq("school_id", scoped.schoolId).eq("assignment_id", asg.id).eq("student_id", scoped.studentId).order("revision_no", { ascending: false }).limit(1);
    const nextRev = (prev?.[0]?.revision_no ?? 0) + 1;

    const { data: created, error } = await admin.from("assignment_submissions").insert({
      school_id: scoped.schoolId, assignment_id: asg.id, student_id: scoped.studentId, revision_no: nextRev,
      text_body: d.textBody ?? null, file_object_key: fileKey, file_name: d.fileName ?? null, file_mime: fileMime,
      file_size: fileSize, status: nextRev > 1 ? "resubmitted" : "submitted", is_late: isLate, idempotency_key: d.idempotencyKey ?? null,
    }).select("id, assignment_id, revision_no, status, is_late, file_name, file_size, submitted_at").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: ctx.requestId }), m.status, ctx.requestId, ctx.routeCtx); }
    return privateJson({ success: true, requestId: ctx.requestId, replayed: false, submission: created }, 201, ctx.requestId, ctx.routeCtx);
  }

  if (d.action === "submit_quiz_attempt") {
    const ctx = await requireFamilyApi(request);
    if (!ctx.ok) return ctx.response;
    const scoped = resolveScopedStudent(ctx, d.studentId ?? null, "academic");
    if (!scoped || scoped.isGuardian) {
      return privateJson(
        errorEnvelope({
          code: "FORBIDDEN",
          message: scoped?.isGuardian
            ? "Practice quizzes must be completed from the student's own account."
            : "No quiz access for this student.",
          requestId: ctx.requestId,
        }),
        403,
        ctx.requestId,
        ctx.routeCtx
      );
    }

    const { data: quiz } = await admin.from("quizzes").select("*").eq("school_id", scoped.schoolId).eq("id", d.quizId).maybeSingle();
    if (!quiz || quiz.status !== "published") {
      return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "This quiz is closed.", requestId: ctx.requestId }), 409, ctx.requestId, ctx.routeCtx);
    }
    const { count: usedAttempts } = await admin.from("quiz_attempts").select("id", { count: "exact", head: true }).eq("school_id", scoped.schoolId).eq("quiz_id", quiz.id).eq("student_id", scoped.studentId);
    if ((usedAttempts ?? 0) >= quiz.attempt_limit) {
      return privateJson(errorEnvelope({ code: "ATTEMPT_LIMIT_REACHED", message: "You have used all permitted attempts for this quiz.", requestId: ctx.requestId }), 409, ctx.requestId, ctx.routeCtx);
    }

    const { data: qRows } = await admin.from("quiz_questions").select("id, question_type, correct_answer, max_marks").eq("school_id", scoped.schoolId).in("id", quiz.question_ids);
    const graded = evaluateQuizAttempt(
      (qRows ?? []).map((q: { id: string; question_type: string; correct_answer: string; max_marks: number }) => ({
        id: q.id, questionType: q.question_type, correctAnswer: q.correct_answer, maxMarks: Number(q.max_marks),
      })),
      d.answers
    );

    const { data: attempt, error } = await admin.from("quiz_attempts").insert({
      school_id: scoped.schoolId, quiz_id: quiz.id, student_id: scoped.studentId, attempt_no: (usedAttempts ?? 0) + 1,
      answers: d.answers, score: graded.scoredMarks, max_score: graded.maxAutoMarks,
      needs_teacher_review: graded.needsTeacherReview, status: graded.needsTeacherReview ? "submitted" : "reviewed",
    }).select("id, attempt_no, score, max_score, needs_teacher_review, status, submitted_at").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: ctx.requestId }), m.status, ctx.requestId, ctx.routeCtx); }
    return privateJson({ success: true, requestId: ctx.requestId, attempt }, 201, ctx.requestId, ctx.routeCtx);
  }

  // Staff learning actions
  const guard = await requireAcademicsStaffApi(request, ["learning.manage"]);
  if (!guard.ok) return guard.response;
  const actor = guard.identity.profile!.id;

  if (d.action === "create_topic") {
    const { data, error } = await admin.from("lesson_topics").insert({
      school_id: guard.schoolId, academic_year_id: d.academicYearId, class_id: d.classId, subject_id: d.subjectId,
      code: d.code, title: d.title, summary: d.summary ?? null, sort_order: d.sortOrder,
    }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, topic: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "mark_topic_covered") {
    const { data, error } = await admin.from("lesson_topics").update({
      is_covered: d.isCovered, covered_on: d.isCovered ? d.coveredOn : null,
    }).eq("school_id", guard.schoolId).eq("id", d.topicId).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, topic: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "create_lesson_plan") {
    const { data, error } = await admin.from("lesson_plans").insert({
      school_id: guard.schoolId, section_id: d.sectionId, subject_id: d.subjectId, topic_id: d.topicId ?? null,
      teacher_profile_id: actor, planned_date: d.plannedDate ?? null, title: d.title, content: d.content,
      is_template: d.isTemplate, status: d.status,
    }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, lessonPlan: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "create_assignment") {
    const canAll = guard.identity.memberships.some((m) => m.schoolId === guard.schoolId && ["admin", "principal", "academic_coordinator"].includes(m.roleCode));
    if (!canAll) {
      const ok = await isTeacherAuthorizedForSectionDate(admin, { schoolId: guard.schoolId, teacherProfileId: actor, sectionId: d.sectionId, subjectId: d.subjectId });
      if (!ok) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Not assigned to this class/subject.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const { data, error } = await admin.from("assignments").insert({
      school_id: guard.schoolId, section_id: d.sectionId, subject_id: d.subjectId, topic_id: d.topicId ?? null,
      teacher_profile_id: actor, title: d.title, instructions: d.instructions, due_at: d.dueAt ?? null,
      max_score: d.maxScore ?? null, allow_late: d.allowLate, state: d.state,
    }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, assignment: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "set_assignment_state") {
    const { data, error } = await admin.from("assignments").update({
      state: d.state, reopen_reason: d.reopenReason ?? null, updated_at: new Date().toISOString(),
    }).eq("school_id", guard.schoolId).eq("id", d.assignmentId).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, assignment: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "review_submission") {
    const { data, error } = await admin.from("assignment_submissions").update({
      score: d.score ?? null, feedback: d.feedback, status: d.status, reviewed_by: actor,
      feedback_released_at: d.releaseNow ? new Date().toISOString() : null, updated_at: new Date().toISOString(),
    }).eq("school_id", guard.schoolId).eq("id", d.submissionId).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, submission: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "create_question") {
    const { data, error } = await admin.from("quiz_questions").insert({
      school_id: guard.schoolId, subject_id: d.subjectId, class_id: d.classId, topic_id: d.topicId ?? null,
      question_type: d.questionType, prompt: d.prompt, options: d.options, correct_answer: d.correctAnswer ?? null,
      explanation: d.explanation ?? null, max_marks: d.maxMarks, created_by: actor,
      approved_by: d.status === "approved" ? actor : null, status: d.status,
    }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, question: data }, 201, guard.requestId, guard.routeCtx);
  }

  const { data, error } = await admin.from("quizzes").insert({
    school_id: guard.schoolId, section_id: d.sectionId, subject_id: d.subjectId, title: d.title,
    instructions: d.instructions, question_ids: d.questionIds, attempt_limit: d.attemptLimit,
    is_practice: true, available_until: d.availableUntil ?? null, release_answers_at: d.releaseAnswersAt ?? null,
    status: d.status, created_by: actor,
  }).select("*").single();
  if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
  return privateJson({ success: true, requestId: guard.requestId, quiz: data }, 201, guard.requestId, guard.routeCtx);
}
