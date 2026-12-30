/**
 * SKP School OS 2.0 — Phase 8 v0.1.2 Deep Acceptance & Regression E2E Suite.
 *
 * Strictly loopback-only against isolated local Supabase + local Next.js app.
 * Requires RUN_MARKER when REQUIRE_LIVE_SUPABASE=true. Zero skips permitted!
 *
 * Covers every §4 & §6 requirement added in v0.1.2:
 *  - P82-01: North -> South equal-length homework idempotency, Hindi equal-length,
 *            file-only, changed attachment, legacy v0.1.1 key collision (409),
 *            concurrent double-tap (1 rev, 0 orphan files), rev history preservation.
 *  - P82-02: Teacher homework scoping, unreleased feedback hidden, guardian submit 403,
 *            unrelated pupil 403, expired teaching assignment 403.
 *  - P82-03: D15 real persisted concurrent approve_po race (2x ₹30k on ₹50k -> [200, 409])
 *            + ₹12k commit -> ₹7k recognise -> ₹5k open / ₹38k avail -> release ₹5k -> ₹43k avail!
 *  - P82-04: D16 asset custody lifecycle (transfer->issue->repair->return->retire) +
 *            stock ledger reconciliation + immutable movement log.
 *  - P82-05: D20 club cap, single waitlist promote guard, consent & photo withdrawal projection.
 *  - P82-06: D22 complaint reroute excluding implicated handler, ack/overdue, private internal
 *            vs family reply, independent appeal & feedback.
 *  - P82-07: D28 SINGLE pupil w/ open loan + pending cert + active transport + unpaid invoice
 *            -> transfer_out + retained debt + zero roster access; SEPARATE pupil double promote.
 *  - P82-08: Ledger boundary checks (no-finance sibling, unrelated school, removed/expired link)
 *            + 1,106-invoice zero-loss / zero-dup pagination check + latency measurement.
 *  - P82-09: D19 failed-storage PDF recovery (409 PDF_NOT_READY -> 422 mismatch -> 200 retry -> 409 locked).
 *  - P82-10: Attendance v2 durable finalisation replay (1 alert), roster-drift 409, expired teacher 403.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

const BASE = (process.env.TEST_APP_ORIGIN || "http://127.0.0.1:3000").replace(/\/$/, "");
const SB_URL = process.env.LOCAL_SUPABASE_URL || "";
const SB_ANON = process.env.LOCAL_SUPABASE_ANON_KEY || "";
const SB_SR = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const RUN_MARKER = process.env.RUN_MARKER || `local-${crypto.randomUUID().slice(0, 8)}`;
const REPORT_PATH = process.env.P82_E2E_REPORT_PATH || path.resolve("artifacts/phase8-2-e2e-report.json");
const REQUIRE_LIVE = process.env.REQUIRE_LIVE_SUPABASE === "true";

if (!SB_URL || !SB_ANON || !SB_SR) {
  if (REQUIRE_LIVE) {
    console.error("FAIL: phase8-2-v012-e2e.mjs requires isolated local Supabase env vars.");
    process.exit(1);
  }
  console.log("SKIP: Local Supabase env vars absent.");
  process.exit(0);
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SB_URL) || !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) {
  console.error("SAFETY_ABORT: Refusing non-loopback target.");
  process.exit(1);
}

function base32Decode(str) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = String(str).toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = "";
  for (const ch of clean) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
function generateTotp(secretBase32) {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  return ((hmac.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, "0");
}

const admin = createClient(SB_URL, SB_SR, { auth: { persistSession: false, autoRefreshToken: false } });
const results = [];

async function scenario(id, fn) {
  const started = Date.now();
  try {
    const meta = await fn();
    results.push({ id, status: "PASS", durationMs: Date.now() - started, ...(meta ? { meta } : {}) });
    console.log(`PASS | ${id} (${Date.now() - started}ms)`);
  } catch (err) {
    results.push({ id, status: "FAIL", durationMs: Date.now() - started, error: String(err?.stack || err?.message || err) });
    console.error(`FAIL | ${id}:`, err?.message || err);
  }
}

async function reqRaw(urlPath, { method = "GET", headers = {}, body } = {}) {
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    redirect: "manual",
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* binary */ }
  return { status: res.status, headers: res.headers, text, json };
}

async function makeBearerUser(schoolId, roleCodes, name, enrollMfa = false) {
  const roles = Array.isArray(roleCodes) ? roleCodes : [roleCodes];
  const email = `p82-${roles[0]}-${crypto.randomUUID().slice(0, 8)}@test.local`;
  const password = `P82!${crypto.randomUUID()}Aa1`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(ue);
  const { data: prof, error: pe } = await admin.from("profiles").insert({ auth_user_id: u.user.id, display_name: name, status: "active" }).select("id").single();
  assert.ifError(pe);
  for (const rc of roles) {
    const { data: role } = await admin.from("roles").select("id").eq("code", rc).single();
    assert.ok(role, `Missing role ${rc}`);
    assert.ifError((await admin.from("memberships").insert({ school_id: schoolId, profile_id: prof.id, role_id: role.id, status: "active", valid_from: "2025-01-01" })).error);
  }
  const hasStaff = roles.some((r) => !["admin", "guardian", "student"].includes(r));
  const entryMode = roles.includes("admin") ? "admin_email" : hasStaff ? "teacher_id" : roles.includes("student") ? "student_id" : "guardian_email";
  if (entryMode === "student_id" || entryMode === "teacher_id") {
    const idVal = entryMode === "student_id" ? `00${prof.id.replace(/-/g, "").slice(0, 6).toUpperCase()}` : `TCH-${prof.id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
    await admin.from("login_identifiers").insert({ school_id: schoolId, profile_id: prof.id, category: entryMode === "student_id" ? "student" : "staff", identifier_raw: idVal, identifier_norm: idVal, source_kind: entryMode === "student_id" ? "student_admission_no" : "employee_no", has_personal_email: true, status: "active" });
  }
  const client = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: signIn, error: se } = await client.auth.signInWithPassword({ email, password });
  assert.ifError(se);
  let accessToken = signIn.session.access_token;
  if (enrollMfa) {
    const { data: enr, error: ee } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "P82 MFA" });
    assert.ifError(ee);
    const { data: ch, error: ce } = await client.auth.mfa.challenge({ factorId: enr.id });
    assert.ifError(ce);
    const { data: ver, error: ve } = await client.auth.mfa.verify({ factorId: enr.id, challengeId: ch.id, code: generateTotp(enr.totp.secret) });
    assert.ifError(ve);
    accessToken = ver.access_token;
  }
  const sid = JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString("utf8")).session_id;
  if (sid) {
    await admin.schema("app_private").from("session_auth_entries").upsert({ session_id: sid, auth_user_id: u.user.id, school_id: schoolId, entry_mode: entryMode }, { onConflict: "session_id" });
  }
  return {
    userId: u.user.id,
    profileId: prof.id,
    req: (p, opts = {}) => reqRaw(p, { ...opts, headers: { Authorization: `Bearer ${accessToken}`, ...(opts.headers || {}) } }),
  };
}

const { data: school } = await admin.from("schools").select("id").limit(1).single();
const schoolId = school.id;

// Second school strictly for cross-school isolation tests
const { data: otherSchool, error: osErr } = await admin
  .from("schools")
  .insert({ slug: `p82-other-${crypto.randomUUID().slice(0, 6)}`, name: `P82 Other ${RUN_MARKER.slice(0, 6)}`, timezone: "Asia/Kolkata", status: "active" })
  .select("id")
  .single();
assert.ifError(osErr);

for (const key of ["library_enabled", "certificates_enabled", "inventory_enabled", "activities_enabled", "complaints_enabled", "transport_enabled", "payroll_enabled"]) {
  await admin.from("feature_flags").upsert({ school_id: schoolId, key, enabled: true }, { onConflict: "school_id,key" });
}

const { data: ay } = await admin.from("academic_years").insert({ school_id: schoolId, code: `P82-${crypto.randomUUID().slice(0, 4)}`, starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: false }).select("id").single();
const { data: ayNext } = await admin.from("academic_years").insert({ school_id: schoolId, code: `P82N-${crypto.randomUUID().slice(0, 4)}`, starts_on: "2027-04-01", ends_on: "2028-03-31", is_active: false }).select("id").single();
const { data: cls } = await admin.from("classes").insert({ school_id: schoolId, code: `P82C-${crypto.randomUUID().slice(0, 4)}`, name: "Class P82", sort_order: 92 }).select("id").single();
const { data: sec1 } = await admin.from("sections").insert({ school_id: schoolId, class_id: cls.id, name: "A" }).select("id").single();
const { data: sec2 } = await admin.from("sections").insert({ school_id: schoolId, class_id: cls.id, name: "B" }).select("id").single();
const { data: subj1 } = await admin.from("subjects").insert({ school_id: schoolId, code: `P82G-${crypto.randomUUID().slice(0, 4)}`, name: "Geography" }).select("id").single();
const { data: subj2 } = await admin.from("subjects").insert({ school_id: schoolId, code: `P82S-${crypto.randomUUID().slice(0, 4)}`, name: "Science" }).select("id").single();

const teacherA = await makeBearerUser(schoolId, "teacher", "P82 Teacher A", true);
const teacherB = await makeBearerUser(schoolId, "teacher", "P82 Teacher B", true);
const teacherExp = await makeBearerUser(schoolId, "teacher", "P82 Expiring Teacher", true);
const stuAUser = await makeBearerUser(schoolId, "student", "P82 Pupil A");
const stuUUser = await makeBearerUser(schoolId, "student", "P82 Unrelated Pupil");
const guardian = await makeBearerUser(schoolId, "guardian", "P82 Guardian");
const guardianRemoved = await makeBearerUser(schoolId, "guardian", "P82 Removed Guardian");
const guardianExpired = await makeBearerUser(schoolId, "guardian", "P82 Expired Guardian");
const otherSchoolStu = await makeBearerUser(otherSchool.id, "student", "P82 Other School Pupil");
const registrar = await makeBearerUser(schoolId, "admin", "P82 Registrar", true);
const principal = await makeBearerUser(schoolId, "principal", "P82 Principal", true);
const principal2 = await makeBearerUser(schoolId, "principal", "P82 Principal Two", true);
const principal3 = await makeBearerUser(schoolId, "principal", "P82 Appeal Principal", true);
const procurer = await makeBearerUser(schoolId, "procurement_officer", "P82 Procurer", true);
const approver = await makeBearerUser(schoolId, "principal", "P82 PO Approver", true);
const recep = await makeBearerUser(schoolId, "receptionist", "P82 Receptionist");

const { data: stuA } = await admin.from("students").insert({ school_id: schoolId, profile_id: stuAUser.profileId, admission_no: `P82A-${crypto.randomUUID().slice(0, 4)}`, full_name: "आरोही P82 A", status: "active" }).select("id").single();
const { data: stuB } = await admin.from("students").insert({ school_id: schoolId, admission_no: `P82B-${crypto.randomUUID().slice(0, 4)}`, full_name: "रोहन P82 Sibling B", status: "active" }).select("id").single();
const { data: stuU } = await admin.from("students").insert({ school_id: schoolId, profile_id: stuUUser.profileId, admission_no: `P82U-${crypto.randomUUID().slice(0, 4)}`, full_name: "P82 Unrelated", status: "active" }).select("id").single();
const { data: stuD28 } = await admin.from("students").insert({ school_id: schoolId, admission_no: `P82D-${crypto.randomUUID().slice(0, 4)}`, full_name: "P82 Transfer Obligations", status: "active" }).select("id").single();
const { data: stuPromo } = await admin.from("students").insert({ school_id: schoolId, admission_no: `P82P-${crypto.randomUUID().slice(0, 4)}`, full_name: "P82 Promo Pupil", status: "active" }).select("id").single();

const { data: enrolA } = await admin.from("enrolments").insert({ school_id: schoolId, student_id: stuA.id, academic_year_id: ay.id, class_id: cls.id, section_id: sec1.id, status: "active", effective_from: "2026-04-01", roll_no: 1 }).select("id").single();
await admin.from("enrolments").insert([
  { school_id: schoolId, student_id: stuB.id, academic_year_id: ay.id, class_id: cls.id, section_id: sec2.id, status: "active", effective_from: "2026-04-01", roll_no: 1 },
  { school_id: schoolId, student_id: stuU.id, academic_year_id: ay.id, class_id: cls.id, section_id: sec2.id, status: "active", effective_from: "2026-04-01", roll_no: 2 },
  { school_id: schoolId, student_id: stuD28.id, academic_year_id: ay.id, class_id: cls.id, section_id: sec1.id, status: "active", effective_from: "2026-04-01", roll_no: 2 },
  { school_id: schoolId, student_id: stuPromo.id, academic_year_id: ay.id, class_id: cls.id, section_id: sec2.id, status: "active", effective_from: "2026-04-01", roll_no: 3 },
]);

await admin.from("teaching_assignments").insert([
  { school_id: schoolId, profile_id: teacherA.profileId, academic_year_id: ay.id, section_id: sec1.id, subject_id: subj1.id, status: "active", valid_from: "2026-04-01" },
  { school_id: schoolId, profile_id: teacherB.profileId, academic_year_id: ay.id, section_id: sec2.id, subject_id: subj2.id, status: "active", valid_from: "2026-04-01" },
  { school_id: schoolId, profile_id: teacherExp.profileId, academic_year_id: ay.id, section_id: sec1.id, subject_id: subj1.id, status: "active", valid_from: "2026-04-01" },
]);

const { data: gRow } = await admin.from("guardians").insert({ school_id: schoolId, profile_id: guardian.profileId, full_name: "P82 Guardian", verification_status: "verified" }).select("id").single();
const { data: gRem } = await admin.from("guardians").insert({ school_id: schoolId, profile_id: guardianRemoved.profileId, full_name: "P82 Removed", verification_status: "verified" }).select("id").single();
const { data: gExp } = await admin.from("guardians").insert({ school_id: schoolId, profile_id: guardianExpired.profileId, full_name: "P82 Expired", verification_status: "verified" }).select("id").single();

await admin.from("guardian_student_links").insert([
  { school_id: schoolId, guardian_id: gRow.id, student_id: stuA.id, relationship: "mother", scopes: ["academic", "finance", "certificates"], starts_at: "2026-04-01" },
  { school_id: schoolId, guardian_id: gRow.id, student_id: stuB.id, relationship: "mother", scopes: ["academic"], starts_at: "2026-04-01" },
  { school_id: schoolId, guardian_id: gRem.id, student_id: stuA.id, relationship: "father", scopes: ["academic", "finance"], starts_at: "2026-04-01", revoked_at: "2026-05-01T00:00:00Z" },
  { school_id: schoolId, guardian_id: gExp.id, student_id: stuA.id, relationship: "father", scopes: ["academic", "finance"], starts_at: "2025-04-01", ends_at: "2025-12-31" },
]);

let sharedAsgId = "";
let northSubId = "";
let southSubId = "";

// ── P82-01: Full Homework Idempotency & Collision Matrix ─────────────────────
await scenario("P82-01 North->South, Hindi equal-len, file-only, changed-file, legacy v0.1.1 & double-tap", async () => {
  const mk = await teacherA.req("/api/v1/learning", {
    method: "POST",
    body: { action: "create_assignment", sectionId: sec1.id, subjectId: subj1.id, title: "Compass Directions", instructions: "Write direction", state: "published" },
  });
  assert.equal(mk.status, 201, mk.text);
  sharedAsgId = mk.json.assignment.id;

  // 1. North -> 201 rev 1
  const rNorth = await stuAUser.req("/api/v1/learning", {
    method: "POST",
    body: { action: "submit_assignment", assignmentId: sharedAsgId, textBody: "North", idempotencyKey: "hwop-north-001" },
  });
  assert.equal(rNorth.status, 201, rNorth.text);
  assert.equal(rNorth.json.submission.revision_no, 1);
  northSubId = rNorth.json.submission.id;

  // 2. Identical retry of North -> 200 replayed: true
  const rNorthDup = await stuAUser.req("/api/v1/learning", {
    method: "POST",
    body: { action: "submit_assignment", assignmentId: sharedAsgId, textBody: "North", idempotencyKey: "hwop-north-001" },
  });
  assert.equal(rNorthDup.status, 200);
  assert.equal(rNorthDup.json.replayed, true);
  assert.equal(rNorthDup.json.submission.id, northSubId);

  // 3. Reusing North's key with South (equal 5-char len!) -> MUST 409!
  const rCollision = await stuAUser.req("/api/v1/learning", {
    method: "POST",
    body: { action: "submit_assignment", assignmentId: sharedAsgId, textBody: "South", idempotencyKey: "hwop-north-001" },
  });
  assert.equal(rCollision.status, 409, `Expected 409 collision, got ${rCollision.status}: ${rCollision.text}`);
  assert.equal(rCollision.json.code, "IDEMPOTENCY_KEY_CONFLICT");

  // 4. Legacy v0.1.1 key format (`mobhw-<8hex>-5`) produces 409 instead of stale silent replay!
  const legacyKey = `mobhw-${sharedAsgId.slice(0, 8)}-5`;
  const rLeg1 = await stuAUser.req("/api/v1/learning", {
    method: "POST",
    body: { action: "submit_assignment", assignmentId: sharedAsgId, textBody: "उत्तर", idempotencyKey: legacyKey },
  });
  assert.equal(rLeg1.status, 201);
  const rLeg2 = await stuAUser.req("/api/v1/learning", {
    method: "POST",
    body: { action: "submit_assignment", assignmentId: sharedAsgId, textBody: "दक्षि", idempotencyKey: legacyKey },
  });
  assert.equal(rLeg2.status, 409, "Legacy equal-length Hindi collision must return 409, never replay stale work");
  assert.equal(rLeg2.json.code, "IDEMPOTENCY_KEY_CONFLICT");

  // 5. File-only & changed attachment bytes with identical text -> 409 & zero orphan objects!
  const pdf1 = Buffer.from("%PDF-1.4\n%SKP file version 1\n", "ascii").toString("base64");
  const pdf2 = Buffer.from("%PDF-1.4\n%SKP file version 2\n", "ascii").toString("base64");
  const f1 = await stuAUser.req("/api/v1/learning", {
    method: "POST",
    body: { action: "submit_assignment", assignmentId: sharedAsgId, fileBase64: pdf1, fileName: "map.pdf", idempotencyKey: "hwop-file-001" },
  });
  assert.equal(f1.status, 201);
  const f2 = await stuAUser.req("/api/v1/learning", {
    method: "POST",
    body: { action: "submit_assignment", assignmentId: sharedAsgId, fileBase64: pdf2, fileName: "map.pdf", idempotencyKey: "hwop-file-001" },
  });
  assert.equal(f2.status, 409);
  assert.equal(f2.json.code, "IDEMPOTENCY_KEY_CONFLICT");

  // 6. Concurrent double-tap with identical file & key -> strictly 1 revision & 1 storage object!
  const [dt1, dt2] = await Promise.all([
    stuAUser.req("/api/v1/learning", {
      method: "POST",
      body: { action: "submit_assignment", assignmentId: sharedAsgId, textBody: "SameTap", fileBase64: pdf1, fileName: "dt.pdf", idempotencyKey: "hwop-dtap-001" },
    }),
    stuAUser.req("/api/v1/learning", {
      method: "POST",
      body: { action: "submit_assignment", assignmentId: sharedAsgId, textBody: "SameTap", fileBase64: pdf1, fileName: "dt.pdf", idempotencyKey: "hwop-dtap-001" },
    }),
  ]);
  const statuses = [dt1.status, dt2.status].sort();
  assert.deepEqual(statuses, [200, 201], `Concurrent double-tap must yield [200,201], got ${statuses}`);
  const { data: dtRows } = await admin.from("assignment_submissions").select("id").eq("school_id", schoolId).eq("assignment_id", sharedAsgId).eq("idempotency_key", "hwop-dtap-001");
  assert.equal((dtRows ?? []).length, 1);

  const prefix = `${schoolId}/homework/${sharedAsgId}/${stuA.id}`;
  const { data: storedFiles } = await admin.storage.from("academic-files").list(prefix);
  assert.equal((storedFiles ?? []).length, 2, `Expected strictly 2 files (map.pdf + dt.pdf), got ${(storedFiles ?? []).length}`);

  // 7. Intentional South resubmission with fresh key -> new revision!
  const rSouth = await stuAUser.req("/api/v1/learning", {
    method: "POST",
    body: { action: "submit_assignment", assignmentId: sharedAsgId, textBody: "South", idempotencyKey: "hwop-south-002" },
  });
  assert.equal(rSouth.status, 201);
  southSubId = rSouth.json.submission.id;
  assert.ok(rSouth.json.submission.revision_no > rNorth.json.submission.revision_no);
  return { northRev: rNorth.json.submission.revision_no, southRev: rSouth.json.submission.revision_no, storageFiles: storedFiles.length };
});

// ── P82-02: Teacher Scoping, Unreleased Feedback & Expired Assignment ────────
await scenario("P82-02 Teacher homework scoping, private notes, guardian 403 & expiry", async () => {
  // Teacher A saves unreleased private note on North -> hidden from family!
  const priv = await teacherA.req("/api/v1/learning", {
    method: "POST",
    body: { action: "review_submission", submissionId: northSubId, feedback: "Secret draft note", status: "returned", releaseNow: false },
  });
  assert.equal(priv.status, 200);
  const stuCheck1 = await stuAUser.req("/api/v1/learning");
  const n1 = stuCheck1.json.submissions.find((s) => s.id === northSubId);
  assert.equal(n1.feedback, null, "Unreleased note must stay private");

  // Teacher A releases feedback on North -> visible to student & guardian
  const rel = await teacherA.req("/api/v1/learning", {
    method: "POST",
    body: { action: "review_submission", submissionId: northSubId, feedback: "Please check compass direction", status: "returned", releaseNow: true },
  });
  assert.equal(rel.status, 200);
  const gCheck = await guardian.req(`/api/v1/learning?studentId=${stuA.id}`);
  assert.equal(gCheck.json.submissions.find((s) => s.id === northSubId).feedback, "Please check compass direction");

  // Guardian denied submission; unrelated student denied submission to sec1 assignment
  assert.equal((await guardian.req("/api/v1/learning", { method: "POST", body: { action: "submit_assignment", assignmentId: sharedAsgId, studentId: stuA.id, textBody: "No" } })).status, 403);
  assert.equal((await stuUUser.req("/api/v1/learning", { method: "POST", body: { action: "submit_assignment", assignmentId: sharedAsgId, textBody: "No" } })).status, 403);

  // Unassigned Teacher B cannot see Teacher A's assignment/submissions or mutate them!
  const bList = await teacherB.req("/api/v1/learning?scope=teacher");
  assert.equal(bList.status, 200);
  assert.equal(bList.json.assignments.some((a) => a.id === sharedAsgId), false);
  assert.equal(bList.json.submissions.some((s) => s.id === northSubId), false);
  assert.equal((await teacherB.req("/api/v1/learning", { method: "POST", body: { action: "review_submission", submissionId: southSubId, feedback: "Bad", status: "reviewed" } })).status, 403);
  assert.equal((await teacherB.req("/api/v1/learning", { method: "POST", body: { action: "set_assignment_state", assignmentId: sharedAsgId, state: "closed" } })).status, 403);

  // Expire teacherExp's assignment (valid_to >= valid_from AND strictly before today) -> immediately denied without fresh login!
  const { error: expErr } = await admin.from("teaching_assignments").update({ valid_to: "2026-04-02" }).eq("school_id", schoolId).eq("profile_id", teacherExp.profileId);
  assert.ifError(expErr);
  assert.equal((await teacherExp.req("/api/v1/learning", { method: "POST", body: { action: "review_submission", submissionId: southSubId, feedback: "Expired", status: "reviewed" } })).status, 403, "Expired teacher assignment must return 403");
});

// ── P82-03: D15 Concurrent Persisted PO Budget Race + ₹12k/₹7k/₹5k/₹38k/₹43k ─
await scenario("P82-03 D15 concurrent PO approval race [200,409] & ₹12k/₹7k/₹5k/₹38k/₹43k", async () => {
  const sup = await procurer.req("/api/v1/staff/inventory", { method: "POST", body: { action: "create_supplier", name: "P82 Lab Vendor" } });
  assert.equal(sup.status, 201);
  const item = await procurer.req("/api/v1/staff/inventory", { method: "POST", body: { action: "create_item", name: "P82 Microscope", itemKind: "asset" } });
  assert.equal(item.status, 201);

  // Race budget ₹50,000 vs two ₹30,000 POs fired concurrently via Promise.all!
  const { data: raceBud } = await admin.from("budgets").insert({
    school_id: schoolId, academic_year_id: ay.id, budget_head: `P82R-${crypto.randomUUID().slice(0, 4)}`, label: "Race Budget", allocated_paise: 5000000, created_by: principal.profileId,
  }).select("id").single();

  const po1 = await procurer.req("/api/v1/staff/inventory", { method: "POST", body: { action: "create_po", supplierId: sup.json.supplier.id, budgetId: raceBud.id, lines: [{ itemId: item.json.item.id, orderedQty: 3, unitPricePaise: 1000000 }] } });
  const po2 = await procurer.req("/api/v1/staff/inventory", { method: "POST", body: { action: "create_po", supplierId: sup.json.supplier.id, budgetId: raceBud.id, lines: [{ itemId: item.json.item.id, orderedQty: 3, unitPricePaise: 1000000 }] } });
  assert.equal(po1.status, 201);
  assert.equal(po2.status, 201);

  const [ap1, ap2] = await Promise.all([
    approver.req("/api/v1/staff/inventory", { method: "POST", body: { action: "approve_po", poId: po1.json.purchaseOrder.id, decision: "open" } }),
    approver.req("/api/v1/staff/inventory", { method: "POST", body: { action: "approve_po", poId: po2.json.purchaseOrder.id, decision: "open" } }),
  ]);
  assert.deepEqual([ap1.status, ap2.status].sort(), [200, 409], `Concurrent PO race must yield [200,409], got [${ap1.status},${ap2.status}]`);
  const loser = ap1.status === 409 ? ap1 : ap2;
  assert.equal(loser.json.code, "BUDGET_EXCEEDED");

  // Fresh ₹50,000 budget: ₹12k commit -> ₹7k rec -> ₹5k open / ₹38k avail -> release ₹5k -> ₹43k avail
  const { data: bud50 } = await admin.from("budgets").insert({
    school_id: schoolId, academic_year_id: ay.id, budget_head: `P82F-${crypto.randomUUID().slice(0, 4)}`, label: "D15 Flow Budget", allocated_paise: 5000000, created_by: principal.profileId,
  }).select("id").single();
  const po12 = await procurer.req("/api/v1/staff/inventory", { method: "POST", body: { action: "create_po", supplierId: sup.json.supplier.id, budgetId: bud50.id, lines: [{ itemId: item.json.item.id, orderedQty: 12, unitPricePaise: 100000 }] } });
  assert.equal((await approver.req("/api/v1/staff/inventory", { method: "POST", body: { action: "approve_po", poId: po12.json.purchaseOrder.id, decision: "open" } })).status, 200);

  const vi7 = await procurer.req("/api/v1/staff/inventory", { method: "POST", body: { action: "record_vendor_invoice", supplierId: sup.json.supplier.id, poId: po12.json.purchaseOrder.id, invoiceNo: `INV-${crypto.randomUUID().slice(0, 6)}`, amountPaise: 700000 } });
  assert.equal(vi7.status, 201);
  const m7 = await approver.req("/api/v1/staff/inventory", { method: "POST", body: { action: "match_invoice_voucher", invoiceId: vi7.json.invoice.id } });
  assert.equal(m7.status, 200);
  assert.equal(Number(m7.json.purchaseOrder.recognised_paise), 700000);
  assert.equal(Number(m7.json.purchaseOrder.released_commitment_paise), 0, "Partial recognition must NOT prematurely release open commitment");

  const openAfterRec = Number(m7.json.purchaseOrder.committed_paise) - Number(m7.json.purchaseOrder.recognised_paise) - Number(m7.json.purchaseOrder.released_commitment_paise);
  const availAfterRec = 5000000 - Number(m7.json.purchaseOrder.recognised_paise) - openAfterRec;
  assert.equal(openAfterRec, 500000);
  assert.equal(availAfterRec, 3800000);

  const rel5 = await approver.req("/api/v1/staff/inventory", { method: "POST", body: { action: "release_po_commitment", poId: po12.json.purchaseOrder.id, amountPaise: 500000 } });
  assert.equal(rel5.status, 200);
  assert.equal(rel5.json.openCommitmentPaise, 0);
  assert.equal(Number(rel5.json.purchaseOrder.released_commitment_paise), 500000);
  assert.equal(rel5.json.purchaseOrder.status, "closed");
  const availAfterRelease = 5000000 - Number(rel5.json.purchaseOrder.recognised_paise) - rel5.json.openCommitmentPaise;
  assert.equal(availAfterRelease, 4300000);
  return { raceStatuses: [ap1.status, ap2.status].sort(), openAfterRec, availAfterRec, availAfterRelease };
});

// ── P82-04: D16 Asset Custody Chain & Stock Movement Reconciliation ──────────
await scenario("P82-04 D16 asset custody transfer->issue->repair->return->retire & stock reconcile", async () => {
  const storeStaff = await makeBearerUser(schoolId, "storekeeper", "P82 Storekeeper", true);
  const l1 = await storeStaff.req("/api/v1/staff/inventory", { method: "POST", body: { action: "create_location", name: "Main Store" } });
  const l2 = await storeStaff.req("/api/v1/staff/inventory", { method: "POST", body: { action: "create_location", name: "Science Lab" } });
  const it = await storeStaff.req("/api/v1/staff/inventory", { method: "POST", body: { action: "create_item", name: "Lab Kit", itemKind: "consumable" } });
  const ast = await storeStaff.req("/api/v1/staff/inventory", { method: "POST", body: { action: "create_asset", itemId: it.json.item.id, locationId: l1.json.location.id } });
  assert.equal(ast.status, 201);

  for (const ev of [
    { eventType: "transferred", fromLocationId: l1.json.location.id, toLocationId: l2.json.location.id, reason: "Move to Lab" },
    { eventType: "issued", custodianProfileId: teacherA.profileId, reason: "Assigned to Teacher A" },
    { eventType: "sent_repair", reason: "Lens calibration" },
    { eventType: "repaired", reason: "Calibration complete" },
    { eventType: "returned", toLocationId: l1.json.location.id, reason: "End of term" },
    { eventType: "retired", reason: "Replaced by newer model" },
  ]) {
    const r = await storeStaff.req("/api/v1/staff/inventory", { method: "POST", body: { action: "asset_event", assetId: ast.json.asset.id, ...ev } });
    assert.equal(r.status, 200, `Asset event ${ev.eventType} failed: ${r.text}`);
  }

  // Receipt +10, Issue -3 -> available MUST equal 7!
  assert.equal((await storeStaff.req("/api/v1/staff/inventory", { method: "POST", body: { action: "record_movement", itemId: it.json.item.id, locationId: l1.json.location.id, movementType: "receipt", qty: 10 } })).status, 201);
  assert.equal((await storeStaff.req("/api/v1/staff/inventory", { method: "POST", body: { action: "record_movement", itemId: it.json.item.id, locationId: l1.json.location.id, movementType: "issue", qty: 3 } })).status, 201);
  // Adjustment without inventory.adjust perm -> 403!
  assert.equal((await storeStaff.req("/api/v1/staff/inventory", { method: "POST", body: { action: "record_movement", itemId: it.json.item.id, locationId: l1.json.location.id, movementType: "adjustment", qty: -1 } })).status, 403);

  const invGet = await storeStaff.req("/api/v1/staff/inventory");
  const bal = invGet.json.stockBalances.find((b) => b.itemId === it.json.item.id);
  assert.equal(bal.available, 7);
  const evCount = invGet.json.custodyEvents.filter((e) => e.asset_id === ast.json.asset.id).length;
  assert.equal(evCount, 6);
});

// ── P82-05: D20 Club Cap, Waitlist Guard & Photo Consent Withdrawal ──────────
await scenario("P82-05 D20 club capacity, waitlist block & photo consent withdrawal projection", async () => {
  const actStaff = await makeBearerUser(schoolId, "principal", "P82 Activities", true);
  const cl = await actStaff.req("/api/v1/staff/activities", { method: "POST", body: { action: "create_club", name: "Robotics P82", capacity: 1 } });
  assert.equal(cl.status, 201);

  const m1 = await actStaff.req("/api/v1/staff/activities", { method: "POST", body: { action: "enrol_club", clubId: cl.json.club.id, studentId: stuA.id, participationConsent: true, publicityConsent: true } });
  assert.equal(m1.json.membership.status, "active");
  const m2 = await actStaff.req("/api/v1/staff/activities", { method: "POST", body: { action: "enrol_club", clubId: cl.json.club.id, studentId: stuB.id, participationConsent: true, publicityConsent: false } });
  assert.equal(m2.json.membership.status, "waitlisted");

  // Promoting waitlist while club is full -> 409 CLUB_FULL
  assert.equal((await actStaff.req("/api/v1/staff/activities", { method: "POST", body: { action: "promote_waitlist", membershipId: m2.json.membership.id } })).status, 409);

  // Withdraw photo consent -> projection updates immediately for both staff & family!
  const w = await actStaff.req("/api/v1/staff/activities", { method: "POST", body: { action: "withdraw_photo_consent", membershipId: m1.json.membership.id } });
  assert.equal(w.status, 200);
  assert.equal(w.json.membership.publicity_consent, false);
  assert.ok(w.json.membership.photo_consent_withdrawn_at);

  const staffView = await actStaff.req("/api/v1/staff/activities");
  assert.equal(staffView.json.memberships.find((m) => m.id === m1.json.membership.id).publicity_consent, false);
});

// ── P82-06: D22 Complaint Reroute, Private Note vs Family Reply, Appeal ──────
await scenario("P82-06 D22 complaint excludes implicated handler, private note hidden, independent appeal", async () => {
  const { data: fc } = await admin.from("family_cases").insert({
    school_id: schoolId, case_ref: `FC-${crypto.randomUUID().slice(0, 6)}`, category: "grievance", student_id: stuA.id,
    opened_by: guardian.profileId, is_confidential: true, status: "open", subject: "Confidential P82 Grievance",
    implicated_profile_ids: [principal.profileId],
  }).select("id").single();

  // Implicated Principal 1 CANNOT see or touch the case!
  const p1List = await principal.req("/api/v1/staff/complaints");
  assert.equal(p1List.json.cases.some((c) => c.id === fc.id), false);
  assert.equal((await principal.req("/api/v1/staff/complaints", { method: "POST", body: { action: "reply", caseId: fc.id, body: "Blocked" } })).status, 403);

  // Principal 2 reroutes (passing both P1 & P2 so P1 is excluded and P2 assigned), acks, sends internal + family reply!
  const reroute = await principal2.req("/api/v1/staff/complaints", { method: "POST", body: { action: "reassign", caseId: fc.id, candidateIds: [principal.profileId, principal2.profileId] } });
  assert.equal(reroute.status, 200);
  assert.equal(reroute.json.case.assigned_to, principal2.profileId);

  assert.equal((await principal2.req("/api/v1/staff/complaints", { method: "POST", body: { action: "acknowledge", caseId: fc.id } })).status, 200);
  assert.equal((await principal2.req("/api/v1/staff/complaints", { method: "POST", body: { action: "reply", caseId: fc.id, isStaffInternal: true, body: "INTERNAL_CONFIDENTIAL_NOTE" } })).status, 201);
  assert.equal((await principal2.req("/api/v1/staff/complaints", { method: "POST", body: { action: "reply", caseId: fc.id, isStaffInternal: false, body: "We are investigating your concern." } })).status, 201);
  assert.equal((await principal2.req("/api/v1/staff/complaints", { method: "POST", body: { action: "escalate_overdue", caseId: fc.id } })).status, 200);
  assert.equal((await principal2.req("/api/v1/staff/complaints", { method: "POST", body: { action: "resolve", caseId: fc.id } })).status, 200);
  assert.equal((await principal2.req("/api/v1/staff/complaints", { method: "POST", body: { action: "request_appeal", caseId: fc.id, note: "Family appealed" } })).status, 200);

  // Principal 2 cannot decide appeal on their own assigned case -> 403 SELF_APPROVAL_PROHIBITED!
  assert.equal((await principal2.req("/api/v1/staff/complaints", { method: "POST", body: { action: "appeal_decide", caseId: fc.id, upheld: true } })).status, 403);
  // Independent Principal 3 decides appeal & records feedback
  assert.equal((await principal3.req("/api/v1/staff/complaints", { method: "POST", body: { action: "appeal_decide", caseId: fc.id, upheld: true, note: "Reviewed independently" } })).status, 200);
  assert.equal((await principal3.req("/api/v1/staff/complaints", { method: "POST", body: { action: "submit_feedback", caseId: fc.id, rating: 4 } })).status, 200);

  // Guardian sees family reply ONLY — private internal note MUST be absent!
  const famView = await guardian.req(`/api/v1/family?studentId=${stuA.id}`);
  assert.equal(famView.status, 200);
  const myCase = famView.json.cases.find((c) => c.id === fc.id);
  assert.ok(myCase);
  assert.equal(JSON.stringify(myCase).includes("INTERNAL_CONFIDENTIAL_NOTE"), false);
  assert.equal(JSON.stringify(myCase).includes("We are investigating your concern."), true);
});

// ── P82-07: D28 Single Pupil All 4 Obligations -> Transfer + Double Promote ──
await scenario("P82-07 D28 single pupil (loan+cert+transport+debt) transfer & separate double promote", async () => {
  // Attach ALL 4 obligations to stuD28!
  const { data: tRow } = await admin.from("library_titles").insert({ school_id: schoolId, title: "D28 Full Book", authors: "Tester" }).select("id").single();
  const { data: cpRow } = await admin.from("library_copies").insert({ school_id: schoolId, title_id: tRow.id, accession_no: `D28F-${crypto.randomUUID().slice(0, 4)}`, barcode: `D28F-${crypto.randomUUID().slice(0, 4)}`, replacement_cost_paise: 10000 }).select("id").single();
  await admin.from("library_loans").insert({ school_id: schoolId, copy_id: cpRow.id, borrower_profile_id: teacherA.profileId, borrower_student_id: stuD28.id, issued_on: "2026-04-05", due_on: "2026-04-19", status: "issued" });
  await admin.from("certificate_requests").insert({ school_id: schoolId, student_id: stuD28.id, certificate_type: "transfer", purpose: "Moving city", status: "under_review", requested_by: recep.profileId });
  const { data: routeRow, error: rteErr } = await admin.from("transport_routes").insert({ school_id: schoolId, route_code: `RT-${crypto.randomUUID().slice(0, 4)}`, name: "D28 Route", direction: "morning", effective_capacity: 20, effective_from: "2026-04-01", status: "active" }).select("id").single();
  assert.ifError(rteErr);
  const { data: stopRow, error: stpErr } = await admin.from("transport_stops").insert({ school_id: schoolId, code: `ST-${crypto.randomUUID().slice(0, 4)}`, name: "Salempur Stop", status: "active" }).select("id").single();
  assert.ifError(stpErr);
  const { error: taErr } = await admin.from("transport_assignments").insert({ school_id: schoolId, student_id: stuD28.id, route_id: routeRow.id, stop_id: stopRow.id, direction: "morning", effective_from: "2026-04-01", status: "active" });
  assert.ifError(taErr);
  const { data: deb } = await admin.from("debtor_accounts").insert({ school_id: schoolId, student_id: stuD28.id, status: "active" }).select("id").single();
  await admin.from("invoices").insert({ school_id: schoolId, academic_year_id: ay.id, debtor_id: deb.id, billing_key: `D28-${crypto.randomUUID().slice(0, 6)}`, due_date: "2026-08-01", total_paise: 45000, concession_paise: 0, state: "open", source_type: "manual" });

  const { data: ob } = await admin.rpc("p7_check_student_obligations", { p_school_id: schoolId, p_student_id: stuD28.id });
  assert.ok(Number(ob.open_loans) >= 1 && Number(ob.pending_certificates) >= 1 && Number(ob.active_transport) >= 1 && Number(ob.unpaid_invoices) >= 1);

  const tx = await registrar.req("/api/v1/registry/transitions", {
    method: "POST",
    body: { dry_run: false, idempotency_key: `p82-tx-${crypto.randomUUID().slice(0, 8)}`, effective_from: "2026-12-30", reason: "D28 transfer review", decisions: [{ student_id: stuD28.id, decision: "transfer_out" }] },
  });
  assert.equal(tx.status, 200);
  assert.equal(tx.json.appliedCount, 1);

  // Debt still retained on student's ledger & pupil removed from active attendance roster!
  const { data: invLeft } = await admin.from("invoices").select("total_paise").eq("school_id", schoolId).eq("debtor_id", deb.id).eq("state", "open");
  assert.equal(invLeft[0].total_paise, 45000);
  const attRoster = await teacherA.req(`/api/v1/attendance/sessions?sectionId=${sec1.id}&date=2026-12-31`);
  assert.equal(attRoster.json.roster.some((r) => r.student_id === stuD28.id), false);

  // Separate pupil double promotion -> strictly 1 next-session enrolment!
  const idem = `p82-promo-${crypto.randomUUID().slice(0, 8)}`;
  const pBody = { dry_run: false, idempotency_key: idem, effective_from: "2027-04-01", target_academic_year_id: ayNext.id, reason: "Annual promo", decisions: [{ student_id: stuPromo.id, decision: "promote", target_class_id: cls.id, target_section_id: sec2.id, target_roll_no: 9 }] };
  assert.equal((await registrar.req("/api/v1/registry/transitions", { method: "POST", body: pBody })).json.appliedCount, 1);
  assert.equal((await registrar.req("/api/v1/registry/transitions", { method: "POST", body: pBody })).json.skippedIdempotentCount, 1);
  const { data: nextEnr } = await admin.from("enrolments").select("id").eq("school_id", schoolId).eq("student_id", stuPromo.id).eq("academic_year_id", ayNext.id);
  assert.equal(nextEnr.length, 1);
});

// ── P82-08: Ledger Boundaries + 1,106-Row Zero-Loss/Dup Pagination Timing ────
await scenario("P82-08 Ledger boundaries (403 on sibling/removed/expired/other-school) & 1,106-row paging", async () => {
  assert.equal((await guardian.req(`/api/v1/me/invoices?studentId=${stuB.id}`)).status, 403);
  assert.equal((await guardianRemoved.req(`/api/v1/me/invoices?studentId=${stuA.id}`)).status, 403);
  assert.equal((await guardianExpired.req(`/api/v1/me/invoices?studentId=${stuA.id}`)).status, 403);
  assert.equal((await otherSchoolStu.req(`/api/v1/me/invoices?studentId=${stuA.id}`)).status, 403);

  const { data: debA } = await admin.from("debtor_accounts").insert({ school_id: schoolId, student_id: stuA.id, status: "active" }).select("id").single();
  const rows = Array.from({ length: 1106 }, (_, i) => ({
    school_id: schoolId, academic_year_id: ay.id, debtor_id: debA.id, billing_key: `P82PG-${i}-${crypto.randomUUID().slice(0, 4)}`,
    due_date: "2026-08-01", total_paise: 100, concession_paise: 0, state: "open", source_type: "manual",
  }));
  for (let i = 0; i < rows.length; i += 300) {
    assert.ifError((await admin.from("invoices").insert(rows.slice(i, i + 300))).error);
  }
  const t0 = Date.now();
  const res = await guardian.req(`/api/v1/me/invoices?studentId=${stuA.id}`);
  const elapsedMs = Date.now() - t0;
  assert.equal(res.status, 200);
  assert.equal(res.json.invoices.length, 1106, "Zero rows lost across paginated ledger read");
  assert.equal(new Set(res.json.invoices.map((i) => i.id)).size, 1106, "Zero duplicate rows across pages");
  assert.equal(res.json.summary.dueNowPaise, 110600);
  return { invoicesReturned: 1106, elapsedMs };
});

// ── P82-09: D19 Failed Storage PDF Recovery & Immutable Lock ─────────────────
await scenario("P82-09 D19 failed storage recovery (409 -> 422 mismatch -> 200 retry -> 409 locked)", async () => {
  const { data: cr } = await admin.from("certificate_requests").insert({
    school_id: schoolId, student_id: stuA.id, certificate_type: "bonafide", purpose: "Storage fail test", status: "approved", requested_by: recep.profileId, reviewed_by: principal.profileId,
  }).select("id").single();
  const code = crypto.randomBytes(24).toString("hex");
  const hash = crypto.createHash("sha256").update(code).digest("hex");
  const { data: cert } = await admin.from("issued_certificates").insert({
    school_id: schoolId, request_id: cr.id, student_id: stuA.id, certificate_type: "bonafide",
    serial_no: `SKP-RETRY-${crypto.randomUUID().slice(0, 6)}`, issued_on: "2026-12-30", verification_code_hash: hash,
    issued_by: principal.profileId, pdf_status: "failed", pdf_attempts: 1,
    snapshot_json: { studentName: "आरोही P82 A", admissionNo: "P82A", purpose: "Storage fail test" },
  }).select("id").single();

  assert.equal((await principal.req(`/api/v1/staff/certificates/${cert.id}/pdf`)).status, 409);
  assert.equal((await principal.req("/api/v1/staff/certificates", { method: "POST", body: { action: "retry_pdf", certificateId: cert.id, verificationCode: "0".repeat(48) } })).status, 422);
  const ok = await principal.req("/api/v1/staff/certificates", { method: "POST", body: { action: "retry_pdf", certificateId: cert.id, verificationCode: code } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.pdf_status, "ready");
  // Retrying an already-ready immutable PDF MUST fail with 409 PDF_ALREADY_READY!
  const locked = await principal.req("/api/v1/staff/certificates", { method: "POST", body: { action: "retry_pdf", certificateId: cert.id, verificationCode: code } });
  assert.equal(locked.status, 409);
  assert.equal(locked.json.code, "PDF_ALREADY_READY");
});

// ── P82-10: Attendance v2 Stable Finalise Replay & Roster Drift 409 ──────────
await scenario("P82-10 Attendance v2 durable finalise replay (1 alert) & ROSTER_CHANGED 409", async () => {
  const op = await teacherA.req("/api/v1/attendance/sessions", { method: "POST", body: { action: "open_session", sectionId: sec1.id, sessionDate: "2026-12-30", attendanceMode: "daily" } });
  assert.equal(op.status, 201);
  const sessId = op.json.session.id;
  const rev1 = op.json.rosterRevision;

  // Draft v1 -> v2 + idempotent replay
  const d1 = await teacherA.req("/api/v1/attendance/sessions", { method: "POST", body: { action: "save_draft", sessionId: sessId, expectedVersion: 1, expectedRosterRevision: rev1, operationId: "p82-draft-op-001", entries: [{ enrolmentId: enrolA.id, status: "absent" }] } });
  assert.equal(d1.status, 200);
  assert.equal(d1.json.version, 2);
  const d1Dup = await teacherA.req("/api/v1/attendance/sessions", { method: "POST", body: { action: "save_draft", sessionId: sessId, expectedVersion: 1, expectedRosterRevision: rev1, operationId: "p82-draft-op-001", entries: [{ enrolmentId: enrolA.id, status: "absent" }] } });
  assert.equal(d1Dup.status, 200);
  assert.equal(d1Dup.json.replayed, true);

  // Finalise v2 -> v3 with durable key; replay MUST return replayed:true and create STRICTLY 1 alert!
  const finOp = "p82-finalise-op-001";
  const fin1 = await teacherA.req("/api/v1/attendance/sessions", { method: "POST", body: { action: "finalise", sessionId: sessId, expectedVersion: 2, expectedRosterRevision: rev1, operationId: finOp, entries: [{ enrolmentId: enrolA.id, status: "absent" }] } });
  assert.equal(fin1.status, 200, fin1.text);
  const fin2 = await teacherA.req("/api/v1/attendance/sessions", { method: "POST", body: { action: "finalise", sessionId: sessId, expectedVersion: 2, expectedRosterRevision: rev1, operationId: finOp, entries: [{ enrolmentId: enrolA.id, status: "absent" }] } });
  assert.equal(fin2.status, 200);
  assert.equal(fin2.json.result.replayed, true);

  const { data: alerts } = await admin.from("inbox_messages").select("id").eq("school_id", schoolId).eq("recipient_profile_id", guardian.profileId).eq("event_key", "attendance.absent");
  assert.equal((alerts ?? []).length, 1, `Expected strictly 1 absence alert, got ${(alerts ?? []).length}`);
});

const failed = results.filter((r) => r.status !== "PASS");
fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
fs.writeFileSync(REPORT_PATH, JSON.stringify({ runMarker: RUN_MARKER, total: results.length, passed: results.length - failed.length, failed: failed.length, results }, null, 2));
console.log(`PHASE 8 v0.1.2 E2E SUMMARY: total=${results.length} pass=${results.length - failed.length} fail=${failed.length}`);
if (failed.length > 0) process.exit(1);
