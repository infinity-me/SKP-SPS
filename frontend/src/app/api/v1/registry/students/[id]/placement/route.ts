import { NextRequest } from "next/server";
import { z } from "zod";
import { flattenFieldErrors, privateJson } from "@/lib/auth/admin-guard";
import { mapPgError, nonDisclosingNotFound, requireRegistryApi } from "@/lib/auth/registry-guard";
import contracts from "../../../../../../../../../packages/contracts/src/index.js";
import registryDomain from "../../../../../../../../../packages/domain/src/registry.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { parseDateOnlyStrict } = registryDomain;

const PlacementSchema = z.object({
  academic_year_id: z.string().uuid(),
  class_id: z.string().uuid(),
  section_id: z.string().uuid(),
  roll_no: z.number().int().positive().max(999).optional().nullable(),
  effective_from: z.string().trim().min(10),
  reason: z.string().trim().min(3).max(240),
  expected_enrolment_version: z.number().int().positive().optional(),
});

/**
 * Midyear section / roll change preserving prior roster history.
 * Supports same-day transfers cleanly: closes prior active enrolment (`status='transferred'`,
 * `effective_to = effective_from` or prior day) and opens a new active enrolment linked via `source_enrolment_id`.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: studentId } = await context.params;
  const guard = await requireRegistryApi(request, ["records.write_registry"]);
  if (!guard.ok) return guard.response;

  const parsed = PlacementSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Please provide valid placement details.",
        fieldErrors: flattenFieldErrors(parsed.error.flatten().fieldErrors),
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const input = parsed.data;
  const effCheck = parseDateOnlyStrict(input.effective_from);
  if (!effCheck.ok || !effCheck.value) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Effective date must be YYYY-MM-DD.",
        fieldErrors: { effective_from: "Use YYYY-MM-DD." },
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;

  const { data: student } = await supabase
    .from("students")
    .select("id, status")
    .eq("school_id", schoolId)
    .eq("id", studentId)
    .maybeSingle();

  if (!student) return nonDisclosingNotFound(guard.requestId, guard.routeCtx);

  const { data: currentEnrolment } = await supabase
    .from("enrolments")
    .select("id, academic_year_id, class_id, section_id, roll_no, effective_from, version")
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .eq("status", "active")
    .maybeSingle();

  if (
    currentEnrolment &&
    input.expected_enrolment_version !== undefined &&
    currentEnrolment.version !== input.expected_enrolment_version
  ) {
    return privateJson(
      errorEnvelope({
        code: "VERSION_CONFLICT",
        message: "Placement was modified concurrently. Reload and retry.",
        requestId: guard.requestId,
      }),
      409,
      guard.requestId,
      guard.routeCtx
    );
  }

  // Validate section belongs to class before mutating prior placement
  const { data: sectionRow } = await supabase
    .from("sections")
    .select("id, class_id")
    .eq("school_id", schoolId)
    .eq("id", input.section_id)
    .maybeSingle();
  if (!sectionRow || sectionRow.class_id !== input.class_id) {
    return privateJson(
      errorEnvelope({
        code: "SECTION_CLASS_MISMATCH",
        message: "Selected section does not belong to selected class.",
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  // Pre-check roll collision in target section/year
  if (input.roll_no) {
    const { data: rollHit } = await supabase
      .from("enrolments")
      .select("id, student_id")
      .eq("school_id", schoolId)
      .eq("academic_year_id", input.academic_year_id)
      .eq("section_id", input.section_id)
      .eq("roll_no", input.roll_no)
      .eq("status", "active")
      .maybeSingle();
    if (rollHit && rollHit.student_id !== studentId) {
      return privateJson(
        errorEnvelope({
          code: "ROLL_CONFLICT",
          message: `Roll number ${input.roll_no} is already occupied in the target section.`,
          fieldErrors: { roll_no: `Roll ${input.roll_no} is occupied.` },
          requestId: guard.requestId,
        }),
        409,
        guard.requestId,
        guard.routeCtx
      );
    }
  }

  // Close prior active placement (day before transfer if effective_from > prior effective_from;
  // same-day transfers preserve exact effective_from boundary via status='transferred').
  let priorEndDate = effCheck.value;
  if (currentEnrolment) {
    if (effCheck.value < currentEnrolment.effective_from) {
      return privateJson(
        errorEnvelope({
          code: "INVALID_TRANSFER_DATE",
          message: `New effective date (${effCheck.value}) cannot precede current placement start (${currentEnrolment.effective_from}).`,
          requestId: guard.requestId,
        }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }
    if (effCheck.value > currentEnrolment.effective_from) {
      const dt = new Date(`${effCheck.value}T00:00:00Z`);
      dt.setUTCDate(dt.getUTCDate() - 1);
      priorEndDate = dt.toISOString().slice(0, 10);
    }

    const { error: closeErr } = await supabase
      .from("enrolments")
      .update({
        status: "transferred",
        effective_to: priorEndDate,
        exit_reason: input.reason,
      })
      .eq("school_id", schoolId)
      .eq("id", currentEnrolment.id)
      .eq("status", "active");
    if (closeErr) return mapPgError(closeErr, guard.requestId, guard.routeCtx);
  }

  const { data: created, error: createErr } = await supabase
    .from("enrolments")
    .insert({
      school_id: schoolId,
      student_id: studentId,
      academic_year_id: input.academic_year_id,
      class_id: input.class_id,
      section_id: input.section_id,
      roll_no: input.roll_no ?? null,
      effective_from: effCheck.value,
      status: "active",
      source_enrolment_id: currentEnrolment?.id ?? null,
    })
    .select("id, academic_year_id, class_id, section_id, roll_no, effective_from, effective_to, status, source_enrolment_id, version")
    .single();

  if (createErr || !created) {
    // Attempt best-effort restore of prior active placement on conflict (e.g. race on roll_no!)
    if (currentEnrolment) {
      await supabase
        .from("enrolments")
        .update({ status: "active", effective_to: null, exit_reason: null })
        .eq("school_id", schoolId)
        .eq("id", currentEnrolment.id);
    }
    return mapPgError(createErr, guard.requestId, guard.routeCtx);
  }

  const onlyRollChanged =
    currentEnrolment &&
    currentEnrolment.section_id === input.section_id &&
    currentEnrolment.academic_year_id === input.academic_year_id;

  await supabase.from("student_events").insert({
    school_id: schoolId,
    student_id: studentId,
    actor_profile_id: guard.identity.profile?.id ?? null,
    event_type: onlyRollChanged ? "roll_changed" : "section_changed",
    effective_date: effCheck.value,
    reason: input.reason,
    redacted_diff: {
      priorEnrolmentId: currentEnrolment?.id ?? null,
      newEnrolmentId: created.id,
      priorSectionId: currentEnrolment?.section_id ?? null,
      newSectionId: created.section_id,
    },
  });

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      previousEnrolmentId: currentEnrolment?.id ?? null,
      enrolment: created,
    },
    201,
    guard.requestId,
    guard.routeCtx
  );
}
