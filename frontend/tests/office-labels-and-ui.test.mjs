import test from "node:test";
import assert from "node:assert/strict";
import permsMod from "../../packages/domain/src/permissions.js";
import {
  FEATURE_FLAG_LABELS,
  ROLE_LABELS,
  PERMISSION_LABELS,
  IMPORT_OUTCOME_LABELS,
  STUDENT_STATUS_LABELS,
  describeAuditAction,
  describeAuditDetails,
  describeAuditEntity,
  formatIndiaDate,
  formatIndiaDateTime,
  humanizeApiError,
} from "../src/lib/i18n/school-labels.ts";

const { ROLE_CATALOG, PERMISSION_CATALOG } = permsMod;

test("all 24 roles have plain-language English & Hindi names and summaries (no raw codes)", () => {
  for (const role of ROLE_CATALOG) {
    const entry = ROLE_LABELS[role.code];
    assert.ok(entry, `Missing ROLE_LABELS entry for ${role.code}`);
    assert.ok(entry.name.en.length > 2 && entry.name.hi.length > 2);
    assert.ok(entry.summary.en.length > 10 && entry.summary.hi.length > 10);
    assert.ok(!entry.summary.en.includes("_"), `Role summary leaks underscore code: ${role.code}`);
  }
});

test("all 117 permissions have plain-language English & Hindi labels grouped by task", () => {
  assert.equal(PERMISSION_CATALOG.length, 117);
  for (const perm of PERMISSION_CATALOG) {
    const entry = PERMISSION_LABELS[perm.code];
    assert.ok(entry, `Missing PERMISSION_LABELS entry for ${perm.code}`);
    assert.ok(entry.label.en.length > 5 && entry.label.hi.length > 5);
    assert.ok(!entry.label.en.includes("."), `Permission label leaks dotted code: ${perm.code}`);
  }
});

test("all 19 feature flags and 8 import outcomes have plain-language labels", () => {
  for (const key of [
    "manual_payments_only",
    "external_ai_disabled",
    "public_self_signup_disabled",
    "multi_school_enabled",
    "smtp_enabled",
    "whatsapp_enabled",
    "front_office_enabled",
    "hr_enabled",
    "payroll_enabled",
    "library_enabled",
    "transport_enabled",
    "transport_location_enabled",
    "inventory_enabled",
    "hostel_enabled",
    "health_enabled",
    "counselling_enabled",
    "certificates_enabled",
    "activities_enabled",
    "complaints_enabled",
  ]) {
    assert.ok(FEATURE_FLAG_LABELS[key], `Missing flag label: ${key}`);
  }
  for (const label of ["CREATE", "LINK", "UPDATE", "UNCHANGED", "DUPLICATE", "CONFLICT", "REJECT", "EXCLUDED"]) {
    assert.ok(IMPORT_OUTCOME_LABELS[label], `Missing import outcome label: ${label}`);
  }
  assert.equal(STUDENT_STATUS_LABELS.transferred.en, "Transferred to another school");
});

test("date-only values never shift across timezones and timestamps use IST", () => {
  assert.equal(formatIndiaDate("2026-04-01", "en"), "1 Apr 2026");
  assert.equal(formatIndiaDate("2026-12-31", "en"), "31 Dec 2026");
  assert.equal(formatIndiaDate("2026-01-01", "hi"), "1 जन. 2026");
  assert.equal(formatIndiaDate(null, "en"), "—");
  const ist = formatIndiaDateTime("2026-12-20T20:00:00Z", "en");
  assert.ok(ist.includes("21 Dec 2026") && ist.includes("IST"), `Expected next IST day, got ${ist}`);
});

test("audit descriptions and error mapper never leak table names, UUIDs, raw JSON, or error codes", () => {
  assert.equal(describeAuditAction("bootstrap.first_admin_provisioned", "en"), "First administrator account activated");
  assert.equal(describeAuditAction("some_unknown.table_op", "en"), "School record updated");
  assert.equal(describeAuditEntity("app_private.secret_table", "en"), "School record");

  const details = describeAuditDetails(
    {
      changedFields: ["office_hours", "phone", "secret_internal_col"],
      weirdRawUuid: "12345678-1234-1234-1234-123456789012",
      nested: { raw: true },
    },
    "en"
  );
  const rendered = JSON.stringify(details);
  assert.ok(rendered.includes("Office hours") && rendered.includes("Official phone"));
  assert.ok(!rendered.includes("secret_internal_col"));
  assert.ok(!rendered.includes("12345678-1234"));
  assert.ok(!rendered.includes("nested"));

  assert.equal(humanizeApiError("MFA_AAL2_REQUIRED", "en"), "Verify your identity to continue.");
  assert.equal(humanizeApiError("LIVE_IMPORT_DISABLED", "en"), "Preview only. You can check a sample file here. No students will be added.");
  const unknown = humanizeApiError("PG_ERROR_99999", "en", "DROP TABLE public.students");
  assert.ok(!unknown.includes("PG_ERROR") && !unknown.includes("DROP TABLE"));
});
