import { NextRequest } from "next/server";
import { z } from "zod";
import { flattenFieldErrors, privateJson } from "@/lib/auth/admin-guard";
import { mapPgError, requireRegistryApi } from "@/lib/auth/registry-guard";
import { getSchoolTodayIso } from "@/lib/school";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import registryDomain from "../../../../../../../packages/domain/src/registry.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { parseDateOnlyStrict } = registryDomain;

const TransitionBatchSchema = z.object({
  dry_run: z.boolean().default(true),
  idempotency_key: z.string().trim().min(8).max(120).optional(),
  effective_from: z.string().trim().min(10),
  target_academic_year_id: z.string().uuid().optional().nullable(),
  reason: z.string().trim().min(3).max(240),
  decisions: z
    .array(
      z.object({
        student_id: z.string().uuid(),
        decision: z.enum(["promote", "retain", "transfer_out", "graduate", "withdraw"]),
        target_class_id: z.string().uuid().optional().nullable(),
        target_section_id: z.string().uuid().optional().nullable(),
        target_roll_no: z.number().int().positive().max(999).optional().nullable(),
      })
    )
    .min(1)
    .max(500),
});

/**
 * Bulk session transition preview & reviewed execution.
 * - `dry_run: true`: zero DB writes, returns conflicts & exceptions.
 * - `dry_run: false`: requires `records.write_registry` + TOTP MFA (AAL2).
 * Preserves ALL prior enrolment rows; never touches finance or grading automatically.
 */
export async function POST(request: NextRequest) {
  const raw = await request.json().catch(() => null);
  const parsed = TransitionBatchSchema.safeParse(raw);
  const wantsWrite = parsed.success && parsed.data.dry_run === false;

  const guard = await requireRegistryApi(request, ["records.write_registry"], {
    requireAal2: wantsWrite,
  });
  if (!guard.ok) return guard.response;

  if (!parsed.success) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Provide valid session transition decisions.",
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
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Effective date must be YYYY-MM-DD.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;
  const actorId = guard.identity.profile?.id ?? null;

  const sectionIds = Array.from(
    new Set(input.decisions.map((d) => d.target_section_id).filter((x): x is string => Boolean(x)))
  );
  const { data: sections } =
    sectionIds.length > 0
      ? await supabase.from("sections").select("id, class_id").eq("school_id", schoolId).in("id", sectionIds)
      : { data: [] };
  const sectionClassMap = new Map((sections ?? []).map((s) => [s.id, s.class_id]));

  const exceptions: Array<{ studentId: string; decision: string; reason: string }> = [];
  const planned: Array<{
    studentId: string;
    decision: string;
    priorEnrolmentId: string | null;
    targetClassId: string | null;
    targetSectionId: string | null;
    targetRollNo: number | null;
  }> = [];

  for (const dec of input.decisions) {
    const needsTarget = dec.decision === "promote" || dec.decision === "retain";
    if (needsTarget) {
      if (!input.target_academic_year_id || !dec.target_class_id || !dec.target_section_id) {
        exceptions.push({
          studentId: dec.student_id,
          decision: dec.decision,
          reason: "Missing target session, class, or section.",
        });
        continue;
      }
      if (sectionClassMap.get(dec.target_section_id) !== dec.target_class_id) {
        exceptions.push({
          studentId: dec.student_id,
          decision: dec.decision,
          reason: "Target section does not belong to target class.",
        });
        continue;
      }
    }

    const { data: prior } = await supabase
      .from("enrolments")
      .select("id, effective_from")
      .eq("school_id", schoolId)
      .eq("student_id", dec.student_id)
      .eq("status", "active")
      .maybeSingle();

    if (prior && effCheck.value < prior.effective_from) {
      exceptions.push({
        studentId: dec.student_id,
        decision: dec.decision,
        reason: `Effective date precedes prior enrolment start (${prior.effective_from}).`,
      });
      continue;
    }

    planned.push({
      studentId: dec.student_id,
      decision: dec.decision,
      priorEnrolmentId: prior?.id ?? null,
      targetClassId: dec.target_class_id ?? null,
      targetSectionId: dec.target_section_id ?? null,
      targetRollNo: dec.target_roll_no ?? null,
    });
  }

  if (input.dry_run) {
    return privateJson(
      {
        success: true,
        dryRun: true,
        requestId: guard.requestId,
        totalSubmitted: input.decisions.length,
        plannedCount: planned.length,
        exceptionCount: exceptions.length,
        planned,
        exceptions,
      },
      200,
      guard.requestId,
      guard.routeCtx
    );
  }

  // Real execution (requires AAL2, idempotent per student + batch key)
  const batchKey = input.idempotency_key || `trans:${effCheck.value}`;
  let applied = 0;
  let skipped = 0;
  const runExceptions = [...exceptions];

  const dt = new Date(`${effCheck.value}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() - 1);
  const priorEndDefault = dt.toISOString().slice(0, 10);

  for (const item of planned) {
    const idem = `${batchKey}:${item.studentId}:${item.decision}`;
    const { data: seen } = await supabase
      .from("student_events")
      .select("id")
      .eq("school_id", schoolId)
      .eq("idempotency_key", idem)
      .maybeSingle();
    if (seen) {
      skipped++;
      continue;
    }

    if (item.priorEnrolmentId) {
      const priorStatus =
        item.decision === "promote"
          ? "promoted"
          : item.decision === "retain"
          ? "retained"
          : item.decision === "withdraw"
          ? "withdrawn"
          : item.decision === "transfer_out"
          ? "transferred"
          : "promoted";

      const { data: pRow } = await supabase
        .from("enrolments")
        .select("effective_from")
        .eq("school_id", schoolId)
        .eq("id", item.priorEnrolmentId)
        .maybeSingle();
      const closeDate = pRow && effCheck.value > pRow.effective_from ? priorEndDefault : effCheck.value;

      const { error: closeErr } = await supabase
        .from("enrolments")
        .update({ status: priorStatus, effective_to: closeDate, exit_reason: input.reason })
        .eq("school_id", schoolId)
        .eq("id", item.priorEnrolmentId)
        .eq("status", "active");
      if (closeErr) {
        runExceptions.push({
          studentId: item.studentId,
          decision: item.decision,
          reason: "Could not close the student's current placement.",
        });
        continue;
      }
    }

    if ((item.decision === "promote" || item.decision === "retain") && input.target_academic_year_id && item.targetSectionId) {
      const { error: insErr } = await supabase.from("enrolments").insert({
        school_id: schoolId,
        student_id: item.studentId,
        academic_year_id: input.target_academic_year_id,
        class_id: item.targetClassId,
        section_id: item.targetSectionId,
        roll_no: item.targetRollNo,
        effective_from: effCheck.value,
        status: "active",
        source_enrolment_id: item.priorEnrolmentId,
      });
      if (insErr) {
        if (item.priorEnrolmentId) {
          await supabase
            .from("enrolments")
            .update({ status: "active", effective_to: null, exit_reason: null })
            .eq("school_id", schoolId)
            .eq("id", item.priorEnrolmentId);
        }
        const safeMsg =
          insErr.code === "23505"
            ? "That roll number is already taken in the chosen section."
            : insErr.code === "23P01"
            ? "Dates overlap with an existing placement for this student."
            : "Could not place the student in the chosen class and dates.";
        runExceptions.push({ studentId: item.studentId, decision: item.decision, reason: safeMsg });
        continue;
      }
    } else {
      const studentExitStatus =
        item.decision === "withdraw"
          ? "withdrawn"
          : item.decision === "transfer_out"
          ? "transferred"
          : "graduated";
      const { error: stErr } = await supabase
        .from("students")
        .update({
          status: studentExitStatus,
          leaving_date: effCheck.value || getSchoolTodayIso(),
          leaving_reason: input.reason,
        })
        .eq("school_id", schoolId)
        .eq("id", item.studentId);
      if (stErr) return mapPgError(stErr, guard.requestId, guard.routeCtx);
    }

    const evType =
      item.decision === "promote"
        ? "promoted"
        : item.decision === "retain"
        ? "retained"
        : item.decision === "withdraw"
        ? "withdrawn"
        : item.decision === "transfer_out"
        ? "transferred_out"
        : "graduated";

    await supabase.from("student_events").insert({
      school_id: schoolId,
      student_id: item.studentId,
      actor_profile_id: actorId,
      event_type: evType,
      effective_date: effCheck.value,
      reason: input.reason,
      redacted_diff: { decision: item.decision, targetYearId: input.target_academic_year_id ?? null },
      idempotency_key: idem,
    });
    applied++;
  }

  return privateJson(
    {
      success: true,
      dryRun: false,
      requestId: guard.requestId,
      totalSubmitted: input.decisions.length,
      appliedCount: applied,
      skippedIdempotentCount: skipped,
      exceptionCount: runExceptions.length,
      exceptions: runExceptions,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
