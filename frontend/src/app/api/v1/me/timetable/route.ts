import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import {
  asAcademicsClient,
  requireFamilyApi,
  resolveScopedStudent,
} from "@/server/academics/db";
import { getSchoolTodayIso } from "@/lib/school";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

/**
 * Published timetable for the signed-in teacher OR own student OR permitted linked child.
 * Includes active published substitution covers when querying a teacher or section!
 */
export async function GET(request: NextRequest) {
  const ctx = await requireFamilyApi(request);
  if (!ctx.ok) return ctx.response;

  const db = asAcademicsClient(ctx.routeCtx.supabase);
  const mode = request.nextUrl.searchParams.get("scope");
  const studentId = request.nextUrl.searchParams.get("studentId");
  const onDate = request.nextUrl.searchParams.get("date") || getSchoolTodayIso();

  if (mode === "teacher") {
    const membership = ctx.identity.memberships.find((m) =>
      ["teacher", "academic_coordinator", "principal", "admin"].includes(m.roleCode)
    );
    if (!membership) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Staff timetable access required.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    }

    const { data: pubVer } = await db
      .from("timetable_versions")
      .select("id, label, effective_from")
      .eq("school_id", membership.schoolId)
      .eq("status", "published")
      .order("effective_from", { ascending: false })
      .limit(1)
      .maybeSingle();

    const [entriesR, subsR] = await Promise.all([
      pubVer
        ? db
            .from("timetable_entries")
            .select("id, day_of_week, status, cancel_reason, sections(name, classes(name)), subjects(name, code), rooms(code, name), period_slots(label, starts_at, ends_at, slot_order)")
            .eq("school_id", membership.schoolId)
            .eq("version_id", pubVer.id)
            .eq("teacher_profile_id", ctx.profileId)
        : Promise.resolve({ data: [] }),
      db
        .from("substitutions")
        .select("id, substitute_date, reason, timetable_entries(id, day_of_week, sections(name, classes(name)), subjects(name, code), rooms(code, name), period_slots(label, starts_at, ends_at, slot_order))")
        .eq("school_id", membership.schoolId)
        .eq("substitute_profile_id", ctx.profileId)
        .eq("substitute_date", onDate)
        .eq("status", "published"),
    ]);

    return privateJson(
      {
        success: true,
        requestId: ctx.requestId,
        version: pubVer ?? null,
        entries: entriesR.data ?? [],
        substitutions: subsR.data ?? [],
      },
      200,
      ctx.requestId,
      ctx.routeCtx
    );
  }

  // Family / Student timetable
  const scoped = resolveScopedStudent(ctx, studentId, "academic");
  if (!scoped) {
    return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "No active student timetable access.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
  }

  const { data: enrol } = await db
    .from("enrolments")
    .select("section_id, academic_year_id")
    .eq("school_id", scoped.schoolId)
    .eq("student_id", scoped.studentId)
    .eq("status", "active")
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!enrol) {
    return privateJson({ success: true, requestId: ctx.requestId, studentId: scoped.studentId, version: null, entries: [] }, 200, ctx.requestId, ctx.routeCtx);
  }

  const { data: pubVer } = await db
    .from("timetable_versions")
    .select("id, label, effective_from")
    .eq("school_id", scoped.schoolId)
    .eq("academic_year_id", enrol.academic_year_id)
    .eq("status", "published")
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: entries } = pubVer
    ? await db
        .from("timetable_entries")
        .select("id, day_of_week, status, cancel_reason, subjects(name, code), rooms(code, name), period_slots(label, starts_at, ends_at, slot_order), profiles:teacher_profile_id(display_name)")
        .eq("school_id", scoped.schoolId)
        .eq("version_id", pubVer.id)
        .eq("section_id", enrol.section_id)
    : { data: [] };

  return privateJson(
    {
      success: true,
      requestId: ctx.requestId,
      studentId: scoped.studentId,
      version: pubVer ?? null,
      entries: entries ?? [],
    },
    200,
    ctx.requestId,
    ctx.routeCtx
  );
}
