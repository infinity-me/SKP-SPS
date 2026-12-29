import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import academicsDomain from "../../../../../../../packages/domain/src/academics.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import {
  asAcademicsClient,
  isTeacherAuthorizedForSectionDate,
  mapAcademicsError,
  requireAcademicsStaffApi,
} from "@/server/academics/db";
import { getSchoolTodayIso } from "@/lib/school";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { computeAttendanceMetrics } = academicsDomain;

const AttendanceActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("open_session"),
    sectionId: z.string().uuid(),
    sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    period: z.number().int().min(1).max(16).nullable().optional(),
    subjectId: z.string().uuid().nullable().optional(),
    timetableEntryId: z.string().uuid().nullable().optional(),
    attendanceMode: z.enum(["daily", "period"]).default("daily"),
  }),
  z.object({
    action: z.literal("save_draft"),
    sessionId: z.string().uuid(),
    entries: z.array(
      z.object({
        enrolmentId: z.string().uuid(),
        status: z.enum(["present", "absent", "late", "leave"]),
        reason: z.string().trim().max(240).optional(),
      })
    ),
  }),
  z.object({
    action: z.literal("finalise"),
    sessionId: z.string().uuid(),
    expectedVersion: z.number().int().positive().optional(),
    entries: z.array(
      z.object({
        enrolmentId: z.string().uuid(),
        status: z.enum(["present", "absent", "late", "leave"]),
        reason: z.string().trim().max(240).optional(),
      })
    ),
  }),
  z.object({
    action: z.literal("correct"),
    entryId: z.string().uuid(),
    newStatus: z.enum(["present", "absent", "late", "leave"]),
    reason: z.string().trim().min(3).max(300),
  }),
]);

export async function GET(request: NextRequest) {
  const guard = await requireAcademicsStaffApi(request, [
    "attendance.read",
    "attendance.mark",
    "attendance.finalise",
    "attendance.correct",
  ]);
  if (!guard.ok) return guard.response;

  const db = asAcademicsClient(guard.routeCtx.supabase);
  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const sectionId = request.nextUrl.searchParams.get("sectionId");
  const sessionDate = request.nextUrl.searchParams.get("date") || getSchoolTodayIso();
  const actor = guard.identity.profile!.id;

  const canAll = guard.identity.memberships.some(
    (m) => m.schoolId === guard.schoolId && ["admin", "principal", "director", "academic_coordinator"].includes(m.roleCode)
  );

  // Return teacher's active assigned sections (+ published substitute sections on sessionDate)
  const [taR, subR] = await Promise.all([
    canAll
      ? admin.from("sections").select("id, name, classes(id, name)").eq("school_id", guard.schoolId)
      : admin
          .from("teaching_assignments")
          .select("section_id, subject_id, sections(id, name, classes(id, name))")
          .eq("school_id", guard.schoolId)
          .eq("teacher_profile_id", actor)
          .eq("status", "active")
          .lte("valid_from", sessionDate)
          .or(`valid_to.is.null,valid_to.gte.${sessionDate}`),
    admin
      .from("substitutions")
      .select("substitute_date, timetable_entries(section_id, subject_id, sections(id, name, classes(id, name)))")
      .eq("school_id", guard.schoolId)
      .eq("substitute_profile_id", actor)
      .eq("substitute_date", sessionDate)
      .eq("status", "published"),
  ]);

  const secMap = new Map<string, { sectionId: string; label: string; isSubstitute: boolean }>();
  for (const row of (taR.data ?? []) as Array<Record<string, unknown>>) {
    const sec = canAll ? row : (row.sections as Record<string, unknown> | undefined);
    if (!sec?.id) continue;
    const cls = sec.classes as { name?: string } | undefined;
    secMap.set(String(sec.id), {
      sectionId: String(sec.id),
      label: `${cls?.name || "Class"} - ${String(sec.name || "")}`,
      isSubstitute: false,
    });
  }
  for (const s of (subR.data ?? []) as Array<{ timetable_entries?: { section_id?: string; sections?: { name?: string; classes?: { name?: string } } } }>) {
    const te = s.timetable_entries;
    if (te?.section_id && !secMap.has(te.section_id)) {
      secMap.set(te.section_id, {
        sectionId: te.section_id,
        label: `${te.sections?.classes?.name || "Class"} - ${te.sections?.name || ""} (Cover)`,
        isSubstitute: true,
      });
    }
  }

  if (!sectionId) {
    return privateJson({ success: true, requestId: guard.requestId, sections: Array.from(secMap.values()), session: null, roster: [], entries: [], corrections: [] }, 200, guard.requestId, guard.routeCtx);
  }

  if (!canAll) {
    const allowed = await isTeacherAuthorizedForSectionDate(admin, {
      schoolId: guard.schoolId, teacherProfileId: actor, sectionId, onDate: sessionDate,
    });
    if (!allowed) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "You are not assigned to this section on this date.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
  }

  const periodParam = request.nextUrl.searchParams.get("period");
  let sessQ = admin.from("attendance_sessions").select("*").eq("school_id", guard.schoolId).eq("section_id", sectionId).eq("session_date", sessionDate);
  sessQ = periodParam ? sessQ.eq("period", Number(periodParam)) : sessQ.is("period", null);

  const [sessR, rosterR, polR] = await Promise.all([
    sessQ.maybeSingle(),
    admin
      .from("enrolments")
      .select("id, student_id, roll_no, status, effective_from, effective_to, students(full_name, admission_no)")
      .eq("school_id", guard.schoolId)
      .eq("section_id", sectionId)
      .in("status", ["active", "promoted", "retained"])
      .lte("effective_from", sessionDate)
      .or(`effective_to.is.null,effective_to.gte.${sessionDate}`)
      .order("roll_no", { ascending: true }),
    db.from("academic_policies").select("rules").eq("school_id", guard.schoolId).eq("kind", "attendance").eq("status", "approved").order("effective_from", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const entries = sessR.data
    ? (await admin.from("attendance_entries").select("id, enrolment_id, status, reason, version").eq("school_id", guard.schoolId).eq("session_id", sessR.data.id)).data ?? []
    : [];
  const corrections = sessR.data
    ? (await admin.from("attendance_corrections").select("id, entry_id, enrolment_id, prior_status, new_status, reason, recorded_at").eq("school_id", guard.schoolId).eq("session_id", sessR.data.id).order("recorded_at", { ascending: false })).data ?? []
    : [];

  const summary = computeAttendanceMetrics(
    entries.map((e: { status: "present" | "absent" | "late" | "leave" }) => ({ status: e.status })),
    polR.data?.rules ?? { lateCountsAsPresent: true, excludeApprovedLeave: true }
  );

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      sections: Array.from(secMap.values()),
      session: sessR.data ?? null,
      roster: rosterR.data ?? [],
      entries,
      corrections,
      summary,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireAcademicsStaffApi(request, [
    "attendance.mark",
    "attendance.finalise",
    "attendance.correct",
  ]);
  if (!guard.ok) return guard.response;

  const parsed = AttendanceActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Check attendance register entries.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
  const db = asAcademicsClient(guard.routeCtx.supabase);
  const actor = guard.identity.profile!.id;
  const d = parsed.data;

  const canCorrect = guard.identity.memberships.some(
    (m) => m.schoolId === guard.schoolId && ["admin", "principal", "academic_coordinator"].includes(m.roleCode)
  );

  if (d.action === "open_session") {
    if (!canCorrect) {
      const ok = await isTeacherAuthorizedForSectionDate(admin, {
        schoolId: guard.schoolId, teacherProfileId: actor, sectionId: d.sectionId, onDate: d.sessionDate, subjectId: d.subjectId ?? null,
      });
      if (!ok) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "You are not assigned to mark this section.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }

    let existingQ = admin.from("attendance_sessions").select("*").eq("school_id", guard.schoolId).eq("section_id", d.sectionId).eq("session_date", d.sessionDate);
    existingQ = d.period ? existingQ.eq("period", d.period) : existingQ.is("period", null);
    const { data: existing } = await existingQ.maybeSingle();
    if (existing) {
      return privateJson({ success: true, requestId: guard.requestId, session: existing, existed: true }, 200, guard.requestId, guard.routeCtx);
    }
    const { data, error } = await admin.from("attendance_sessions").insert({
      school_id: guard.schoolId, section_id: d.sectionId, session_date: d.sessionDate,
      period: d.period ?? null, subject_id: d.subjectId ?? null, timetable_entry_id: d.timetableEntryId ?? null,
      attendance_mode: d.attendanceMode, state: "draft",
    }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, session: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "save_draft") {
    const { data: sess } = await admin.from("attendance_sessions").select("*").eq("school_id", guard.schoolId).eq("id", d.sessionId).maybeSingle();
    if (!sess) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Attendance register not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    if (sess.state !== "draft") return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "Finalised registers require a logged correction.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    if (!canCorrect) {
      const ok = await isTeacherAuthorizedForSectionDate(admin, {
        schoolId: guard.schoolId, teacherProfileId: actor, sectionId: sess.section_id, onDate: sess.session_date, subjectId: sess.subject_id,
      });
      if (!ok) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Not assigned to this class.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const rows = d.entries.map((e) => ({
      school_id: guard.schoolId, session_id: sess.id, enrolment_id: e.enrolmentId,
      status: e.status, marked_by: actor, reason: e.reason ?? null, updated_at: new Date().toISOString(),
    }));
    const { error } = await admin.from("attendance_entries").upsert(rows, { onConflict: "school_id,session_id,enrolment_id" });
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, savedCount: rows.length }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "finalise") {
    // Runs atomic authenticated RPC (checks assignment/substitute, completeness, idempotency, single absence alert!)
    const { data, error } = await db.rpc("academics_finalise_attendance", {
      p_school_id: guard.schoolId,
      p_session_id: d.sessionId,
      p_expected_version: d.expectedVersion ?? null,
      p_entries: d.entries,
    });
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  // correct finalised entry (atomic authenticated RPC + correction history + guardian alert!)
  const { data, error } = await db.rpc("academics_correct_attendance", {
    p_school_id: guard.schoolId,
    p_entry_id: d.entryId,
    p_new_status: d.newStatus,
    p_reason: d.reason,
  });
  if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
  return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
}
