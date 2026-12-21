import { NextRequest } from "next/server";
import { z } from "zod";
import { flattenFieldErrors, privateJson } from "@/lib/auth/admin-guard";
import { hasSchoolCapability } from "@/lib/auth/identity";
import { mapPgError, nonDisclosingNotFound, requireRegistryApi } from "@/lib/auth/registry-guard";
import { getSchoolTodayIso } from "@/lib/school";
import contracts from "../../../../../../../../packages/contracts/src/index.js";
import registryDomain from "../../../../../../../../packages/domain/src/registry.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { canTransitionStudentStatus, parseDateOnlyStrict, preserveStringIdentifier } = registryDomain;

const UuidSchema = z.string().uuid();

const UpdateStudentSchema = z.object({
  version: z.number().int().positive(),
  reason: z.string().trim().min(3, "Provide a brief reason for this correction or lifecycle action.").max(240),
  full_name: z.string().trim().min(1).max(140).optional(),
  sr_no: z.string().trim().max(40).optional().nullable(),
  dob: z.string().trim().optional().nullable(),
  gender: z.enum(["male", "female", "other", "prefer_not_to_say"]).optional().nullable(),
  previous_school: z.string().trim().max(160).optional().nullable(),
  status: z.enum(["active", "withdrawn", "transferred", "graduated", "archived"]).optional(),
  leaving_date: z.string().trim().optional().nullable(),
  leaving_reason: z.string().trim().max(240).optional().nullable(),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireRegistryApi(request, [
    "students.read",
    "records.read_all",
    "records.write_registry",
    "guardians.verify",
  ]);
  if (!guard.ok) return guard.response;

  if (!UuidSchema.safeParse(id).success) {
    return nonDisclosingNotFound(guard.requestId, guard.routeCtx);
  }

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;

  const canVerify = hasSchoolCapability(guard.identity, schoolId, "guardians.verify");
  const canWrite = hasSchoolCapability(guard.identity, schoolId, "records.write_registry");

  const { data: student, error } = await supabase
    .from("students")
    .select(
      "id, school_id, branch_id, profile_id, admission_no, sr_no, full_name, dob, gender, admission_date, admission_source, leaving_date, leaving_reason, previous_school, address_json, contacts_json, external_refs, status, merged_into_student_id, created_at, updated_at, version"
    )
    .eq("school_id", schoolId)
    .eq("id", id)
    .maybeSingle();

  if (error || !student) {
    return nonDisclosingNotFound(guard.requestId, guard.routeCtx);
  }

  const [enrolmentsRes, linksRes, docsRes, eventsRes, crosswalksRes] = await Promise.all([
    supabase
      .from("enrolments")
      .select("id, academic_year_id, class_id, section_id, roll_no, effective_from, effective_to, status, exit_reason, source_enrolment_id, version")
      .eq("school_id", schoolId)
      .eq("student_id", student.id)
      .order("effective_from", { ascending: false }),
    canVerify || canWrite
      ? supabase
          .from("guardian_student_links")
          .select("id, guardian_id, relationship, scopes, starts_at, ends_at, revoked_at, revoke_reason, verified_by, notes_private, version")
          .eq("school_id", schoolId)
          .eq("student_id", student.id)
          .order("starts_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    supabase
      .from("student_documents")
      .select("id, doc_type, file_name, mime_type, byte_size, sha256_hex, scan_status, created_at, archived_at")
      .eq("school_id", schoolId)
      .eq("student_id", student.id)
      .is("archived_at", null)
      .order("created_at", { ascending: false }),
    canWrite || hasSchoolCapability(guard.identity, schoolId, "records.read_all")
      ? supabase
          .from("student_events")
          .select("id, event_type, reason, effective_date, redacted_diff, occurred_at")
          .eq("school_id", schoolId)
          .eq("student_id", student.id)
          .order("occurred_at", { ascending: false })
          .limit(50)
      : Promise.resolve({ data: [] }),
    canWrite
      ? supabase
          .from("source_crosswalks")
          .select("id, source_system, source_entity, source_session, source_id, field_provenance, created_at")
          .eq("school_id", schoolId)
          .eq("target_table", "students")
          .eq("target_id", student.id)
      : Promise.resolve({ data: [] }),
  ]);

  const guardianIds = Array.from(new Set((linksRes.data ?? []).map((l) => l.guardian_id)));
  const guardianRes =
    guardianIds.length > 0 && (canVerify || canWrite)
      ? await supabase
          .from("guardians")
          .select("id, full_name, relationship_hint, phone_candidate, email_candidate, verification_status, custody_restrictions, verified_at")
          .eq("school_id", schoolId)
          .in("id", guardianIds)
      : { data: [] };

  const guardianMap = new Map((guardianRes.data ?? []).map((g) => [g.id, g]));

  // Redact private contact details for teachers lacking registry write/verify privileges
  const allowFullContacts = canWrite || canVerify;

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      student: {
        ...student,
        address_json: allowFullContacts ? student.address_json : null,
        contacts_json: allowFullContacts ? student.contacts_json : {},
      },
      enrolments: enrolmentsRes.data ?? [],
      guardianLinks: (linksRes.data ?? []).map((l) => ({
        ...l,
        guardian: guardianMap.get(l.guardian_id) ?? null,
      })),
      documents: docsRes.data ?? [],
      timeline: eventsRes.data ?? [],
      crosswalks: crosswalksRes.data ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireRegistryApi(request, [
    "records.write_registry",
    "students.update",
    "students.archive",
  ]);
  if (!guard.ok) return guard.response;

  if (!UuidSchema.safeParse(id).success) {
    return nonDisclosingNotFound(guard.requestId, guard.routeCtx);
  }

  const parsed = UpdateStudentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Please review the correction fields.",
        fieldErrors: flattenFieldErrors(parsed.error.flatten().fieldErrors),
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const input = parsed.data;
  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;

  const { data: current } = await supabase
    .from("students")
    .select("id, status, version, admission_date")
    .eq("school_id", schoolId)
    .eq("id", id)
    .maybeSingle();

  if (!current) {
    return nonDisclosingNotFound(guard.requestId, guard.routeCtx);
  }

  if (current.version !== input.version) {
    return privateJson(
      errorEnvelope({
        code: "VERSION_CONFLICT",
        message: "This student record was updated by another user. Reload and retry your edit.",
        requestId: guard.requestId,
      }),
      409,
      guard.requestId,
      guard.routeCtx
    );
  }

  const isStatusChange = Boolean(input.status && input.status !== current.status);
  if (isStatusChange && input.status) {
    if (!canTransitionStudentStatus(current.status, input.status)) {
      return privateJson(
        errorEnvelope({
          code: "INVALID_LIFECYCLE_TRANSITION",
          message: `Cannot transition student status from "${current.status}" to "${input.status}".`,
          requestId: guard.requestId,
        }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }
    if (input.status !== "active" && guard.identity.mfa.currentLevel !== "aal2") {
      return privateJson(
        errorEnvelope({
          code: "MFA_AAL2_REQUIRED",
          message: "Two-factor verification (AAL2) is required to withdraw, transfer, graduate, or archive a student.",
          requestId: guard.requestId,
        }),
        403,
        guard.requestId,
        guard.routeCtx
      );
    }
  }

  const patch: {
    full_name?: string;
    sr_no?: string | null;
    gender?: string | null;
    previous_school?: string | null;
    dob?: string | null;
    status?: string;
    leaving_date?: string | null;
    leaving_reason?: string | null;
  } = {};
  if (input.full_name !== undefined) patch.full_name = input.full_name;
  if (input.sr_no !== undefined) patch.sr_no = input.sr_no ? preserveStringIdentifier(input.sr_no) : null;
  if (input.gender !== undefined) patch.gender = input.gender;
  if (input.previous_school !== undefined) patch.previous_school = input.previous_school;
  if (input.dob !== undefined) {
    const dc = parseDateOnlyStrict(input.dob);
    if (!dc.ok) {
      return privateJson(
        errorEnvelope({ code: "VALIDATION_FAILED", message: dc.reason, fieldErrors: { dob: dc.reason }, requestId: guard.requestId }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }
    patch.dob = dc.value;
  }
  if (isStatusChange && input.status) {
    patch.status = input.status;
    if (input.status === "withdrawn" || input.status === "transferred" || input.status === "graduated") {
      patch.leaving_date = input.leaving_date || getSchoolTodayIso();
      patch.leaving_reason = input.leaving_reason || input.reason;
    } else if (input.status === "active") {
      patch.leaving_date = null;
      patch.leaving_reason = null;
    } else if (input.status === "archived") {
      patch.leaving_reason = input.leaving_reason || input.reason;
    }
  }

  const { data: updated, error: upErr } = await supabase
    .from("students")
    .update(patch)
    .eq("school_id", schoolId)
    .eq("id", id)
    .eq("version", input.version)
    .select("id, admission_no, sr_no, full_name, dob, gender, status, leaving_date, leaving_reason, version")
    .maybeSingle();

  if (upErr) {
    return mapPgError(upErr, guard.requestId, guard.routeCtx);
  }
  if (!updated) {
    return privateJson(
      errorEnvelope({
        code: "VERSION_CONFLICT",
        message: "Concurrent modification detected. Reload and retry.",
        requestId: guard.requestId,
      }),
      409,
      guard.requestId,
      guard.routeCtx
    );
  }

  // Close active enrolment on exit status (never delete history!)
  if (isStatusChange && input.status && ["withdrawn", "transferred", "graduated"].includes(input.status)) {
    const exitDate = (patch.leaving_date as string) || getSchoolTodayIso();
    await supabase
      .from("enrolments")
      .update({
        status: input.status === "graduated" ? "promoted" : input.status,
        effective_to: exitDate,
        exit_reason: input.reason,
      })
      .eq("school_id", schoolId)
      .eq("student_id", id)
      .eq("status", "active");
  }

  const eventType = isStatusChange
    ? input.status === "transferred"
      ? "transferred_out"
      : input.status === "active"
      ? "re_entered"
      : input.status || "corrected"
    : "corrected";

  await supabase.from("student_events").insert({
    school_id: schoolId,
    student_id: id,
    actor_profile_id: guard.identity.profile?.id ?? null,
    event_type: eventType,
    effective_date: isStatusChange ? ((patch.leaving_date as string | null) ?? getSchoolTodayIso()) : null,
    reason: input.reason,
    redacted_diff: { changedFields: Object.keys(patch).sort() },
  });

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      student: updated,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
