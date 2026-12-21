import { NextRequest } from "next/server";
import { z } from "zod";
import { flattenFieldErrors, privateJson } from "@/lib/auth/admin-guard";
import { mapPgError, requireRegistryApi } from "@/lib/auth/registry-guard";
import { getSchoolTodayIso } from "@/lib/school";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import registryDomain from "../../../../../../../packages/domain/src/registry.js";
import type { Json } from "../../../../../../../packages/database-types/src/index";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { normalizePhoneCandidate, parseDateOnlyStrict, preserveStringIdentifier } = registryDomain;

const EnrolStudentSchema = z.object({
  admission_no: z.string().trim().min(1, "Admission number is required.").max(40),
  sr_no: z.string().trim().max(40).optional().nullable(),
  full_name: z.string().trim().min(1, "Full student name is required.").max(140),
  dob: z.string().trim().optional().nullable(),
  gender: z.enum(["male", "female", "other", "prefer_not_to_say"]).optional().nullable(),
  admission_date: z.string().trim().optional().nullable(),
  admission_source: z.enum(["direct", "application", "transfer_in"]).default("direct"),
  previous_school: z.string().trim().max(160).optional().nullable(),
  branch_id: z.string().uuid().optional().nullable(),
  academic_year_id: z.string().uuid(),
  class_id: z.string().uuid(),
  section_id: z.string().uuid(),
  roll_no: z.number().int().positive().max(999).optional().nullable(),
  effective_from: z.string().trim().optional(),
  phone_candidate: z.string().trim().max(24).optional().nullable(),
  email_candidate: z.string().trim().email().max(160).optional().nullable().or(z.literal("")),
  address_line: z.string().trim().max(280).optional().nullable(),
  city: z.string().trim().max(80).optional().nullable(),
  state: z.string().trim().max(80).optional().nullable(),
  pin_code: z.string().trim().max(12).optional().nullable(),
  father_name_candidate: z.string().trim().max(120).optional().nullable(),
  mother_name_candidate: z.string().trim().max(120).optional().nullable(),
  guardian_phone_candidate: z.string().trim().max(24).optional().nullable(),
  idempotency_key: z.string().trim().min(8).max(128).optional(),
});

/**
 * Paginated, RLS-scoped student directory list.
 * Supports safe opaque filter params (`status`, `academicYearId`, `classId`, `sectionId`, `sort`, `page`, `pageSize`).
 * PII search query can also be sent via `X-Registry-Search` header to keep names/phone out of URL logs!
 */
export async function GET(request: NextRequest) {
  const guard = await requireRegistryApi(request, [
    "students.read",
    "records.read_all",
    "records.write_registry",
    "guardians.verify",
  ]);
  if (!guard.ok) return guard.response;

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;
  const sp = request.nextUrl.searchParams;

  const page = Math.max(1, Number.parseInt(sp.get("page") || "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(sp.get("pageSize") || "25", 10) || 25));
  const statusFilter = sp.get("status")?.trim() || "";
  const yearId = sp.get("academicYearId")?.trim() || "";
  const classId = sp.get("classId")?.trim() || "";
  const sectionId = sp.get("sectionId")?.trim() || "";
  const sort = sp.get("sort") === "admission_no" ? "admission_no" : "full_name";
  const dir = sp.get("dir") === "desc" ? false : true;
  const rawSearchHeader = request.headers.get("x-registry-search")?.trim() || "";
  let searchHeader = rawSearchHeader;
  if (rawSearchHeader) {
    try {
      searchHeader = decodeURIComponent(rawSearchHeader);
    } catch {
      searchHeader = rawSearchHeader;
    }
  }
  const q = (searchHeader || sp.get("q")?.trim() || "").slice(0, 80);

  let query = supabase
    .from("students")
    .select("id, admission_no, sr_no, full_name, dob, gender, status, admission_date, version, merged_into_student_id", {
      count: "exact",
    })
    .eq("school_id", schoolId)
    .is("merged_into_student_id", null);

  if (statusFilter && ["active", "withdrawn", "transferred", "graduated", "archived"].includes(statusFilter)) {
    query = query.eq("status", statusFilter);
  }
  if (q) {
    const escaped = q.replace(/[%_,()]/g, "");
    if (escaped) {
      query = query.or(`full_name.ilike.%${escaped}%,admission_no.ilike.%${escaped}%,sr_no.ilike.%${escaped}%`);
    }
  }

  // If class/section/year filter is active, filter candidate student IDs via enrolments first
  let enrolmentFilteredIds: string[] | null = null;
  if (yearId || classId || sectionId) {
    let enq = supabase
      .from("enrolments")
      .select("student_id")
      .eq("school_id", schoolId)
      .eq("status", "active");
    if (yearId) enq = enq.eq("academic_year_id", yearId);
    if (classId) enq = enq.eq("class_id", classId);
    if (sectionId) enq = enq.eq("section_id", sectionId);
    const { data: enRows, error: enErr } = await enq;
    if (enErr) {
      return mapPgError(enErr, guard.requestId, guard.routeCtx);
    }
    enrolmentFilteredIds = Array.from(new Set((enRows ?? []).map((r) => r.student_id)));
    if (enrolmentFilteredIds.length === 0) {
      return privateJson(
        {
          success: true,
          requestId: guard.requestId,
          items: [],
          page,
          pageSize,
          totalCount: 0,
          totalPages: 0,
        },
        200,
        guard.requestId,
        guard.routeCtx
      );
    }
    query = query.in("id", enrolmentFilteredIds);
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const { data: students, count, error } = await query
    .order(sort, { ascending: dir })
    .order("id", { ascending: true })
    .range(from, to);

  if (error) {
    return mapPgError(error, guard.requestId, guard.routeCtx);
  }

  const studentIds = (students ?? []).map((s) => s.id);
  const [enrolmentsRes, yearsRes, classesRes, sectionsRes] = await Promise.all([
    studentIds.length > 0
      ? supabase
          .from("enrolments")
          .select("id, student_id, academic_year_id, class_id, section_id, roll_no, effective_from, status")
          .eq("school_id", schoolId)
          .eq("status", "active")
          .in("student_id", studentIds)
      : Promise.resolve({ data: [] }),
    supabase.from("academic_years").select("id, code").eq("school_id", schoolId),
    supabase.from("classes").select("id, name").eq("school_id", schoolId),
    supabase.from("sections").select("id, name").eq("school_id", schoolId),
  ]);

  const yearMap = new Map((yearsRes.data ?? []).map((y) => [y.id, y.code]));
  const classMap = new Map((classesRes.data ?? []).map((c) => [c.id, c.name]));
  const sectionMap = new Map((sectionsRes.data ?? []).map((s) => [s.id, s.name]));
  type EnrolRow = {
    id: string;
    student_id: string;
    academic_year_id: string;
    class_id: string | null;
    section_id: string;
    roll_no: number | null;
    effective_from: string;
    status: string;
  };
  const enrolByStudent = new Map<string, EnrolRow>();
  for (const en of (enrolmentsRes.data ?? []) as EnrolRow[]) {
    if (!enrolByStudent.has(en.student_id)) enrolByStudent.set(en.student_id, en);
  }

  const items = (students ?? []).map((s) => {
    const en = enrolByStudent.get(s.id) ?? null;
    return {
      id: s.id,
      admission_no: s.admission_no,
      sr_no: s.sr_no,
      full_name: s.full_name,
      dob: s.dob,
      gender: s.gender,
      status: s.status,
      admission_date: s.admission_date,
      version: s.version,
      current_enrolment: en
        ? {
            id: en.id,
            academic_year_id: en.academic_year_id,
            academic_year_code: yearMap.get(en.academic_year_id) ?? null,
            class_id: en.class_id,
            class_name: en.class_id ? classMap.get(en.class_id) ?? null : null,
            section_id: en.section_id,
            section_name: sectionMap.get(en.section_id) ?? null,
            roll_no: en.roll_no,
            effective_from: en.effective_from,
            status: en.status,
          }
        : null,
    };
  });

  const totalCount = count ?? 0;
  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      items,
      page,
      pageSize,
      totalCount,
      totalPages: Math.ceil(totalCount / pageSize),
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

/**
 * Direct student enrolment WITHOUT creating any Auth account or default password!
 * Supports idempotent retry via `idempotency_key` (or `Idempotency-Key` header).
 */
export async function POST(request: NextRequest) {
  const guard = await requireRegistryApi(request, ["records.write_registry", "students.create"]);
  if (!guard.ok) return guard.response;

  const rawBody = await request.json().catch(() => null);
  const parsed = EnrolStudentSchema.safeParse(rawBody);
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Please correct the highlighted student enrolment fields.",
        fieldErrors: flattenFieldErrors(parsed.error.flatten().fieldErrors),
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const input = parsed.data;
  const admNo = preserveStringIdentifier(input.admission_no);
  const dobCheck = parseDateOnlyStrict(input.dob);
  if (!dobCheck.ok) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: dobCheck.reason,
        fieldErrors: { dob: dobCheck.reason },
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const effectiveFrom = input.effective_from || getSchoolTodayIso();
  const effCheck = parseDateOnlyStrict(effectiveFrom);
  if (!effCheck.ok || !effCheck.value) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Effective placement date must be YYYY-MM-DD.",
        fieldErrors: { effective_from: "Use YYYY-MM-DD format." },
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const admDateCheck = parseDateOnlyStrict(input.admission_date || effCheck.value);
  if (!admDateCheck.ok) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: admDateCheck.reason,
        fieldErrors: { admission_date: admDateCheck.reason },
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;
  const idempotencyKey =
    request.headers.get("idempotency-key")?.trim() || input.idempotency_key || null;

  // Idempotent replay check: return existing student & enrolment without creating duplicates!
  if (idempotencyKey) {
    const { data: priorEvent } = await supabase
      .from("student_events")
      .select("student_id")
      .eq("school_id", schoolId)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();

    if (priorEvent?.student_id) {
      const { data: existingStudent } = await supabase
        .from("students")
        .select("id, admission_no, full_name, status, version")
        .eq("school_id", schoolId)
        .eq("id", priorEvent.student_id)
        .maybeSingle();
      const { data: existingEnrolment } = await supabase
        .from("enrolments")
        .select("id, academic_year_id, class_id, section_id, roll_no, effective_from, status")
        .eq("school_id", schoolId)
        .eq("student_id", priorEvent.student_id)
        .eq("status", "active")
        .maybeSingle();

      if (existingStudent) {
        return privateJson(
          {
            success: true,
            replayed: true,
            requestId: guard.requestId,
            student: existingStudent,
            enrolment: existingEnrolment ?? null,
          },
          200,
          guard.requestId,
          guard.routeCtx
        );
      }
    }
  }

  // Validate section belongs to class & school before inserting student row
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
        message: "The selected section does not belong to the selected class.",
        fieldErrors: { section_id: "Select a section under the chosen class." },
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  // Pre-check academic year range to fail before creating orphan student row
  const { data: yearRow } = await supabase
    .from("academic_years")
    .select("id, starts_on, ends_on")
    .eq("school_id", schoolId)
    .eq("id", input.academic_year_id)
    .maybeSingle();

  if (!yearRow) {
    return privateJson(
      errorEnvelope({
        code: "INVALID_SESSION",
        message: "Selected academic session was not found.",
        fieldErrors: { academic_year_id: "Select a valid academic session." },
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }
  if (effCheck.value < yearRow.starts_on || effCheck.value > yearRow.ends_on) {
    return privateJson(
      errorEnvelope({
        code: "DATE_OUTSIDE_SESSION",
        message: `Placement date must lie between ${yearRow.starts_on} and ${yearRow.ends_on}.`,
        fieldErrors: { effective_from: `Choose a date in ${yearRow.starts_on}..${yearRow.ends_on}.` },
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  // Pre-check occupied active roll slot for cleaner 409 error
  if (input.roll_no) {
    const { data: rollHit } = await supabase
      .from("enrolments")
      .select("id")
      .eq("school_id", schoolId)
      .eq("academic_year_id", input.academic_year_id)
      .eq("section_id", input.section_id)
      .eq("roll_no", input.roll_no)
      .eq("status", "active")
      .maybeSingle();
    if (rollHit) {
      return privateJson(
        errorEnvelope({
          code: "ROLL_CONFLICT",
          message: `Roll number ${input.roll_no} is already assigned in this section and session.`,
          fieldErrors: { roll_no: `Roll ${input.roll_no} is occupied.` },
          requestId: guard.requestId,
        }),
        409,
        guard.requestId,
        guard.routeCtx
      );
    }
  }

  const phoneNorm = normalizePhoneCandidate(input.phone_candidate);
  const guardPhoneNorm = normalizePhoneCandidate(input.guardian_phone_candidate);

  const addressJson: Json | null =
    input.address_line || input.city || input.state || input.pin_code
      ? {
          line: input.address_line || null,
          city: input.city || null,
          state: input.state || null,
          pinCode: input.pin_code || null,
        }
      : null;

  const contactsJson: Json = {
    phoneCandidate: phoneNorm.value,
    emailCandidate: input.email_candidate || null,
    fatherNameCandidate: input.father_name_candidate || null,
    motherNameCandidate: input.mother_name_candidate || null,
    guardianPhoneCandidate: guardPhoneNorm.value,
  };

  // Create permanent student record (profile_id = NULL -> NO Auth account!)
  const { data: student, error: stErr } = await supabase
    .from("students")
    .insert({
      school_id: schoolId,
      branch_id: input.branch_id || null,
      profile_id: null,
      admission_no: admNo,
      sr_no: input.sr_no ? preserveStringIdentifier(input.sr_no) : null,
      full_name: input.full_name,
      dob: dobCheck.value,
      gender: input.gender || null,
      admission_date: admDateCheck.value,
      admission_source: input.admission_source,
      previous_school: input.previous_school || null,
      address_json: addressJson,
      contacts_json: contactsJson,
      status: "active",
    })
    .select("id, admission_no, sr_no, full_name, status, version")
    .single();

  if (stErr || !student) {
    return mapPgError(stErr, guard.requestId, guard.routeCtx);
  }

  // Create initial active enrolment placement
  const { data: enrolment, error: enErr } = await supabase
    .from("enrolments")
    .insert({
      school_id: schoolId,
      branch_id: input.branch_id || null,
      student_id: student.id,
      academic_year_id: input.academic_year_id,
      class_id: input.class_id,
      section_id: input.section_id,
      roll_no: input.roll_no ?? null,
      effective_from: effCheck.value,
      status: "active",
    })
    .select("id, academic_year_id, class_id, section_id, roll_no, effective_from, status")
    .single();

  if (enErr || !enrolment) {
    // Preserve consistency without hard DELETE (archive failed draft with clear reason)
    await supabase
      .from("students")
      .update({ status: "archived", leaving_reason: "Initial placement conflict — review before re-enrol" })
      .eq("school_id", schoolId)
      .eq("id", student.id);
    return mapPgError(enErr, guard.requestId, guard.routeCtx);
  }

  // Create unverified guardian candidate rows (ZERO automatic access grants!)
  const candidateRows: Array<{ full_name: string; relationship_hint: string; phone_candidate: string | null }> = [];
  if (input.father_name_candidate) {
    candidateRows.push({
      full_name: input.father_name_candidate,
      relationship_hint: "father",
      phone_candidate: guardPhoneNorm.value || phoneNorm.value,
    });
  }
  if (input.mother_name_candidate) {
    candidateRows.push({
      full_name: input.mother_name_candidate,
      relationship_hint: "mother",
      phone_candidate: guardPhoneNorm.value || phoneNorm.value,
    });
  }
  if (candidateRows.length > 0 && guard.identity.profile?.id) {
    await supabase.from("guardians").insert(
      candidateRows.map((c) => ({
        school_id: schoolId,
        profile_id: null,
        full_name: c.full_name,
        relationship_hint: c.relationship_hint,
        phone_candidate: c.phone_candidate,
        verification_status: "unverified",
      }))
    );
  }

  await supabase.from("student_events").insert({
    school_id: schoolId,
    student_id: student.id,
    actor_profile_id: guard.identity.profile?.id ?? null,
    event_type: input.admission_source === "transfer_in" ? "transferred_in" : "enrolled",
    effective_date: effCheck.value,
    reason: "Initial registry enrolment (no Auth credentials issued)",
    redacted_diff: { hasRoll: Boolean(input.roll_no), admissionSource: input.admission_source },
    idempotency_key: idempotencyKey,
  });

  return privateJson(
    {
      success: true,
      replayed: false,
      requestId: guard.requestId,
      student,
      enrolment,
    },
    201,
    guard.requestId,
    guard.routeCtx
  );
}
