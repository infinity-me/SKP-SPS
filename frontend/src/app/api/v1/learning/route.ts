import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../packages/contracts/src/index.js";
import academicsDomain from "../../../../../../packages/domain/src/academics.js";
import { createPhase3AdminClient, detectAllowedFileMime } from "@/lib/phase3/server-db";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { resolveServerIdentity } from "@/lib/auth/identity";
import { isSameOriginRequest } from "@/lib/security/csrf";
import { privateJson } from "@/lib/auth/admin-guard";
import { getSchoolTodayIso } from "@/lib/school";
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

async function sha256Hex(bytesOrText: Uint8Array | string): Promise<string> {
  const raw = typeof bytesOrText === "string" ? new TextEncoder().encode(bytesOrText) : bytesOrText;
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Family / Student submission projection — strictly hides unreleased scores & feedback!
 * Used on every student/guardian response (GET list, new receipt, replay, concurrent 23505 winner).
 */
function toFamilySubmissionDto(row: Record<string, unknown>) {
  const released = Boolean(row.feedback_released_at);
  return {
    id: row.id,
    assignment_id: row.assignment_id,
    student_id: row.student_id,
    revision_no: row.revision_no,
    text_body: row.text_body ?? null,
    file_name: row.file_name ?? null,
    file_mime: row.file_mime ?? null,
    file_size: row.file_size ?? null,
    status: row.status,
    is_late: row.is_late,
    score: released ? (row.score ?? null) : null,
    feedback: released ? (row.feedback ?? null) : null,
    feedback_released_at: row.feedback_released_at ?? null,
    submitted_at: row.submitted_at,
  };
}

/**
 * Authorised teacher / coordinator projection — retains draft score & feedback for review.
 */
function toTeacherSubmissionDto(row: Record<string, unknown>) {
  return {
    id: row.id,
    assignment_id: row.assignment_id,
    student_id: row.student_id,
    revision_no: row.revision_no,
    text_body: row.text_body ?? null,
    file_name: row.file_name ?? null,
    file_mime: row.file_mime ?? null,
    file_size: row.file_size ?? null,
    status: row.status,
    is_late: row.is_late,
    score: row.score ?? null,
    feedback: row.feedback ?? null,
    feedback_released_at: row.feedback_released_at ?? null,
    submitted_at: row.submitted_at,
  };
}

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
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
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

const WIDE_ACADEMIC_ROLES = ["admin", "principal", "director", "academic_coordinator"];

function canSeeAllAcademicSections(memberships: Array<{ schoolId: string; roleCode: string }>, schoolId: string): boolean {
  return memberships.some((m) => m.schoolId === schoolId && WIDE_ACADEMIC_ROLES.includes(m.roleCode));
}

async function getTeacherAllowedPairs(
  admin: NonNullable<ReturnType<typeof createPhase3AdminClient>>,
  schoolId: string,
  profileId: string,
  onDate: string
): Promise<{
  sectionIds: Set<string>;
  pairKeys: Set<string>;
  assignmentsList: Array<{ sectionId: string; sectionLabel: string; subjectId: string; subjectName: string; isSubstitute: boolean }>;
}> {
  const [taR, subR] = await Promise.all([
    admin
      .from("teaching_assignments")
      .select("section_id, subject_id, sections(id, name, classes(name)), subjects(id, name)")
      .eq("school_id", schoolId)
      .eq("profile_id", profileId)
      .eq("status", "active")
      .lte("valid_from", onDate)
      .or(`valid_to.is.null,valid_to.gte.${onDate}`),
    admin
      .from("substitutions")
      .select("timetable_entries(section_id, subject_id, sections(id, name, classes(name)), subjects(id, name))")
      .eq("school_id", schoolId)
      .eq("substitute_profile_id", profileId)
      .eq("substitute_date", onDate)
      .eq("status", "published"),
  ]);

  const sectionIds = new Set<string>();
  const pairKeys = new Set<string>();
  const outMap = new Map<string, { sectionId: string; sectionLabel: string; subjectId: string; subjectName: string; isSubstitute: boolean }>();

  for (const row of (taR.data ?? []) as Array<{
    section_id?: string | null;
    subject_id?: string | null;
    sections?: { name?: string; classes?: { name?: string } } | null;
    subjects?: { name?: string } | null;
  }>) {
    if (!row.section_id) continue;
    sectionIds.add(row.section_id);
    const subjId = row.subject_id || "*";
    pairKeys.add(`${row.section_id}:${subjId}`);
    if (row.subject_id) {
      outMap.set(`${row.section_id}:${row.subject_id}`, {
        sectionId: row.section_id,
        sectionLabel: `${row.sections?.classes?.name || "Class"} - ${row.sections?.name || ""}`,
        subjectId: row.subject_id,
        subjectName: row.subjects?.name || "Subject",
        isSubstitute: false,
      });
    }
  }
  for (const s of (subR.data ?? []) as Array<{
    timetable_entries?: {
      section_id?: string | null;
      subject_id?: string | null;
      sections?: { name?: string; classes?: { name?: string } } | null;
      subjects?: { name?: string } | null;
    } | null;
  }>) {
    const te = s.timetable_entries;
    if (!te?.section_id) continue;
    sectionIds.add(te.section_id);
    const subjId = te.subject_id || "*";
    pairKeys.add(`${te.section_id}:${subjId}`);
    if (te.subject_id && !outMap.has(`${te.section_id}:${te.subject_id}`)) {
      outMap.set(`${te.section_id}:${te.subject_id}`, {
        sectionId: te.section_id,
        sectionLabel: `${te.sections?.classes?.name || "Class"} - ${te.sections?.name || ""} (Cover)`,
        subjectId: te.subject_id,
        subjectName: te.subjects?.name || "Subject",
        isSubstitute: true,
      });
    }
  }
  return { sectionIds, pairKeys, assignmentsList: Array.from(outMap.values()) };
}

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
      .select("id, school_id, assignment_id, student_id, file_object_key, file_name, file_mime")
      .eq("id", downloadSubmissionId)
      .maybeSingle();
    if (!sub || !sub.file_object_key) {
      return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Attachment not found.", requestId: ctx.requestId }), 404, ctx.requestId, ctx.routeCtx);
    }
    const isWide = canSeeAllAcademicSections(ctx.identity.memberships, sub.school_id);
    let isAssignedTeacher = false;
    if (!isWide && ctx.identity.memberships.some((m) => m.schoolId === sub.school_id && m.roleCode === "teacher")) {
      const { data: asgRow } = await admin
        .from("assignments")
        .select("section_id, subject_id")
        .eq("school_id", sub.school_id)
        .eq("id", sub.assignment_id)
        .maybeSingle();
      if (asgRow) {
        isAssignedTeacher = await isTeacherAuthorizedForSectionDate(admin, {
          schoolId: sub.school_id,
          teacherProfileId: ctx.profileId,
          sectionId: asgRow.section_id,
          subjectId: asgRow.subject_id,
        });
      }
    }
    const scoped = resolveScopedStudent(ctx, sub.student_id, "academic");
    if (!isWide && !isAssignedTeacher && !scoped) {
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
    const actor = guard.identity.profile!.id;
    const today = getSchoolTodayIso();
    const canAll = canSeeAllAcademicSections(guard.identity.memberships, guard.schoolId);

    const allowed = canAll
      ? null
      : await getTeacherAllowedPairs(admin, guard.schoolId, actor, today);

    const isPairAllowed = (sectionId: string, subjectId?: string | null) => {
      if (canAll || !allowed) return true;
      if (allowed.pairKeys.has(`${sectionId}:*`)) return true;
      if (subjectId && allowed.pairKeys.has(`${sectionId}:${subjectId}`)) return true;
      return false;
    };

    const [topicsR, plansR, asgR, qBankR, quizR, allSecR, allSubjR] = await Promise.all([
      db.from("lesson_topics").select("*").eq("school_id", guard.schoolId).order("sort_order"),
      db.from("lesson_plans").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(50),
      admin.from("assignments").select("*, sections(name, classes(name)), subjects(name)").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
      db.from("quiz_questions").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
      db.from("quizzes").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(50),
      canAll ? admin.from("sections").select("id, name, classes(name)").eq("school_id", guard.schoolId) : Promise.resolve({ data: [] }),
      canAll ? admin.from("subjects").select("id, name").eq("school_id", guard.schoolId).order("name") : Promise.resolve({ data: [] }),
    ]);

    const visibleAssignments = ((asgR.data ?? []) as Array<{ id: string; section_id: string; subject_id: string }>)
      .filter((a) => isPairAllowed(a.section_id, a.subject_id));
    const visibleAssignmentIds = visibleAssignments.map((a) => a.id);

    const visibleQuizzes = ((quizR.data ?? []) as Array<{ id: string; section_id: string; subject_id: string }>)
      .filter((q) => isPairAllowed(q.section_id, q.subject_id));
    const visibleQuizIds = visibleQuizzes.map((q) => q.id);

    const visiblePlans = ((plansR.data ?? []) as Array<{ section_id: string; subject_id: string }>)
      .filter((p) => isPairAllowed(p.section_id, p.subject_id));

    const [subsR, attR] = await Promise.all([
      visibleAssignmentIds.length > 0
        ? admin
            .from("assignment_submissions")
            .select("id, assignment_id, student_id, revision_no, text_body, file_name, file_mime, file_size, status, score, feedback, feedback_released_at, is_late, submitted_at, students(full_name, admission_no)")
            .eq("school_id", guard.schoolId)
            .in("assignment_id", visibleAssignmentIds)
            .order("submitted_at", { ascending: false })
            .limit(200)
        : Promise.resolve({ data: [] }),
      visibleQuizIds.length > 0
        ? admin
            .from("quiz_attempts")
            .select("id, quiz_id, student_id, attempt_no, score, max_score, needs_teacher_review, status, submitted_at")
            .eq("school_id", guard.schoolId)
            .in("quiz_id", visibleQuizIds)
            .order("submitted_at", { ascending: false })
            .limit(200)
        : Promise.resolve({ data: [] }),
    ]);

    const teachingOptions = canAll
      ? ((allSecR.data ?? []) as Array<{ id: string; name: string; classes?: { name?: string } | null }>).flatMap((sec) =>
          ((allSubjR.data ?? []) as Array<{ id: string; name: string }>).map((subj) => ({
            sectionId: sec.id,
            sectionLabel: `${sec.classes?.name || "Class"} - ${sec.name}`,
            subjectId: subj.id,
            subjectName: subj.name,
            isSubstitute: false,
          }))
        )
      : (allowed?.assignmentsList ?? []);

    return privateJson(
      {
        success: true,
        requestId: guard.requestId,
        canSeeAll: canAll,
        teachingOptions,
        topics: topicsR.data ?? [],
        lessonPlans: visiblePlans,
        assignments: visibleAssignments,
        submissions: subsR.data ?? [],
        questions: qBankR.data ?? [],
        quizzes: visibleQuizzes,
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

  // Strip unreleased feedback & scores from submissions using the shared family DTO!
  const safeSubs = (subR.data ?? []).map((s: Record<string, unknown>) => toFamilySubmissionDto(s));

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
  const requestId = request.headers.get("x-request-id") || contracts.createRequestId();

  // 1. Enforce media type and size bounds before reading/parsing the body.
  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("application/json")) {
    return privateJson(
      errorEnvelope({
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: "Expected an application/json request body.",
        requestId,
      }),
      415,
      requestId
    );
  }
  const declaredLen = Number(request.headers.get("content-length") || "0");
  const MAX_LEARNING_BODY_BYTES = 6_800_000;
  if (Number.isFinite(declaredLen) && declaredLen > MAX_LEARNING_BODY_BYTES) {
    return privateJson(
      errorEnvelope({
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body exceeds maximum permitted upload size.",
        requestId,
      }),
      413,
      requestId
    );
  }

  // 2. Establish authenticated context (Bearer or same-origin cookie) BEFORE validation or privileged DB client creation!
  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) {
    return privateJson(
      errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Authentication service unavailable.", requestId }),
      503,
      requestId
    );
  }
  if (routeCtx.authError) {
    return privateJson(
      errorEnvelope({ code: routeCtx.authError.code, message: routeCtx.authError.message, requestId }),
      routeCtx.authError.status,
      requestId
    );
  }
  const authIdentity = await resolveServerIdentity(routeCtx.supabase);
  if (!authIdentity.ok) {
    return privateJson(
      errorEnvelope({ code: authIdentity.code, message: authIdentity.message, requestId }),
      authIdentity.status,
      requestId,
      routeCtx
    );
  }
  if (
    routeCtx.authMode === "cookie" &&
    !isSameOriginRequest({
      requestUrl: request.url,
      originHeader: request.headers.get("origin"),
      refererHeader: request.headers.get("referer"),
      appOriginEnv: process.env.NEXT_PUBLIC_APP_ORIGIN,
    })
  ) {
    return privateJson(
      errorEnvelope({
        code: "CSRF_ORIGIN_DENIED",
        message: "Cross-origin requests are not permitted.",
        requestId,
      }),
      403,
      requestId,
      routeCtx
    );
  }

  // 3. Enforce actual body byte size, parse JSON, and validate action schema.
  const rawText = await request.text().catch(() => null);
  if (rawText === null) {
    return privateJson(
      errorEnvelope({ code: "INVALID_JSON", message: "Could not read request body.", requestId }),
      422,
      requestId,
      routeCtx
    );
  }
  if (new TextEncoder().encode(rawText).byteLength > MAX_LEARNING_BODY_BYTES) {
    return privateJson(
      errorEnvelope({
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body exceeds maximum permitted upload size.",
        requestId,
      }),
      413,
      requestId,
      routeCtx
    );
  }
  let raw: unknown = null;
  try {
    raw = JSON.parse(rawText);
  } catch {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Review learning submission fields.", requestId }),
      422,
      requestId,
      routeCtx
    );
  }

  const parsed = LearningActionSchema.safeParse(raw);
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Review learning submission fields.", requestId }),
      422,
      requestId,
      routeCtx
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) {
    return privateJson(
      errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId }),
      503,
      requestId,
      routeCtx
    );
  }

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

    const textBody = d.textBody ?? "";
    const fileName = d.fileName ?? "";
    if (!textBody.trim() && !d.fileBase64) {
      return privateJson(errorEnvelope({ code: "EMPTY_SUBMISSION", message: "Write an answer or attach a file before submitting.", requestId: ctx.requestId }), 422, ctx.requestId, ctx.routeCtx);
    }

    const { data: asg } = await admin.from("assignments").select("*").eq("school_id", scoped.schoolId).eq("id", d.assignmentId).maybeSingle();
    if (!asg || asg.state !== "published") {
      return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "This homework is not currently open for submission.", requestId: ctx.requestId }), 409, ctx.requestId, ctx.routeCtx);
    }

    // Verify active enrolment in the assignment's section!
    const todayIso = getSchoolTodayIso();
    const { data: activeEnrol } = await admin
      .from("enrolments")
      .select("id")
      .eq("school_id", scoped.schoolId)
      .eq("student_id", scoped.studentId)
      .eq("section_id", asg.section_id)
      .in("status", ["active", "promoted", "retained"])
      .lte("effective_from", todayIso)
      .or(`effective_to.is.null,effective_to.gte.${todayIso}`)
      .limit(1)
      .maybeSingle();
    if (!activeEnrol) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "You are not actively enrolled in the class for this homework.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    }

    // Decode & hash attachment bytes BEFORE any storage upload!
    let uploadBytes: Uint8Array | null = null;
    let fileMime: string | null = null;
    let fileSize: number | null = null;
    let fileSha256: string | null = null;
    if (d.fileBase64) {
      let rawBin = "";
      try {
        rawBin = atob(d.fileBase64);
      } catch {
        return privateJson(errorEnvelope({ code: "INVALID_FILE", message: "Attachment data could not be decoded.", requestId: ctx.requestId }), 422, ctx.requestId, ctx.routeCtx);
      }
      const bytes = new Uint8Array(rawBin.length);
      for (let i = 0; i < rawBin.length; i++) bytes[i] = rawBin.charCodeAt(i);
      const detected = detectAllowedFileMime(bytes);
      if (!detected || !(asg.allowed_mimes ?? []).includes(detected)) {
        return privateJson(errorEnvelope({ code: "INVALID_FILE_TYPE", message: "Allowed file types: PDF, JPEG, or PNG.", requestId: ctx.requestId }), 422, ctx.requestId, ctx.routeCtx);
      }
      if (bytes.byteLength > 4 * 1024 * 1024) {
        return privateJson(errorEnvelope({ code: "FILE_TOO_LARGE", message: "Maximum upload size is 4 MB.", requestId: ctx.requestId }), 422, ctx.requestId, ctx.routeCtx);
      }
      uploadBytes = bytes;
      fileMime = detected;
      fileSize = bytes.byteLength;
      fileSha256 = await sha256Hex(bytes);
    }

    const payloadHash = await sha256Hex(JSON.stringify([textBody, fileName, fileSha256 ?? ""]));

    const matchesExistingPayload = async (dup: Record<string, unknown>): Promise<boolean> => {
      if (typeof dup.payload_hash === "string" && dup.payload_hash.length === 64) {
        return dup.payload_hash === payloadHash;
      }
      // Backward compatibility for rows inserted prior to 000029 (strict equality — never silent replay on collision!)
      if (String(dup.text_body ?? "") !== textBody || String(dup.file_name ?? "") !== fileName) {
        return false;
      }
      const existingKey = typeof dup.file_object_key === "string" ? dup.file_object_key : null;
      if (!existingKey && !fileSha256) return true;
      if (Boolean(existingKey) !== Boolean(fileSha256)) return false;
      if (typeof dup.file_sha256 === "string" && dup.file_sha256.length === 64) {
        return dup.file_sha256 === fileSha256;
      }
      // Pre-000029 attachment row where file_sha256 is NULL: verify metadata and actual stored bytes SHA-256!
      if (fileSize !== null && Number(dup.file_size) !== fileSize) return false;
      if (fileMime !== null && dup.file_mime !== fileMime) return false;
      const { data: storedBlob, error: storedErr } = await admin.storage.from("academic-files").download(existingKey!);
      if (storedErr || !storedBlob) return false;
      const storedSha = await sha256Hex(new Uint8Array(await storedBlob.arrayBuffer()));
      return storedSha === fileSha256;
    };

    // Strict idempotency check BEFORE storage upload so retries never create orphan objects!
    if (d.idempotencyKey) {
      const { data: dup } = await admin
        .from("assignment_submissions")
        .select("id, assignment_id, student_id, revision_no, text_body, file_object_key, file_name, file_mime, file_size, status, is_late, score, feedback, feedback_released_at, submitted_at, payload_hash, file_sha256")
        .eq("school_id", scoped.schoolId)
        .eq("assignment_id", asg.id)
        .eq("student_id", scoped.studentId)
        .eq("idempotency_key", d.idempotencyKey)
        .maybeSingle();
      if (dup) {
        if (!(await matchesExistingPayload(dup as Record<string, unknown>))) {
          return privateJson(
            errorEnvelope({
              code: "IDEMPOTENCY_KEY_CONFLICT",
              message: "This submission key was already used for a different answer or attachment. Please submit as a new revision.",
              requestId: ctx.requestId,
            }),
            409,
            ctx.requestId,
            ctx.routeCtx
          );
        }
        return privateJson(
          { success: true, requestId: ctx.requestId, replayed: true, submission: toFamilySubmissionDto(dup as Record<string, unknown>) },
          200,
          ctx.requestId,
          ctx.routeCtx
        );
      }
    }

    const isLate = Boolean(asg.due_at && new Date() > new Date(asg.due_at));
    if (isLate && !asg.allow_late) {
      return privateJson(errorEnvelope({ code: "DEADLINE_PASSED", message: "This homework deadline has closed.", requestId: ctx.requestId }), 409, ctx.requestId, ctx.routeCtx);
    }

    let fileKey: string | null = null;
    if (uploadBytes && fileMime) {
      fileKey = `${scoped.schoolId}/homework/${asg.id}/${scoped.studentId}/${crypto.randomUUID()}`;
      const { error: upErr } = await admin.storage.from("academic-files").upload(fileKey, uploadBytes, { contentType: fileMime, upsert: false });
      if (upErr) {
        return privateJson(errorEnvelope({ code: "UPLOAD_FAILED", message: "Could not save your file securely. Try again.", requestId: ctx.requestId }), 500, ctx.requestId, ctx.routeCtx);
      }
    }

    // Attempt insert atomically; on concurrent 23505 double-tap clean up any orphan object & reconcile!
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data: prev } = await admin
        .from("assignment_submissions")
        .select("revision_no")
        .eq("school_id", scoped.schoolId)
        .eq("assignment_id", asg.id)
        .eq("student_id", scoped.studentId)
        .order("revision_no", { ascending: false })
        .limit(1);
      const nextRev = (prev?.[0]?.revision_no ?? 0) + 1;

      const { data: created, error } = await admin
        .from("assignment_submissions")
        .insert({
          school_id: scoped.schoolId,
          assignment_id: asg.id,
          student_id: scoped.studentId,
          revision_no: nextRev,
          text_body: d.textBody !== undefined ? d.textBody : null,
          file_object_key: fileKey,
          file_name: d.fileName ?? null,
          file_mime: fileMime,
          file_size: fileSize,
          file_sha256: fileSha256,
          payload_hash: payloadHash,
          status: nextRev > 1 ? "resubmitted" : "submitted",
          is_late: isLate,
          idempotency_key: d.idempotencyKey ?? null,
        })
        .select("id, assignment_id, student_id, revision_no, text_body, file_name, file_mime, file_size, status, is_late, score, feedback, feedback_released_at, submitted_at")
        .single();

      if (!error && created) {
        return privateJson(
          { success: true, requestId: ctx.requestId, replayed: false, submission: toFamilySubmissionDto(created as Record<string, unknown>) },
          201,
          ctx.requestId,
          ctx.routeCtx
        );
      }

      if (error?.code === "23505") {
        // Check if our idempotencyKey won concurrently
        if (d.idempotencyKey) {
          const { data: winner } = await admin
            .from("assignment_submissions")
            .select("id, assignment_id, student_id, revision_no, text_body, file_object_key, file_name, file_mime, file_size, status, is_late, score, feedback, feedback_released_at, submitted_at, payload_hash, file_sha256")
            .eq("school_id", scoped.schoolId)
            .eq("assignment_id", asg.id)
            .eq("student_id", scoped.studentId)
            .eq("idempotency_key", d.idempotencyKey)
            .maybeSingle();
          if (winner) {
            if (fileKey) await admin.storage.from("academic-files").remove([fileKey]).catch(() => undefined);
            if (!(await matchesExistingPayload(winner as Record<string, unknown>))) {
              return privateJson(
                errorEnvelope({
                  code: "IDEMPOTENCY_KEY_CONFLICT",
                  message: "This submission key was already used for a different answer or attachment.",
                  requestId: ctx.requestId,
                }),
                409,
                ctx.requestId,
                ctx.routeCtx
              );
            }
            return privateJson(
              { success: true, requestId: ctx.requestId, replayed: true, submission: toFamilySubmissionDto(winner as Record<string, unknown>) },
              200,
              ctx.requestId,
              ctx.routeCtx
            );
          }
        }
        // Otherwise concurrent revision_no collision — loop once to recompute nextRev!
        if (attempt === 0) continue;
      }

      if (fileKey) await admin.storage.from("academic-files").remove([fileKey]).catch(() => undefined);
      const m = mapAcademicsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: ctx.requestId }), m.status, ctx.requestId, ctx.routeCtx);
    }

    if (fileKey) await admin.storage.from("academic-files").remove([fileKey]).catch(() => undefined);
    return privateJson(errorEnvelope({ code: "CONFLICT", message: "Please retry submitting your homework.", requestId: ctx.requestId }), 409, ctx.requestId, ctx.routeCtx);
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
  const canAll = canSeeAllAcademicSections(guard.identity.memberships, guard.schoolId);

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
    if (!canAll) {
      const ok = await isTeacherAuthorizedForSectionDate(admin, { schoolId: guard.schoolId, teacherProfileId: actor, sectionId: d.sectionId, subjectId: d.subjectId });
      if (!ok) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Not assigned to this class/subject.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const { data, error } = await admin.from("lesson_plans").insert({
      school_id: guard.schoolId, section_id: d.sectionId, subject_id: d.subjectId, topic_id: d.topicId ?? null,
      teacher_profile_id: actor, planned_date: d.plannedDate ?? null, title: d.title, content: d.content,
      is_template: d.isTemplate, status: d.status,
    }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, lessonPlan: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "create_assignment") {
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
    const { data: asg } = await admin.from("assignments").select("id, section_id, subject_id").eq("school_id", guard.schoolId).eq("id", d.assignmentId).maybeSingle();
    if (!asg) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Assignment not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    if (!canAll) {
      const ok = await isTeacherAuthorizedForSectionDate(admin, { schoolId: guard.schoolId, teacherProfileId: actor, sectionId: asg.section_id, subjectId: asg.subject_id });
      if (!ok) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Not assigned to this class/subject.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const { data, error } = await admin.from("assignments").update({
      state: d.state, reopen_reason: d.reopenReason ?? null, updated_at: new Date().toISOString(),
    }).eq("school_id", guard.schoolId).eq("id", d.assignmentId).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, assignment: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "review_submission") {
    const { data: sub } = await admin
      .from("assignment_submissions")
      .select("id, assignment_id, feedback_released_at")
      .eq("school_id", guard.schoolId)
      .eq("id", d.submissionId)
      .maybeSingle();
    if (!sub) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Submission not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    const { data: asg } = await admin
      .from("assignments")
      .select("section_id, subject_id")
      .eq("school_id", guard.schoolId)
      .eq("id", sub.assignment_id)
      .maybeSingle();
    if (!asg) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Assignment not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    if (!canAll) {
      const ok = await isTeacherAuthorizedForSectionDate(admin, { schoolId: guard.schoolId, teacherProfileId: actor, sectionId: asg.section_id, subjectId: asg.subject_id });
      if (!ok) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Not assigned to review this class/subject.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    // Fail closed: never let a private draft review silently overwrite or unpublish already-released feedback!
    if (sub.feedback_released_at && !d.releaseNow) {
      return privateJson(
        errorEnvelope({
          code: "FEEDBACK_ALREADY_RELEASED",
          message: "Feedback for this submission has already been released. Use Release Feedback to publish an explicit update.",
          requestId: guard.requestId,
        }),
        409,
        guard.requestId,
        guard.routeCtx
      );
    }
    const { data, error } = await admin
      .from("assignment_submissions")
      .update({
        score: d.score ?? null,
        feedback: d.feedback,
        status: d.status,
        reviewed_by: actor,
        feedback_released_at: d.releaseNow ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq("school_id", guard.schoolId)
      .eq("id", d.submissionId)
      .select("id, assignment_id, student_id, revision_no, text_body, file_name, file_mime, file_size, status, is_late, score, feedback, feedback_released_at, submitted_at")
      .single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, submission: toTeacherSubmissionDto(data as Record<string, unknown>) }, 200, guard.requestId, guard.routeCtx);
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

  if (!canAll) {
    const ok = await isTeacherAuthorizedForSectionDate(admin, { schoolId: guard.schoolId, teacherProfileId: actor, sectionId: d.sectionId, subjectId: d.subjectId });
    if (!ok) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Not assigned to this class/subject.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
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
