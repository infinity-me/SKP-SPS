import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { compareAgainstSnapshot } from "../../tools/bootstrap/institution-bootstrap.mjs";
import { evaluateFirstAdminLock } from "../../tools/bootstrap/provision-first-admin.mjs";
import { computeSetupChecklist } from "../src/lib/admin/setup-checklist.ts";
import { isRequestHttps } from "../src/lib/security/https.ts";

test("institution bootstrap totals exactly 223 configuration records and detects conflicts/drift", () => {
  const script = path.resolve(import.meta.dirname, "../../tools/bootstrap/institution-bootstrap.mjs");
  const dry = JSON.parse(execFileSync(process.execPath, [script, "--dry-run"], { encoding: "utf8" }));
  assert.equal(dry.counts.total_config_records, 223);
  assert.equal(dry.counts.fake_students_teachers_or_finance_rows, 0);
  assert.equal(dry.diffSummary.newRecords, 223);
  assert.equal(dry.diffSummary.conflictingRecords, 0);

  // Empty snapshot -> not partial
  const emptyDiff = compareAgainstSnapshot({});
  assert.equal(emptyDiff.partialApplicationDetected, false);
  assert.equal(emptyDiff.counts.newRecords, 223);

  // Partial + conflicting + permission drift snapshot
  const driftDiff = compareAgainstSnapshot({
    schools: [{ slug: "skp-sainik-public-school", name: "Wrong School Name", timezone: "Asia/Kolkata" }],
    school_settings_public: [{ status: "draft", pin_code: "110001" }],
    roles: [{ code: "admin", name: "School Administrator" }],
    role_permissions: [{ role_code: "student", permission_code: "roles.assign" }],
  });
  assert.equal(driftDiff.partialApplicationDetected, true);
  assert.ok(driftDiff.conflictingRecords.length >= 2, "Expected school name + PIN conflicts");
  assert.ok(
    driftDiff.requiresReview.some((r) => r.key.includes("student:roles.assign")),
    "Expected permission drift flagged for review"
  );
});

test("first-admin lock prevents accidental extra admin creation without explicit recovery override", () => {
  assert.equal(
    evaluateFirstAdminLock({ existingActiveAdminCount: 0, recoveryOverride: false, reason: "" }).allowed,
    true
  );
  const blocked = evaluateFirstAdminLock({
    existingActiveAdminCount: 1,
    recoveryOverride: false,
    reason: "",
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.code, "FIRST_ADMIN_ALREADY_PROVISIONED");

  const missingReason = evaluateFirstAdminLock({
    existingActiveAdminCount: 1,
    recoveryOverride: true,
    reason: "short",
  });
  assert.equal(missingReason.allowed, false);
  assert.equal(missingReason.code, "RECOVERY_REASON_REQUIRED");

  assert.equal(
    evaluateFirstAdminLock({
      existingActiveAdminCount: 1,
      recoveryOverride: true,
      reason: "Owner approved recovery after lost primary MFA device",
    }).allowed,
    true
  );
});

test("setup checklist computes completion strictly from validated DB state (zero fake progress)", () => {
  const empty = computeSetupChecklist({
    hasSchoolRecord: false,
    hasPublicIdentity: false,
    hasContactDetails: false,
    activeAcademicYearCount: 0,
    classCount: 0,
    sectionCount: 0,
    subjectCount: 0,
    activeStaffCount: 0,
    teachingAssignmentCount: 0,
    feePlanCount: 0,
    approvedDestinationCount: 0,
    externalDeliveryEnabled: false,
    migrationBatchCount: 0,
  });
  assert.equal(empty.totalCount, 12);
  assert.equal(empty.completedCount, 0);
  assert.equal(empty.percentComplete, 0);

  const partial = computeSetupChecklist({
    hasSchoolRecord: true,
    hasPublicIdentity: true,
    hasContactDetails: false,
    activeAcademicYearCount: 1,
    classCount: 12,
    sectionCount: 24,
    subjectCount: 8,
    activeStaffCount: 1,
    teachingAssignmentCount: 0,
    feePlanCount: 0,
    approvedDestinationCount: 0,
    externalDeliveryEnabled: false,
    migrationBatchCount: 0,
  });
  assert.equal(partial.completedCount, 5);
  assert.equal(partial.requiredTotalCount, 5);
  assert.equal(partial.requiredCompletedCount, 5);
  assert.equal(partial.requiredPercentComplete, 100);
  assert.equal(partial.items.find((i) => i.key === "configure_contact_details")?.completed, false);
  assert.equal(partial.items.find((i) => i.key === "configure_payment_destinations")?.implemented, false);
  assert.equal(partial.items.find((i) => i.key === "prepare_student_migration")?.category, "deferred");
  assert.equal(empty.requiredTotalCount, 5);
  assert.equal(empty.requiredCompletedCount, 0);
});

test("proxy-header trust guard prevents untrusted X-Forwarded-Proto: http downgrade", () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    // Fake X-Forwarded-Proto: http on hosted HTTPS workers.dev URL MUST stay secure (true)!
    const hostedAttack = {
      nextUrl: { protocol: "https:", host: "skp-school-os-staging.mauryaman2005.workers.dev" },
      headers: new Headers({
        host: "skp-school-os-staging.mauryaman2005.workers.dev",
        "x-forwarded-proto": "http",
      }),
    };
    assert.equal(isRequestHttps(hostedAttack), true);

    // Even if nextUrl.protocol were http behind a proxy on a non-loopback prod host -> MUST stay true!
    const nonLoopbackProd = {
      nextUrl: { protocol: "http:", host: "skpsps.in" },
      headers: new Headers({ host: "skpsps.in", "x-forwarded-proto": "http" }),
    };
    assert.equal(isRequestHttps(nonLoopbackProd), true);

    // Cloudflare cf-visitor scheme=https -> MUST stay true!
    const cfVisitor = {
      nextUrl: { protocol: "http:", host: "localhost:4189" },
      headers: new Headers({
        host: "localhost:4189",
        "cf-visitor": '{"scheme":"https"}',
      }),
    };
    assert.equal(isRequestHttps(cfVisitor), true);

    // Genuine plain http://127.0.0.1 local preview -> false so local cookie jars work
    const localHttp = {
      nextUrl: { protocol: "http:", host: "127.0.0.1:4189" },
      headers: new Headers({ host: "127.0.0.1:4189" }),
    };
    assert.equal(isRequestHttps(localHttp), false);
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});
