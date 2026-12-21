import { NextRequest, NextResponse } from "next/server";
import { privateJson } from "@/lib/auth/admin-guard";
import { mapPgError, requireRegistryApi } from "@/lib/auth/registry-guard";
import { getSchoolTodayIso } from "@/lib/school";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import registryDomain from "../../../../../../../packages/domain/src/registry.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { parseDateOnlyStrict, serializeCsvRow } = registryDomain;

/**
 * Registry reports: `admission_register`, `class_roster` (supports historical `asOf` date!),
 * `withdrawals`, `missing_documents`, `migration_exceptions`.
 * Screen, A4 print, and CSV export share the exact same query & totals!
 * CSV export requires `students.export` + TOTP MFA (AAL2) and neutralizes formulas!
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const format = sp.get("format") === "csv" ? "csv" : "json";
  const reportType = sp.get("type") || "admission_register";
  const asOfRaw = sp.get("asOf") || getSchoolTodayIso();
  const yearId = sp.get("academicYearId") || null;
  const sectionId = sp.get("sectionId") || null;

  const guard = await requireRegistryApi(
    request,
    format === "csv"
      ? ["students.export"]
      : ["students.read", "records.read_all", "records.write_registry"],
    { requireAal2: format === "csv" }
  );
  if (!guard.ok) return guard.response;

  const asOfCheck = parseDateOnlyStrict(asOfRaw);
  if (!asOfCheck.ok || !asOfCheck.value) {
    return privateJson(
      errorEnvelope({ code: "INVALID_DATE", message: "asOf must be YYYY-MM-DD.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;

  const [classesRes, sectionsRes] = await Promise.all([
    supabase.from("classes").select("id, name").eq("school_id", schoolId),
    supabase.from("sections").select("id, name").eq("school_id", schoolId),
  ]);
  const classMap = new Map((classesRes.data ?? []).map((c) => [c.id, c.name]));
  const sectionMap = new Map((sectionsRes.data ?? []).map((s) => [s.id, s.name]));

  let rows: Array<Record<string, string | number | null>> = [];

  if (reportType === "class_roster") {
    const { data, error } = await supabase.rpc("registry_get_roster_as_of", {
      p_school_id: schoolId,
      p_as_of: asOfCheck.value,
      p_academic_year_id: yearId ?? undefined,
      p_section_id: sectionId ?? undefined,
    });
    if (error) return mapPgError(error, guard.requestId, guard.routeCtx);
    rows = (data ?? []).map((r) => ({
      admission_no: r.admission_no,
      full_name: r.full_name,
      class_name: r.class_id ? classMap.get(r.class_id) ?? null : null,
      section_name: sectionMap.get(r.section_id) ?? null,
      roll_no: r.roll_no,
      effective_from: r.effective_from,
      effective_to: r.effective_to,
      status: r.enrolment_status,
      detail: r.student_status,
    }));
  } else if (reportType === "withdrawals") {
    const { data, error } = await supabase
      .from("students")
      .select("admission_no, sr_no, full_name, status, leaving_date, leaving_reason")
      .eq("school_id", schoolId)
      .in("status", ["withdrawn", "transferred", "graduated", "archived"])
      .is("merged_into_student_id", null)
      .order("leaving_date", { ascending: false });
    if (error) return mapPgError(error, guard.requestId, guard.routeCtx);
    rows = (data ?? []).map((s) => ({
      admission_no: s.admission_no,
      sr_no: s.sr_no,
      full_name: s.full_name,
      effective_to: s.leaving_date,
      status: s.status,
      detail: s.leaving_reason,
    }));
  } else if (reportType === "missing_documents") {
    const [{ data: students, error: sErr }, { data: docs }] = await Promise.all([
      supabase
        .from("students")
        .select("id, admission_no, full_name, status")
        .eq("school_id", schoolId)
        .eq("status", "active")
        .is("merged_into_student_id", null)
        .order("admission_no", { ascending: true }),
      supabase
        .from("student_documents")
        .select("student_id, doc_type")
        .eq("school_id", schoolId)
        .is("archived_at", null),
    ]);
    if (sErr) return mapPgError(sErr, guard.requestId, guard.routeCtx);
    const docsByStudent = new Map<string, Set<string>>();
    for (const d of docs ?? []) {
      const set = docsByStudent.get(d.student_id) ?? new Set<string>();
      set.add(d.doc_type);
      docsByStudent.set(d.student_id, set);
    }
    const required = ["birth_certificate", "photo"];
    rows = (students ?? [])
      .map((s) => {
        const have = docsByStudent.get(s.id) ?? new Set<string>();
        const missing = required.filter((t) => !have.has(t));
        if (missing.length === 0) return null;
        return {
          admission_no: s.admission_no,
          full_name: s.full_name,
          status: s.status,
          detail: `Missing: ${missing.join(", ")}`,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  } else if (reportType === "migration_exceptions") {
    const { data, error } = await supabase
      .from("migration_staging_rows")
      .select("source_key, terminal_label, validation_status, reason")
      .eq("school_id", schoolId)
      .in("terminal_label", ["CONFLICT", "REJECT", "DUPLICATE"])
      .limit(200);
    if (error) return mapPgError(error, guard.requestId, guard.routeCtx);
    rows = (data ?? []).map((r) => ({
      admission_no: r.source_key,
      full_name: "",
      status: r.terminal_label || r.validation_status,
      detail: r.reason,
    }));
  } else {
    const { data, error } = await supabase
      .from("students")
      .select("admission_no, sr_no, full_name, admission_date, admission_source, status")
      .eq("school_id", schoolId)
      .is("merged_into_student_id", null)
      .order("admission_no", { ascending: true });
    if (error) return mapPgError(error, guard.requestId, guard.routeCtx);
    rows = (data ?? []).map((s) => ({
      admission_no: s.admission_no,
      sr_no: s.sr_no,
      full_name: s.full_name,
      effective_from: s.admission_date,
      status: s.status,
      detail: s.admission_source,
    }));
  }

  if (format === "csv") {
    const headers = ["admission_no", "sr_no", "full_name", "class_name", "section_name", "roll_no", "effective_from", "effective_to", "status", "detail"];
    const lines = [serializeCsvRow(headers)];
    for (const r of rows) {
      lines.push(serializeCsvRow(headers.map((k) => r[k] ?? "")));
    }
    return guard.routeCtx.applyCookies(
      new NextResponse(`${lines.join("\n")}\n`, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="skp_${reportType}_${asOfCheck.value}.csv"`,
          "Cache-Control": "private, no-store",
          "X-Request-Id": guard.requestId,
        },
      })
    );
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      reportType,
      asOf: asOfCheck.value,
      totalCount: rows.length,
      items: rows,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
