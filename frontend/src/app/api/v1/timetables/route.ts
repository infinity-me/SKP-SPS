import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../packages/contracts/src/index.js";
import academicsDomain from "../../../../../../packages/domain/src/academics.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import {
  asAcademicsClient,
  mapAcademicsError,
  requireAcademicsStaffApi,
} from "@/server/academics/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { detectTimetableConflicts, generateCandidateTimetable } = academicsDomain;

const TimetableActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_version"),
    academicYearId: z.string().uuid(),
    label: z.string().trim().min(2).max(100),
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  }),
  z.object({
    action: z.literal("add_entry"),
    versionId: z.string().uuid(),
    sectionId: z.string().uuid(),
    subjectId: z.string().uuid(),
    teacherProfileId: z.string().uuid(),
    roomId: z.string().uuid().nullable().optional(),
    dayOfWeek: z.number().int().min(1).max(7),
    periodSlotId: z.string().uuid(),
    isFixed: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("generate_draft"),
    versionId: z.string().uuid(),
    sectionIds: z.array(z.string().uuid()).min(1).max(50),
  }),
  z.object({
    action: z.literal("set_status"),
    versionId: z.string().uuid(),
    status: z.enum(["approved", "published"]),
  }),
  z.object({
    action: z.literal("cancel_entry"),
    entryId: z.string().uuid(),
    reason: z.string().trim().min(3).max(240),
  }),
]);

export async function GET(request: NextRequest) {
  const guard = await requireAcademicsStaffApi(request, [
    "academics.timetable.manage",
    "academics.substitute.manage",
    "reports.management",
    "attendance.read",
  ]);
  if (!guard.ok) return guard.response;

  const db = asAcademicsClient(guard.routeCtx.supabase);
  const versionId = request.nextUrl.searchParams.get("versionId");
  const { data: versions } = await db
    .from("timetable_versions")
    .select("id, academic_year_id, version_no, label, status, effective_from, effective_to, published_at, created_by, approved_by")
    .eq("school_id", guard.schoolId)
    .order("version_no", { ascending: false });

  const targetVersionId = versionId || versions?.[0]?.id || null;
  const { data: entries } = targetVersionId
    ? await db
        .from("timetable_entries")
        .select("id, version_id, section_id, subject_id, teacher_profile_id, room_id, day_of_week, period_slot_id, is_fixed, status, cancel_reason")
        .eq("school_id", guard.schoolId)
        .eq("version_id", targetVersionId)
    : { data: [] };

  const activeEntries = (entries ?? [])
    .filter((e: { status: string }) => e.status === "active")
    .map((e: { section_id: string; subject_id: string; teacher_profile_id: string; room_id: string | null; day_of_week: number; period_slot_id: string }) => ({
      sectionId: e.section_id,
      subjectId: e.subject_id,
      teacherProfileId: e.teacher_profile_id,
      roomId: e.room_id,
      dayOfWeek: e.day_of_week,
      periodSlotId: e.period_slot_id,
    }));
  const conflicts = detectTimetableConflicts(activeEntries);

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      versions: versions ?? [],
      selectedVersionId: targetVersionId,
      entries: entries ?? [],
      conflicts,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireAcademicsStaffApi(request, ["academics.timetable.manage"]);
  if (!guard.ok) return guard.response;

  const parsed = TimetableActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Check timetable inputs.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
  const actor = guard.identity.profile!.id;
  const d = parsed.data;

  if (d.action === "create_version") {
    const { data: latest } = await admin.from("timetable_versions").select("version_no").eq("school_id", guard.schoolId).eq("academic_year_id", d.academicYearId).order("version_no", { ascending: false }).limit(1);
    const nextNo = (latest?.[0]?.version_no ?? 0) + 1;
    const { data, error } = await admin.from("timetable_versions").insert({
      school_id: guard.schoolId, academic_year_id: d.academicYearId, version_no: nextNo, label: d.label,
      status: "draft", effective_from: d.effectiveFrom, effective_to: d.effectiveTo ?? null, created_by: actor,
    }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, version: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "add_entry") {
    const { data, error } = await admin.from("timetable_entries").insert({
      school_id: guard.schoolId, version_id: d.versionId, section_id: d.sectionId, subject_id: d.subjectId,
      teacher_profile_id: d.teacherProfileId, room_id: d.roomId ?? null, day_of_week: d.dayOfWeek,
      period_slot_id: d.periodSlotId, is_fixed: d.isFixed, status: "active",
    }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, entry: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "generate_draft") {
    const { data: ver } = await admin.from("timetable_versions").select("id, academic_year_id, status").eq("school_id", guard.schoolId).eq("id", d.versionId).maybeSingle();
    if (!ver || ver.status !== "draft") {
      return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "Only draft timetable versions can be auto-filled.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    }

    const [slotsR, roomsR, assignR, offersR, availR, existingR, secsR] = await Promise.all([
      admin.from("period_slots").select("id, day_of_week, slot_order, kind").eq("school_id", guard.schoolId).eq("academic_year_id", ver.academic_year_id).eq("kind", "period"),
      admin.from("rooms").select("id, kind, capacity").eq("school_id", guard.schoolId).eq("status", "active"),
      admin.from("teaching_assignments").select("section_id, subject_id, teacher_profile_id").eq("school_id", guard.schoolId).eq("academic_year_id", ver.academic_year_id).eq("status", "active").in("section_id", d.sectionIds),
      admin.from("subject_offerings").select("class_id, subject_id, weekly_periods, requires_lab").eq("school_id", guard.schoolId).eq("academic_year_id", ver.academic_year_id),
      admin.from("teacher_availability").select("teacher_profile_id, period_slot_id, is_available").eq("school_id", guard.schoolId).eq("academic_year_id", ver.academic_year_id).eq("is_available", false),
      admin.from("timetable_entries").select("section_id, subject_id, teacher_profile_id, room_id, day_of_week, period_slot_id").eq("school_id", guard.schoolId).eq("version_id", ver.id).eq("status", "active"),
      admin.from("sections").select("id, class_id").eq("school_id", guard.schoolId).in("id", d.sectionIds),
    ]);

    const secClass = new Map((secsR.data ?? []).map((s: { id: string; class_id: string }) => [s.id, s.class_id]));
    const offerMap = new Map<string, { weekly_periods: number; requires_lab: boolean }>();
    for (const o of (offersR.data ?? []) as Array<{ class_id: string; subject_id: string; weekly_periods: number; requires_lab: boolean }>) {
      offerMap.set(`${o.class_id}:${o.subject_id}`, { weekly_periods: o.weekly_periods, requires_lab: o.requires_lab });
    }

    const requirements = ((assignR.data ?? []) as Array<{ section_id: string; subject_id: string; teacher_profile_id: string }>).map((a) => {
      const off = offerMap.get(`${secClass.get(a.section_id)}:${a.subject_id}`);
      return {
        sectionId: a.section_id,
        subjectId: a.subject_id,
        teacherProfileId: a.teacher_profile_id,
        weeklyPeriods: off?.weekly_periods ?? 0,
        requiresLab: off?.requires_lab ?? false,
      };
    }).filter((r) => r.weeklyPeriods > 0);

    const fixedEntries = (existingR.data ?? []).map((e: { section_id: string; subject_id: string; teacher_profile_id: string; room_id: string | null; day_of_week: number; period_slot_id: string }) => ({
      sectionId: e.section_id, subjectId: e.subject_id, teacherProfileId: e.teacher_profile_id,
      roomId: e.room_id, dayOfWeek: e.day_of_week, periodSlotId: e.period_slot_id, isFixed: true,
    }));

    const unavailSet = new Set<string>(
      (availR.data ?? []).map((u: { teacher_profile_id: string; day_of_week?: number; period_slot_id: string }) => `${u.teacher_profile_id}:${u.period_slot_id}`)
    );

    const gen = generateCandidateTimetable({
      slots: (slotsR.data ?? []).map((s: { id: string; day_of_week: number; slot_order: number; kind: string }) => ({ periodSlotId: s.id, dayOfWeek: s.day_of_week, slotOrder: s.slot_order, kind: s.kind })),
      rooms: (roomsR.data ?? []).map((r: { id: string; kind: string; capacity: number }) => ({ id: r.id, kind: r.kind, capacity: r.capacity })),
      requirements,
      fixedEntries,
      unavailable: unavailSet,
    });

    if (!gen.valid) {
      return privateJson(
        { success: false, code: "TIMETABLE_UNSOLVABLE", message: "Some weekly requirements could not fit cleanly without conflict.", requestId: guard.requestId, unresolved: gen.unresolved },
        422,
        guard.requestId,
        guard.routeCtx
      );
    }

    const toInsert = gen.placed.filter((e) => !e.isFixed).map((e) => ({
      school_id: guard.schoolId, version_id: ver.id, section_id: e.sectionId, subject_id: e.subjectId,
      teacher_profile_id: e.teacherProfileId, room_id: e.roomId ?? null, day_of_week: e.dayOfWeek,
      period_slot_id: e.periodSlotId, is_fixed: false, status: "active",
    }));
    if (toInsert.length > 0) {
      const { error } = await admin.from("timetable_entries").insert(toInsert);
      if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    }
    return privateJson({ success: true, requestId: guard.requestId, placedCount: toInsert.length }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "set_status") {
    const { data: ver } = await admin.from("timetable_versions").select("id, academic_year_id, status").eq("school_id", guard.schoolId).eq("id", d.versionId).maybeSingle();
    if (!ver) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Timetable version not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);

    const { data: rows } = await admin.from("timetable_entries").select("section_id, subject_id, teacher_profile_id, room_id, day_of_week, period_slot_id").eq("school_id", guard.schoolId).eq("version_id", ver.id).eq("status", "active");
    const conflicts = detectTimetableConflicts(
      (rows ?? []).map((e: { section_id: string; subject_id: string; teacher_profile_id: string; room_id: string | null; day_of_week: number; period_slot_id: string }) => ({
        sectionId: e.section_id, subjectId: e.subject_id, teacherProfileId: e.teacher_profile_id,
        roomId: e.room_id, dayOfWeek: e.day_of_week, periodSlotId: e.period_slot_id,
      }))
    );
    if (conflicts.length > 0) {
      return privateJson({ success: false, code: "TIMETABLE_CONFLICTS", message: "Resolve all timetable clashes before approving or publishing.", requestId: guard.requestId, conflicts }, 409, guard.requestId, guard.routeCtx);
    }

    if (d.status === "published") {
      await admin.from("timetable_versions").update({ status: "superseded" }).eq("school_id", guard.schoolId).eq("academic_year_id", ver.academic_year_id).eq("status", "published").neq("id", ver.id);
    }
    const { data, error } = await admin.from("timetable_versions").update({
      status: d.status,
      approved_by: actor,
      published_at: d.status === "published" ? new Date().toISOString() : undefined,
      updated_at: new Date().toISOString(),
    }).eq("school_id", guard.schoolId).eq("id", ver.id).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, version: data }, 200, guard.requestId, guard.routeCtx);
  }

  // cancel_entry
  const { data, error } = await admin.from("timetable_entries").update({
    status: "cancelled", cancel_reason: d.reason,
  }).eq("school_id", guard.schoolId).eq("id", d.entryId).select("*").single();
  if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
  return privateJson({ success: true, requestId: guard.requestId, entry: data }, 200, guard.requestId, guard.routeCtx);
}
