import { NextRequest, NextResponse } from "next/server";
import { privateJson } from "@/lib/auth/admin-guard";
import { isIsolatedRehearsalWritesAllowed, requireRegistryApi } from "@/lib/auth/registry-guard";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import registryDomain from "../../../../../../../packages/domain/src/registry.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const {
  VIDYAONE_COL_ALIASES,
  admissionComparisonKey,
  computeTerminalLabelCounts,
  mapClassStrict,
  mapSectionStrict,
  maskEmail,
  maskPhone,
  normalizePhoneCandidate,
  parseCsvStrict,
  parseDateOnlyStrict,
  preserveStringIdentifier,
  resolveAliasedHeader,
  serializeCsvRow,
} = registryDomain;

export async function GET(request: NextRequest) {
  const guard = await requireRegistryApi(request, ["records.write_registry"]);
  if (!guard.ok) return guard.response;

  if (request.nextUrl.searchParams.get("download") === "template") {
    const header = [
      "AdmissionNo",
      "SrNo",
      "StudentName",
      "FatherName",
      "MotherName",
      "DateOfBirth",
      "Gender",
      "Mobile",
      "ParentMobile",
      "Email",
      "Address",
      "City",
      "State",
      "Pincode",
      "ClassName",
      "Section",
      "AdmissionDate",
    ];
    const sample = [
      "00101",
      "SR-001",
      "Sample Student",
      "Sample Parent",
      "",
      "2014-05-12",
      "male",
      "9000000001",
      "",
      "",
      "Example Road",
      "Salempur",
      "Uttar Pradesh",
      "274509",
      "Class V",
      "A",
      "2026-04-01",
    ];
    const csv = `${serializeCsvRow(header)}\n${serializeCsvRow(sample)}\n`;
    return guard.routeCtx.applyCookies(
      new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="skp_registry_import_template.csv"',
          "Cache-Control": "private, no-store",
        },
      })
    );
  }

  const { data: batches } = await guard.routeCtx.supabase
    .from("migration_batches")
    .select(
      "id, source, mode, status, checksum_sha256, mapping_version, total_rows, create_count, link_count, update_count, unchanged_count, duplicate_count, conflict_count, reject_count, excluded_count, created_at"
    )
    .eq("school_id", guard.schoolId)
    .order("created_at", { ascending: false })
    .limit(50);

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      isolatedRehearsalWritesAllowed: isIsolatedRehearsalWritesAllowed(),
      liveImportDisabledReason: isIsolatedRehearsalWritesAllowed()
        ? null
        : "Live browser-driven import writes are hard-disabled on staging and production. Use zero-write preview here or run tools/migration/run-migration.mjs against an isolated disposable database.",
      batches: batches ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

/**
 * Import Workbench endpoint.
 * - Default (`mode: "dry_run"`): zero database writes, zero Storage writes, zero Auth creation.
 *   Uses the exact shared RFC 4180 parser (`packages/domain/src/registry.js`) with masked previews
 *   and mutually exclusive 8-label outcome accounting!
 * - `mode: "commit"` / live import write: HARD-BLOCKED (`403 LIVE_IMPORT_DISABLED`) unless running
 *   against an explicitly flagged loopback disposable database!
 */
export async function POST(request: NextRequest) {
  const guard = await requireRegistryApi(request, ["records.write_registry"]);
  if (!guard.ok) return guard.response;

  const body = (await request.json().catch(() => null)) as {
    csvText?: string;
    source?: string;
    mode?: string;
  } | null;

  if (body?.mode === "commit" || body?.mode === "apply" || body?.mode === "live") {
    return privateJson(
      errorEnvelope({
        code: "LIVE_IMPORT_DISABLED",
        message:
          "Live bulk import writes are disabled server-side in this release. Run isolated rehearsals via tools/migration/run-migration.mjs against a disposable loopback database.",
        requestId: guard.requestId,
      }),
      403,
      guard.requestId,
      guard.routeCtx
    );
  }

  const csvText = typeof body?.csvText === "string" ? body.csvText : "";
  const parsed = parseCsvStrict(csvText, { maxBytes: 5 * 1024 * 1024, maxRows: 5000 });
  if (!parsed.ok) {
    return privateJson(
      errorEnvelope({
        code: parsed.code,
        message: parsed.message,
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const h = parsed.headers;
  const cols = {
    admissionNo: resolveAliasedHeader(h, VIDYAONE_COL_ALIASES.admissionNo),
    srNo: resolveAliasedHeader(h, VIDYAONE_COL_ALIASES.srNo),
    fullName: resolveAliasedHeader(h, VIDYAONE_COL_ALIASES.fullName),
    fatherName: resolveAliasedHeader(h, VIDYAONE_COL_ALIASES.fatherName),
    motherName: resolveAliasedHeader(h, VIDYAONE_COL_ALIASES.motherName),
    dob: resolveAliasedHeader(h, VIDYAONE_COL_ALIASES.dob),
    mobile: resolveAliasedHeader(h, VIDYAONE_COL_ALIASES.mobile),
    parentMobile: resolveAliasedHeader(h, VIDYAONE_COL_ALIASES.parentMobile),
    email: resolveAliasedHeader(h, VIDYAONE_COL_ALIASES.email),
    className: resolveAliasedHeader(h, VIDYAONE_COL_ALIASES.className),
    section: resolveAliasedHeader(h, VIDYAONE_COL_ALIASES.section),
    admissionDate: resolveAliasedHeader(h, VIDYAONE_COL_ALIASES.admissionDate),
  };

  if (!cols.fullName || !cols.admissionNo || !cols.className || !cols.section) {
    const missing = [];
    if (!cols.admissionNo) missing.push("AdmissionNo");
    if (!cols.fullName) missing.push("StudentName");
    if (!cols.className) missing.push("ClassName");
    if (!cols.section) missing.push("Section");
    return privateJson(
      errorEnvelope({
        code: "MISSING_REQUIRED_COLUMNS",
        message: `Missing required CSV columns: ${missing.join(", ")}.`,
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  // Read-only lookup of existing admission keys for conflict detection (ZERO writes!)
  const { data: existingRows } = await guard.routeCtx.supabase
    .from("students")
    .select("admission_no, full_name")
    .eq("school_id", guard.schoolId)
    .is("merged_into_student_id", null);
  const existingByKey = new Map(
    (existingRows ?? []).map((r) => [admissionComparisonKey(r.admission_no), r.full_name])
  );

  const shapeErrRows = new Set(parsed.rowShapeErrors.map((e) => e.rowNumber));
  const seenInBatch = new Set<string>();
  const outcomes: Array<{
    rowNumber: number;
    terminalLabel: "CREATE" | "LINK" | "UPDATE" | "UNCHANGED" | "DUPLICATE" | "CONFLICT" | "REJECT" | "EXCLUDED";
    reason: string;
    admissionNo: string;
    namePreview: string;
    className: string | null;
    section: string | null;
    maskedContact: string | null;
  }> = [];

  for (const rec of parsed.records) {
    if (shapeErrRows.has(rec.rowNumber)) {
      outcomes.push({
        rowNumber: rec.rowNumber,
        terminalLabel: "REJECT",
        reason: "Column count mismatch with header row.",
        admissionNo: "",
        namePreview: "",
        className: null,
        section: null,
        maskedContact: null,
      });
      continue;
    }

    const adm = preserveStringIdentifier(rec.data[cols.admissionNo]);
    const name = String(rec.data[cols.fullName] ?? "").trim();
    const mappedClass = mapClassStrict(rec.data[cols.className]);
    const mappedSection = mapSectionStrict(rec.data[cols.section]);
    const dobRes = cols.dob ? parseDateOnlyStrict(rec.data[cols.dob]) : { ok: true as const, value: null };
    const admDateRes = cols.admissionDate ? parseDateOnlyStrict(rec.data[cols.admissionDate]) : { ok: true as const, value: null };
    const rawMobile = cols.mobile ? String(rec.data[cols.mobile] ?? "").trim() : "";
    const rawParentMobile = cols.parentMobile ? String(rec.data[cols.parentMobile] ?? "").trim() : "";
    const phoneNorm = normalizePhoneCandidate(rawMobile || rawParentMobile);
    const maskedEmail = cols.email ? maskEmail(rec.data[cols.email]) : null;
    const maskedContact = phoneNorm.value ? maskPhone(phoneNorm.value) : maskedEmail;

    const reasons: string[] = [];
    if (!adm) reasons.push("missing AdmissionNo");
    if (!name) reasons.push("missing StudentName");
    if (!mappedClass) reasons.push("unknown/blank ClassName (never defaulted)");
    if (!mappedSection) reasons.push("unknown/blank Section (never defaulted)");
    if (!dobRes.ok) reasons.push(`invalid DOB (${dobRes.reason})`);
    if (!admDateRes.ok) reasons.push(`invalid AdmissionDate (${admDateRes.reason})`);

    if (reasons.length > 0) {
      outcomes.push({
        rowNumber: rec.rowNumber,
        terminalLabel: "REJECT",
        reason: reasons.join("; "),
        admissionNo: adm,
        namePreview: name.slice(0, 40),
        className: mappedClass,
        section: mappedSection,
        maskedContact,
      });
      continue;
    }

    const key = admissionComparisonKey(adm);
    if (seenInBatch.has(key)) {
      outcomes.push({
        rowNumber: rec.rowNumber,
        terminalLabel: "DUPLICATE",
        reason: "Duplicate AdmissionNo within uploaded CSV.",
        admissionNo: adm,
        namePreview: name.slice(0, 40),
        className: mappedClass,
        section: mappedSection,
        maskedContact,
      });
      continue;
    }
    seenInBatch.add(key);

    if (existingByKey.has(key)) {
      const existingName = existingByKey.get(key) || "";
      if (existingName.trim().toLowerCase() !== name.trim().toLowerCase()) {
        outcomes.push({
          rowNumber: rec.rowNumber,
          terminalLabel: "CONFLICT",
          reason: "AdmissionNo exists with a different student name — requires office review.",
          admissionNo: adm,
          namePreview: name.slice(0, 40),
          className: mappedClass,
          section: mappedSection,
          maskedContact,
        });
      } else {
        outcomes.push({
          rowNumber: rec.rowNumber,
          terminalLabel: "UNCHANGED",
          reason: "Matches existing AdmissionNo and name.",
          admissionNo: adm,
          namePreview: name.slice(0, 40),
          className: mappedClass,
          section: mappedSection,
          maskedContact,
        });
      }
      continue;
    }

    outcomes.push({
      rowNumber: rec.rowNumber,
      terminalLabel: "CREATE",
      reason: "Valid row ready for isolated rehearsal.",
      admissionNo: adm,
      namePreview: name.slice(0, 40),
      className: mappedClass,
      section: mappedSection,
      maskedContact,
    });
  }

  const accounting = computeTerminalLabelCounts(outcomes);
  return privateJson(
    {
      success: true,
      mode: "dry_run",
      writesExecuted: 0,
      requestId: guard.requestId,
      excludedHeaders: parsed.excludedHeaders,
      accounting,
      preview: outcomes.slice(0, 50),
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
