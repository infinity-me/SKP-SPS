import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import perms from "../../packages/domain/src/permissions.js";
import { ALL_ROLE_CODES } from "../src/lib/auth/roles.ts";
import { isSameOriginRequest } from "../src/lib/security/csrf.ts";

const {
  ROLE_CATALOG,
  PERMISSION_CATALOG,
  ROLE_PERMISSIONS,
  MFA_REQUIRED_PERMISSIONS,
  SEPARATION_OF_DUTIES_PAIRS,
} = perms;

test("all 22 role codes exist with valid permission mappings and match frontend catalog", () => {
  assert.equal(ROLE_CATALOG.length, 22);
  assert.deepEqual(
    [...ALL_ROLE_CODES].sort(),
    ROLE_CATALOG.map((r) => r.code).sort(),
    "frontend ALL_ROLE_CODES drifted from authoritative packages/domain ROLE_CATALOG"
  );
  const permSet = new Set(PERMISSION_CATALOG.map((p) => p.code));
  const roleCodes = new Set(ROLE_CATALOG.map((r) => r.code));

  for (const [roleCode, granted] of Object.entries(ROLE_PERMISSIONS)) {
    assert.ok(roleCodes.has(roleCode), `Unknown role in ROLE_PERMISSIONS: ${roleCode}`);
    assert.ok(granted.length > 0, `Role ${roleCode} has zero permissions`);
    for (const p of granted) {
      assert.ok(permSet.has(p), `Role ${roleCode} references undefined permission: ${p}`);
    }
  }
});

test("privacy & separation-of-duties invariants hold across effective matrix", () => {
  // No broad admin override for health or counselling notes!
  assert.equal(ROLE_PERMISSIONS.admin.includes("health.notes.read"), false);
  assert.equal(ROLE_PERMISSIONS.admin.includes("counselling.read"), false);
  assert.equal(ROLE_PERMISSIONS.principal.includes("health.notes.read"), false);
  assert.equal(ROLE_PERMISSIONS.principal.includes("counselling.read"), false);

  // IT Admin has zero routine private student or finance read access!
  assert.equal(ROLE_PERMISSIONS.it_admin.includes("students.read"), false);
  assert.equal(ROLE_PERMISSIONS.it_admin.includes("fees.read"), false);

  // Accountant can propose destinations, NOT self-approve them; Director/Principal approve.
  assert.equal(ROLE_PERMISSIONS.accountant.includes("finance.destination.change"), true);
  assert.equal(ROLE_PERMISSIONS.accountant.includes("finance.destination.approve"), false);
  assert.equal(ROLE_PERMISSIONS.director.includes("finance.destination.approve"), true);

  // Privileged operations require MFA (AAL2)
  for (const cap of [
    "fees.verify",
    "finance.destination.change",
    "finance.destination.approve",
    "results.publish",
    "roles.assign",
    "settings.manage",
  ]) {
    assert.ok(MFA_REQUIRED_PERMISSIONS.has(cap), `Expected MFA requirement on ${cap}`);
  }
  assert.ok(SEPARATION_OF_DUTIES_PAIRS.length >= 4);
});

test("CSRF same-origin check blocks cross-origin and headerless mutations", () => {
  assert.equal(
    isSameOriginRequest({
      requestUrl: "https://skp-school-os-staging.mauryaman2005.workers.dev/api/v1/auth/login",
      originHeader: "https://skp-school-os-staging.mauryaman2005.workers.dev",
      refererHeader: null,
    }),
    true
  );
  assert.equal(
    isSameOriginRequest({
      requestUrl: "https://skp-school-os-staging.mauryaman2005.workers.dev/api/v1/auth/login",
      originHeader: "https://evil.example",
      refererHeader: null,
    }),
    false
  );
  assert.equal(
    isSameOriginRequest({
      requestUrl: "https://skp-school-os-staging.mauryaman2005.workers.dev/api/v1/auth/logout",
      originHeader: null,
      refererHeader: null,
    }),
    false
  );
  assert.equal(
    isSameOriginRequest({
      requestUrl: "https://skp-school-os-staging.mauryaman2005.workers.dev/api/v1/auth/logout",
      originHeader: null,
      refererHeader: "https://skp-school-os-staging.mauryaman2005.workers.dev/dashboard",
    }),
    true
  );
});

test("institution bootstrap dry-run emits exact confirmed data and zero fake rows", () => {
  const script = path.resolve(import.meta.dirname, "../../tools/bootstrap/institution-bootstrap.mjs");
  const out = execFileSync(process.execPath, [script, "--dry-run"], { encoding: "utf8" });
  const parsed = JSON.parse(out);

  assert.equal(parsed.mode, "dry-run");
  assert.equal(parsed.writesExecuted, 0);
  assert.equal(parsed.institution.name, "SKP Sainik Public School");
  assert.equal(parsed.institution.short_name, "SKP SPS");
  assert.equal(parsed.institution.domain, "skpsps.in");
  assert.equal(parsed.institution.pin_code, "274509");
  assert.equal(parsed.institution.timezone, "Asia/Kolkata");
  assert.equal(parsed.institution.currency, "INR");
  assert.equal(parsed.institution.phone, null);
  assert.equal(parsed.institution.email, null);
  assert.equal(parsed.institution.principal_name, null);
  assert.equal(parsed.counts.roles, 22);
  assert.equal(parsed.counts.fake_students_teachers_or_finance_rows, 0);

  // SQL emission must be idempotent (ON CONFLICT DO NOTHING)
  const sql = execFileSync(process.execPath, [script, "--emit-sql"], { encoding: "utf8" });
  assert.match(sql, /ON CONFLICT \(slug\) DO NOTHING/);
  assert.doesNotMatch(sql, /synthetic-school/i);
  assert.doesNotMatch(sql, /DROP TABLE/i);
});
