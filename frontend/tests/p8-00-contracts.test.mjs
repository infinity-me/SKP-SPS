import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mobile from "../../packages/contracts/src/mobile.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, "../src");

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";

test("P8-00.1: parseChildSelectionFromSearchParams accepts studentId, childId alias, rejects duplicates & conflicts", () => {
  assert.deepEqual(mobile.parseChildSelectionFromSearchParams(new URLSearchParams(`studentId=${U1}`)), { ok: true, studentId: U1, source: "studentId" });
  assert.deepEqual(mobile.parseChildSelectionFromSearchParams(new URLSearchParams(`childId=${U1}`)), { ok: true, studentId: U1, source: "childId" });
  assert.equal(mobile.parseChildSelectionFromSearchParams(new URLSearchParams(`studentId=${U1}&childId=${U2}`)).code, "CONFLICTING_CHILD_PARAMS");
  assert.equal(mobile.parseChildSelectionFromSearchParams(new URLSearchParams(`studentId=${U1}&studentId=${U2}`)).code, "DUPLICATE_CHILD_PARAM");
  assert.equal(mobile.parseChildSelectionFromSearchParams(new URLSearchParams("studentId=not-a-uuid")).code, "INVALID_STUDENT_ID");

  const multi = [{ studentId: U1 }, { studentId: U2 }];
  assert.equal(mobile.resolveSubjectSelection({ eligibleStudents: multi, requestedStudentId: null }).requiresChildSelection, true);
  assert.equal(mobile.resolveSubjectSelection({ eligibleStudents: [{ studentId: U1 }], requestedStudentId: null, allowAutoSingle: true }).status, "auto_single");
  assert.equal(mobile.resolveSubjectSelection({ eligibleStudents: multi, requestedStudentId: "33333333-3333-4333-8333-333333333333" }).code, "CHILD_ACCESS_DENIED");
});

test("P8-00.2: certificate PDF enforces strict certificates scope (no academic fallback) & loads Devanagari font", () => {
  const pdfRoute = fs.readFileSync(path.join(srcRoot, "app/api/v1/staff/certificates/[id]/pdf/route.ts"), "utf8");
  assert.equal(pdfRoute.includes('includes("academic")'), false, "Academic-only guardian MUST NOT download certificate PDFs");
  assert.match(pdfRoute, /c\.scopes\.includes\("certificates"\)/);
  assert.match(pdfRoute, /certificates_enabled/);
  assert.match(pdfRoute, /X-Certificate-Status/);

  const certRoute = fs.readFileSync(path.join(srcRoot, "app/api/v1/staff/certificates/route.ts"), "utf8");
  assert.match(certRoute, /loadDevanagariFontBytes/);
  assert.match(certRoute, /PDF_ALREADY_READY/);
});

test("P8-00.3: attendance API requires expectedVersion, expectedRosterRevision & operationId via v2 RPCs", () => {
  const att = fs.readFileSync(path.join(srcRoot, "app/api/v1/attendance/sessions/route.ts"), "utf8");
  assert.match(att, /academics_save_attendance_draft_v2/);
  assert.match(att, /academics_finalise_attendance_v2/);
  assert.match(att, /expectedRosterRevision/);
  assert.match(att, /operationId/);
  assert.match(att, /OPERATION_ID_CONFLICT/);
});

test("P8-00.4: classifyAuthTransport rejects mixed cookie+Bearer and malformed tokens", () => {
  assert.equal(mobile.classifyAuthTransport({ authorizationHeader: "Bearer eyJ12345678901234567890", hasSupabaseAuthCookie: true }).code, "AMBIGUOUS_CREDENTIALS");
  assert.equal(mobile.classifyAuthTransport({ authorizationHeader: "Basic abc", hasSupabaseAuthCookie: false }).code, "INVALID_BEARER_TOKEN");
  assert.deepEqual(mobile.classifyAuthTransport({ authorizationHeader: null, hasSupabaseAuthCookie: true }), { ok: true, mode: "cookie", token: null });
  assert.equal(mobile.classifyAuthTransport({ authorizationHeader: "Bearer eyJ12345678901234567890", hasSupabaseAuthCookie: false }).mode, "bearer");
  assert.equal(mobile.AUTHORITATIVE_ROLE_CODES.length, 24);
});

test("P8-00.5: me/invoices paginates scoped queries & rejects silent sibling[0] fallback", () => {
  const inv = fs.readFileSync(path.join(srcRoot, "app/api/v1/me/invoices/route.ts"), "utf8");
  assert.equal(inv.includes("eligibleStudents[0]"), false, "Must never fall back to eligibleStudents[0]");
  assert.match(inv, /requiresChildSelection:\s*true/);
  assert.match(inv, /fetchByIdsPaged/);
  assert.match(inv, /\.in\("invoice_id",\s*chunk\)/);
});

test("P8-J: deep-link sanitizer blocks open redirects & token leaks; push previews strip sensitive data", () => {
  assert.equal(mobile.sanitizeAppDeepLink("https://evil.example/academics"), null);
  assert.equal(mobile.sanitizeAppDeepLink("/inbox?access_token=secret"), null);
  assert.equal(mobile.sanitizeAppDeepLink("skpfamily://host/academics"), "/academics");
  const p = mobile.buildGenericPushPreview({ domain: "finance", requestId: "req-123" });
  assert.equal(p.sensitiveDataIncluded, false);
  assert.equal(/₹|\d{4,}/.test(p.bodyEn), false);
});
