import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import {
  asAcademicsClient,
  mapAcademicsError,
  requireAcademicsStaffApi,
} from "@/server/academics/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const SetupActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_term"),
    academicYearId: z.string().uuid(),
    name: z.string().trim().min(2).max(80),
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.object({
    action: z.literal("upsert_policy"),
    kind: z.enum(["attendance", "grading", "promotion", "calendar"]),
    code: z.string().trim().min(2).max(40),
    label: z.string().trim().min(2).max(120),
    rules: z.record(z.string(), z.unknown()),
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  }),
  z.object({
    action: z.literal("approve_policy"),
    policyId: z.string().uuid(),
    status: z.enum(["approved", "archived"]).default("approved"),
  }),
  z.object({
    action: z.literal("create_room"),
    code: z.string().trim().min(1).max(24),
    name: z.string().trim().min(2).max(80),
    kind: z.enum(["classroom", "lab", "hall", "ground"]).default("classroom"),
    capacity: z.number().int().min(1).max(500),
    branchId: z.string().uuid().nullable().optional(),
  }),
  z.object({
    action: z.literal("create_period_slot"),
    academicYearId: z.string().uuid(),
    dayOfWeek: z.number().int().min(1).max(7),
    slotOrder: z.number().int().min(1).max(20),
    label: z.string().trim().min(1).max(40),
    kind: z.enum(["assembly", "period", "break", "lunch"]).default("period"),
    startsAt: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
    endsAt: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  }),
  z.object({
    action: z.literal("upsert_subject_offering"),
    academicYearId: z.string().uuid(),
    classId: z.string().uuid(),
    subjectId: z.string().uuid(),
    weeklyPeriods: z.number().int().min(0).max(40),
    requiresLab: z.boolean().default(false),
    isElective: z.boolean().default(false),
    electiveGroup: z.string().trim().max(40).nullable().optional(),
  }),
  z.object({
    action: z.literal("create_teaching_assignment"),
    academicYearId: z.string().uuid(),
    sectionId: z.string().uuid(),
    subjectId: z.string().uuid(),
    teacherProfileId: z.string().uuid(),
    validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    isClassMentor: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("end_teaching_assignment"),
    assignmentId: z.string().uuid(),
    validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.object({
    action: z.literal("set_teacher_availability"),
    academicYearId: z.string().uuid(),
    teacherProfileId: z.string().uuid().optional(),
    dayOfWeek: z.number().int().min(1).max(7),
    periodSlotId: z.string().uuid(),
    isAvailable: z.boolean(),
    reason: z.string().trim().max(160).optional(),
  }),
  z.object({
    action: z.literal("request_teacher_leave"),
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reason: z.string().trim().min(3).max(300),
  }),
  z.object({
    action: z.literal("decide_teacher_leave"),
    leaveId: z.string().uuid(),
    decision: z.enum(["approved", "rejected"]),
    note: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("publish_substitution"),
    timetableEntryId: z.string().uuid(),
    leaveRequestId: z.string().uuid().nullable().optional(),
    substituteProfileId: z.string().uuid(),
    substituteDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reason: z.string().trim().max(240).optional(),
  }),
]);

export async function GET(request: NextRequest) {
  const guard = await requireAcademicsStaffApi(request, [
    "settings.manage",
    "academics.timetable.manage",
    "academics.substitute.manage",
    "reports.management",
    "learning.manage",
    "attendance.read",
  ]);
  if (!guard.ok) return guard.response;

  const db = asAcademicsClient(guard.routeCtx.supabase);
  const yearId = request.nextUrl.searchParams.get("academicYearId");

  const [yearsR, termsR, classesR, subjectsR, policiesR, roomsR, slotsR, offersR, assignR, staffR, leavesR, subsR] =
    await Promise.all([
      db.from("academic_years").select("id, code, starts_on, ends_on, is_active").eq("school_id", guard.schoolId).order("starts_on", { ascending: false }),
      yearId
        ? db.from("terms").select("id, academic_year_id, name, starts_on, ends_on").eq("school_id", guard.schoolId).eq("academic_year_id", yearId).order("starts_on")
        : db.from("terms").select("id, academic_year_id, name, starts_on, ends_on").eq("school_id", guard.schoolId).order("starts_on"),
      db.from("classes").select("id, code, name, sort_order, sections(id, name, capacity)").eq("school_id", guard.schoolId).order("sort_order"),
      db.from("subjects").select("id, code, name").eq("school_id", guard.schoolId).order("name"),
      db.from("academic_policies").select("id, kind, code, label, rules, status, effective_from, effective_to, created_by, approved_by").eq("school_id", guard.schoolId).order("effective_from", { ascending: false }),
      db.from("rooms").select("id, code, name, kind, capacity, status").eq("school_id", guard.schoolId).order("code"),
      yearId
        ? db.from("period_slots").select("id, academic_year_id, day_of_week, slot_order, label, kind, starts_at, ends_at").eq("school_id", guard.schoolId).eq("academic_year_id", yearId).order("day_of_week").order("slot_order")
        : db.from("period_slots").select("id, academic_year_id, day_of_week, slot_order, label, kind, starts_at, ends_at").eq("school_id", guard.schoolId).order("day_of_week").order("slot_order"),
      db.from("subject_offerings").select("id, academic_year_id, class_id, subject_id, weekly_periods, requires_lab, is_elective, elective_group").eq("school_id", guard.schoolId),
      db.from("teaching_assignments").select("id, academic_year_id, section_id, subject_id, teacher_profile_id, valid_from, valid_to, is_class_mentor, status").eq("school_id", guard.schoolId),
      db.from("memberships").select("profile_id, roles!inner(code), profiles!inner(display_name)").eq("school_id", guard.schoolId).eq("status", "active").in("roles.code", ["teacher", "academic_coordinator", "principal"]),
      db.from("teacher_leave_requests").select("id, teacher_profile_id, starts_on, ends_on, reason, status, decision_note, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(50),
      db.from("substitutions").select("id, timetable_entry_id, leave_request_id, substitute_profile_id, substitute_date, status, reason").eq("school_id", guard.schoolId).order("substitute_date", { ascending: false }).limit(50),
    ]);

  // Deduplicate staff profiles
  const staffMap = new Map<string, { profileId: string; displayName: string; role: string }>();
  for (const row of (staffR.data ?? []) as Array<{ profile_id: string; roles?: { code?: string }; profiles?: { display_name?: string } }>) {
    if (!staffMap.has(row.profile_id)) {
      staffMap.set(row.profile_id, {
        profileId: row.profile_id,
        displayName: row.profiles?.display_name || "Staff Member",
        role: row.roles?.code || "teacher",
      });
    }
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      academicYears: yearsR.data ?? [],
      terms: termsR.data ?? [],
      classes: classesR.data ?? [],
      subjects: subjectsR.data ?? [],
      policies: policiesR.data ?? [],
      rooms: roomsR.data ?? [],
      periodSlots: slotsR.data ?? [],
      subjectOfferings: offersR.data ?? [],
      teachingAssignments: assignR.data ?? [],
      teachers: Array.from(staffMap.values()),
      teacherLeaves: leavesR.data ?? [],
      substitutions: subsR.data ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const raw = await request.json().catch(() => null);
  const parsed = SetupActionSchema.safeParse(raw);
  const isTeacherSelfAction = parsed.success && (parsed.data.action === "request_teacher_leave" || parsed.data.action === "set_teacher_availability");
  const isPolicyApprove = parsed.success && parsed.data.action === "approve_policy";

  const guard = await requireAcademicsStaffApi(
    request,
    isTeacherSelfAction
      ? ["attendance.mark", "learning.manage", "academics.timetable.manage", "settings.manage"]
      : isPolicyApprove
      ? ["results.publish", "reports.management", "settings.manage"]
      : ["settings.manage", "academics.timetable.manage", "academics.substitute.manage"],
    { requireAal2: isPolicyApprove }
  );
  if (!guard.ok) return guard.response;

  if (!parsed.success) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Review the academic setup fields and try again.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) {
    return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
  }
  const actor = guard.identity.profile!.id;
  const d = parsed.data;

  try {
    if (d.action === "create_term") {
      if (d.endsOn <= d.startsOn) {
        return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Term end date must follow start date.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
      }
      const { data, error } = await admin.from("terms").insert({
        school_id: guard.schoolId, academic_year_id: d.academicYearId, name: d.name, starts_on: d.startsOn, ends_on: d.endsOn,
      }).select("*").single();
      if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      return privateJson({ success: true, requestId: guard.requestId, term: data }, 201, guard.requestId, guard.routeCtx);
    }

    if (d.action === "upsert_policy") {
      const { data, error } = await admin.from("academic_policies").upsert({
        school_id: guard.schoolId, kind: d.kind, code: d.code, label: d.label, rules: d.rules,
        status: "draft", effective_from: d.effectiveFrom, effective_to: d.effectiveTo ?? null,
        created_by: actor, approved_by: null, approved_at: null, updated_at: new Date().toISOString(),
      }, { onConflict: "school_id,kind,code" }).select("*").single();
      if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      return privateJson({ success: true, requestId: guard.requestId, policy: data }, 200, guard.requestId, guard.routeCtx);
    }

    if (d.action === "approve_policy") {
      const { data: existing } = await admin.from("academic_policies").select("id, created_by").eq("school_id", guard.schoolId).eq("id", d.policyId).maybeSingle();
      if (!existing) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Policy not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
      if (d.status === "approved" && existing.created_by === actor) {
        return privateJson(errorEnvelope({ code: "SELF_APPROVAL_PROHIBITED", message: "A second authorised reviewer must approve this policy.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
      }
      const { data, error } = await admin.from("academic_policies").update({
        status: d.status, approved_by: d.status === "approved" ? actor : undefined, approved_at: d.status === "approved" ? new Date().toISOString() : undefined,
      }).eq("school_id", guard.schoolId).eq("id", d.policyId).select("*").single();
      if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      return privateJson({ success: true, requestId: guard.requestId, policy: data }, 200, guard.requestId, guard.routeCtx);
    }

    if (d.action === "create_room") {
      const { data, error } = await admin.from("rooms").insert({
        school_id: guard.schoolId, branch_id: d.branchId ?? null, code: d.code.toUpperCase(), name: d.name, kind: d.kind, capacity: d.capacity,
      }).select("*").single();
      if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      return privateJson({ success: true, requestId: guard.requestId, room: data }, 201, guard.requestId, guard.routeCtx);
    }

    if (d.action === "create_period_slot") {
      const { data, error } = await admin.from("period_slots").insert({
        school_id: guard.schoolId, academic_year_id: d.academicYearId, day_of_week: d.dayOfWeek,
        slot_order: d.slotOrder, label: d.label, kind: d.kind, starts_at: d.startsAt, ends_at: d.endsAt,
      }).select("*").single();
      if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      return privateJson({ success: true, requestId: guard.requestId, periodSlot: data }, 201, guard.requestId, guard.routeCtx);
    }

    if (d.action === "upsert_subject_offering") {
      const { data, error } = await admin.from("subject_offerings").upsert({
        school_id: guard.schoolId, academic_year_id: d.academicYearId, class_id: d.classId, subject_id: d.subjectId,
        weekly_periods: d.weeklyPeriods, requires_lab: d.requiresLab, is_elective: d.isElective, elective_group: d.electiveGroup ?? null,
      }, { onConflict: "school_id,academic_year_id,class_id,subject_id" }).select("*").single();
      if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      return privateJson({ success: true, requestId: guard.requestId, offering: data }, 200, guard.requestId, guard.routeCtx);
    }

    if (d.action === "create_teaching_assignment") {
      const { data, error } = await admin.from("teaching_assignments").insert({
        school_id: guard.schoolId, academic_year_id: d.academicYearId, section_id: d.sectionId, subject_id: d.subjectId,
        teacher_profile_id: d.teacherProfileId, valid_from: d.validFrom, valid_to: d.validTo ?? null, is_class_mentor: d.isClassMentor, status: "active",
      }).select("*").single();
      if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      return privateJson({ success: true, requestId: guard.requestId, assignment: data }, 201, guard.requestId, guard.routeCtx);
    }

    if (d.action === "end_teaching_assignment") {
      const { data, error } = await admin.from("teaching_assignments").update({
        valid_to: d.validTo, status: "ended",
      }).eq("school_id", guard.schoolId).eq("id", d.assignmentId).select("*").single();
      if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      return privateJson({ success: true, requestId: guard.requestId, assignment: data }, 200, guard.requestId, guard.routeCtx);
    }

    if (d.action === "set_teacher_availability") {
      const targetTeacher = d.teacherProfileId || actor;
      const { data, error } = await admin.from("teacher_availability").upsert({
        school_id: guard.schoolId, academic_year_id: d.academicYearId, teacher_profile_id: targetTeacher,
        day_of_week: d.dayOfWeek, period_slot_id: d.periodSlotId, is_available: d.isAvailable, reason: d.reason ?? null,
      }, { onConflict: "school_id,academic_year_id,teacher_profile_id,period_slot_id" }).select("*").single();
      if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      return privateJson({ success: true, requestId: guard.requestId, availability: data }, 200, guard.requestId, guard.routeCtx);
    }

    if (d.action === "request_teacher_leave") {
      const { data, error } = await admin.from("teacher_leave_requests").insert({
        school_id: guard.schoolId, teacher_profile_id: actor, starts_on: d.startsOn, ends_on: d.endsOn, reason: d.reason, status: "pending",
      }).select("*").single();
      if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      return privateJson({ success: true, requestId: guard.requestId, leave: data }, 201, guard.requestId, guard.routeCtx);
    }

    if (d.action === "decide_teacher_leave") {
      const { data: leave } = await admin.from("teacher_leave_requests").select("id, teacher_profile_id").eq("school_id", guard.schoolId).eq("id", d.leaveId).maybeSingle();
      if (!leave) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Leave request not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
      if (leave.teacher_profile_id === actor) {
        return privateJson(errorEnvelope({ code: "SELF_APPROVAL_PROHIBITED", message: "Another coordinator must decide your own leave request.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
      }
      const { data, error } = await admin.from("teacher_leave_requests").update({
        status: d.decision, reviewed_by: actor, decision_note: d.note ?? null, reviewed_at: new Date().toISOString(),
      }).eq("school_id", guard.schoolId).eq("id", d.leaveId).select("*").single();
      if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      return privateJson({ success: true, requestId: guard.requestId, leave: data }, 200, guard.requestId, guard.routeCtx);
    }

    // publish_substitution (blocks double-booking another active entry or published substitute on same date/slot!)
    const { data: entry } = await admin.from("timetable_entries").select("id, version_id, day_of_week, period_slot_id, section_id").eq("school_id", guard.schoolId).eq("id", d.timetableEntryId).maybeSingle();
    if (!entry) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Timetable period not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    const { data: clash } = await admin.from("timetable_entries").select("id").eq("school_id", guard.schoolId).eq("version_id", entry.version_id).eq("teacher_profile_id", d.substituteProfileId).eq("day_of_week", entry.day_of_week).eq("period_slot_id", entry.period_slot_id).eq("status", "active").limit(1);
    if (clash && clash.length > 0) {
      return privateJson(errorEnvelope({ code: "SUBSTITUTE_CLASH", message: "Selected substitute teacher already teaches another class during this period.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    }
    const { data, error } = await admin.from("substitutions").upsert({
      school_id: guard.schoolId, timetable_entry_id: d.timetableEntryId, leave_request_id: d.leaveRequestId ?? null,
      substitute_profile_id: d.substituteProfileId, substitute_date: d.substituteDate, status: "published",
      reason: d.reason ?? "Cover assigned", published_by: actor, published_at: new Date().toISOString(),
    }, { onConflict: "school_id,timetable_entry_id,substitute_date" }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, substitution: data }, 200, guard.requestId, guard.routeCtx);
  } catch (err) {
    const m = mapAcademicsError(err as { message?: string });
    return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
  }
}
