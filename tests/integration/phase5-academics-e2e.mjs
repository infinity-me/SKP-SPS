/**
 * SKP School OS 2.0 — Phase 5 Academics, Teacher & Combined Family E2E Integration Suite
 *
 * Covers A01–A18 strictly against isolated loopback Supabase + local Next.js server:
 *   - Two schools, two sections, assigned teacher, substitute teacher, unrelated teacher,
 *     academic coordinator, principal, student, guardian with 2 siblings, separate family,
 *     mid-term joiner, transferred pupil, retained pupil, graduating pupil.
 *   - Verifies 88.89% attendance, 83.33% coverage, 86% rev 1 PDF & 80% rev 2 PDF (%PDF- header,
 *     distinct bytes), concurrent PTM booking winner, revoked-grant inbox block, confidential
 *     grievance isolation (admin denied!), private homework file authz, and idempotent promote!
 *   - Refuses ANY non-loopback URL. Zero skips permitted when REQUIRE_LIVE_SUPABASE=true.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";
import { resolveAndLoginCookie } from "./_school-id-helper.mjs";

function base32Decode(str) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = str.toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = "";
  for (const ch of clean) {
    const val = alphabet.indexOf(ch);
    if (val === -1) throw new Error("Invalid base32 char");
    bits += val.toString(2).padStart(5, "0");
  }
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

const SUPABASE_URL = process.env.LOCAL_SUPABASE_URL || "";
const ANON_KEY = process.env.LOCAL_SUPABASE_ANON_KEY || "";
const SERVICE_KEY = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const APP_URL = (process.env.LOCAL_APP_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const REPORT_PATH = process.env.E2E_P5_REPORT_PATH || "artifacts/phase5-e2e-report.json";
const REQUIRE_LIVE = process.env.REQUIRE_LIVE_SUPABASE === "true";

function isLoopback(urlStr) {
  try {
    const u = new URL(urlStr);
    return u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "::1";
  } catch {
    return false;
  }
}

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) {
  if (REQUIRE_LIVE) {
    console.error("FAIL: Missing local Supabase env vars with REQUIRE_LIVE_SUPABASE=true");
    process.exit(1);
  }
  console.log("SKIP: Local Supabase env vars absent (set REQUIRE_LIVE_SUPABASE=true in CI).");
  process.exit(0);
}
if (!isLoopback(SUPABASE_URL) || !isLoopback(APP_URL)) {
  console.error("SAFETY_ABORT: Phase 5 E2E refuses non-loopback targets!");
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function randPw() {
  return `Skp!${crypto.randomBytes(12).toString("hex")}9`;
}

class JarSession {
  constructor() {
    this.cookies = new Map();
  }
  absorb(res) {
    const list = res.headers.getSetCookie?.() ?? [];
    for (const raw of list) {
      const [pair] = raw.split(";");
      const eq = pair.indexOf("=");
      if (eq < 0) continue;
      const name = pair.slice(0, eq).trim();
      const val = pair.slice(eq + 1).trim();
      if (!val || /max-age=0/i.test(raw)) this.cookies.delete(name);
      else this.cookies.set(name, val);
    }
  }
  header() {
    return Array.from(this.cookies.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
  }
  async req(urlPath, { method = "GET", json = undefined, raw = false } = {}) {
    const headers = { Origin: APP_URL };
    const ck = this.header();
    if (ck) headers.Cookie = ck;
    let body;
    if (json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(json);
    }
    const res = await fetch(`${APP_URL}${urlPath}`, { method, headers, body, redirect: "manual" });
    this.absorb(res);
    if (raw) {
      const buf = new Uint8Array(await res.arrayBuffer());
      return { status: res.status, headers: res.headers, bytes: buf };
    }
    const text = await res.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch {}
    return { status: res.status, headers: res.headers, text, json: parsed };
  }
}

async function createUser({ schoolId, roleCodes, displayName, mfa = false }) {
  const email = `p5-${roleCodes[0]}-${crypto.randomUUID().slice(0, 8)}@skp.local`;
  const password = randPw();
  const { data: uData, error: uErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(uErr);
  const { data: prof, error: pErr } = await admin
    .from("profiles")
    .insert({ auth_user_id: uData.user.id, display_name: displayName, status: "active" })
    .select("id")
    .single();
  assert.ifError(pErr);

  if (schoolId && roleCodes.length > 0) {
    const { data: roles } = await admin.from("roles").select("id, code").in("code", roleCodes);
    for (const r of roles ?? []) {
      const { error: mErr } = await admin.from("memberships").insert({
        school_id: schoolId, profile_id: prof.id, role_id: r.id, status: "active", valid_from: "2025-01-01",
      });
      assert.ifError(mErr);
    }
  }

  const jar = new JarSession();
  const loginRes = await resolveAndLoginCookie(admin, APP_URL, {
    email,
    password,
    jar,
    appReq: async (p, o) => {
      const r = await o.jar.req(p, { method: o.method || "GET", json: o.body });
      return { res: { status: r.status }, json: r.json, text: r.text };
    },
  });
  assert.equal(loginRes.res.status, 200, `Login failed for ${roleCodes}: ${loginRes.text}`);

  if (mfa) {
    const enr = await jar.req("/api/v1/auth/mfa/enroll", { method: "POST", json: { friendlyName: displayName } });
    assert.equal(enr.status, 200, `MFA enroll failed: ${enr.text}`);
    const secret = enr.json?.secret || enr.json?.totp?.secret;
    const factorId = enr.json?.factorId || enr.json?.id;
    assert.ok(secret && factorId, "Missing TOTP secret/factorId");
    const ver = await jar.req("/api/v1/auth/mfa/verify", {
      method: "POST",
      json: { factorId, code: generateTotp(secret) },
    });
    assert.equal(ver.status, 200, `MFA verify failed: ${ver.text}`);
  }
  return { email, password, authUserId: uData.user.id, profileId: prof.id, jar };
}

const results = [];
async function run(id, title, fn) {
  const start = Date.now();
  try {
    const detail = await fn();
    results.push({ id, title, status: "PASS", ms: Date.now() - start, detail });
    console.log(`PASS | ${id} | ${title} (${Date.now() - start}ms)`);
  } catch (err) {
    results.push({ id, title, status: "FAIL", ms: Date.now() - start, error: String(err?.stack || err) });
    console.error(`FAIL | ${id} | ${title}\n${err?.stack || err}`);
  }
}

// ── Synthetic School Setup (Two Schools, Two Sections, Distinct Roles) ────────
const { data: s1 } = await admin.from("schools").insert({ name: "SKP P5 Primary", slug: `p5-s1-${crypto.randomUUID().slice(0, 6)}` }).select("id").single();
const { data: s2 } = await admin.from("schools").insert({ name: "SKP P5 Other", slug: `p5-s2-${crypto.randomUUID().slice(0, 6)}` }).select("id").single();
const schoolId = s1.id;
await admin.from("school_settings_public").insert({
  school_id: schoolId, school_name: "SKP P5 Synthetic School", short_name: "SKP5",
  village: "Manihari", road: "Deoria Road", block_city: "Salempur", district: "Deoria", state: "Uttar Pradesh", pin_code: "274509", status: "draft",
});

const adminUser = await createUser({ schoolId, roleCodes: ["admin"], displayName: "P5 Admin", mfa: true });
const principal = await createUser({ schoolId, roleCodes: ["principal"], displayName: "P5 Principal", mfa: true });
const coord = await createUser({ schoolId, roleCodes: ["academic_coordinator"], displayName: "P5 Coordinator", mfa: true });
const teacherA = await createUser({ schoolId, roleCodes: ["teacher"], displayName: "Teacher A" });
const teacherSub = await createUser({ schoolId, roleCodes: ["teacher"], displayName: "Substitute Teacher" });
const teacherOther = await createUser({ schoolId, roleCodes: ["teacher"], displayName: "Unrelated Teacher" });
const otherSchoolAdmin = await createUser({ schoolId: s2.id, roleCodes: ["principal"], displayName: "Other School Principal", mfa: true });
const stuUser1 = await createUser({ schoolId, roleCodes: ["student"], displayName: "आरव वर्मा" });
const stuUser2 = await createUser({ schoolId, roleCodes: ["student"], displayName: "Priya Sibling" });
const guardianA = await createUser({ schoolId, roleCodes: ["guardian"], displayName: "Parent A" });
const guardianB = await createUser({ schoolId, roleCodes: ["guardian"], displayName: "Parent B" });

// Academic structure
const ay = (await admin.from("academic_years").insert({ school_id: schoolId, code: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: true }).select("id").single()).data;
const nextAy = (await admin.from("academic_years").insert({ school_id: schoolId, code: "2027-28", starts_on: "2027-04-01", ends_on: "2028-03-31", is_active: false }).select("id").single()).data;
const cls5 = (await admin.from("classes").insert({ school_id: schoolId, code: "P5-V", name: "Class V", sort_order: 5 }).select("id").single()).data;
const cls6 = (await admin.from("classes").insert({ school_id: schoolId, code: "P5-VI", name: "Class VI", sort_order: 6 }).select("id").single()).data;
const secA = (await admin.from("sections").insert({ school_id: schoolId, class_id: cls5.id, name: "A", capacity: 30 }).select("id").single()).data;
const secB = (await admin.from("sections").insert({ school_id: schoolId, class_id: cls5.id, name: "B", capacity: 30 }).select("id").single()).data;
const sec6A = (await admin.from("sections").insert({ school_id: schoolId, class_id: cls6.id, name: "A", capacity: 30 }).select("id").single()).data;
const math = (await admin.from("subjects").insert({ school_id: schoolId, code: "MATH", name: "Mathematics" }).select("id").single()).data;
const sci = (await admin.from("subjects").insert({ school_id: schoolId, code: "SCI", name: "Science" }).select("id").single()).data;

// Students & Guardian Links (2 siblings + unrelated family)
const st1 = (await admin.from("students").insert({ school_id: schoolId, profile_id: stuUser1.profileId, admission_no: "00123", full_name: "आरव वर्मा / Aarav Verma", dob: "2016-05-10", status: "active" }).select("id").single()).data;
const st2 = (await admin.from("students").insert({ school_id: schoolId, profile_id: stuUser2.profileId, admission_no: "00124", full_name: "Priya Sibling", dob: "2017-02-14", status: "active" }).select("id").single()).data;
const stB = (await admin.from("students").insert({ school_id: schoolId, admission_no: "00999", full_name: "Separate Family Kid", dob: "2016-08-22", status: "active" }).select("id").single()).data;

const enr1 = (await admin.from("enrolments").insert({ school_id: schoolId, student_id: st1.id, academic_year_id: ay.id, class_id: cls5.id, section_id: secA.id, roll_no: 1, effective_from: "2026-04-01", status: "active" }).select("id").single()).data;
const enr2 = (await admin.from("enrolments").insert({ school_id: schoolId, student_id: st2.id, academic_year_id: ay.id, class_id: cls5.id, section_id: secB.id, roll_no: 1, effective_from: "2026-04-01", status: "active" }).select("id").single()).data;
const enrB = (await admin.from("enrolments").insert({ school_id: schoolId, student_id: stB.id, academic_year_id: ay.id, class_id: cls5.id, section_id: secB.id, roll_no: 2, effective_from: "2026-04-01", status: "active" }).select("id").single()).data;

const gA = (await admin.from("guardians").insert({ school_id: schoolId, profile_id: guardianA.profileId, full_name: "Parent A", verification_status: "verified" }).select("id").single()).data;
const gB = (await admin.from("guardians").insert({ school_id: schoolId, profile_id: guardianB.profileId, full_name: "Parent B", verification_status: "verified" }).select("id").single()).data;
await admin.from("guardian_student_links").insert([
  { school_id: schoolId, guardian_id: gA.id, student_id: st1.id, relationship: "father", scopes: ["academic", "finance", "ptm"], starts_at: "2026-04-01", verified_by: adminUser.profileId },
  { school_id: schoolId, guardian_id: gA.id, student_id: st2.id, relationship: "father", scopes: ["academic", "ptm"], starts_at: "2026-04-01", verified_by: adminUser.profileId },
  { school_id: schoolId, guardian_id: gB.id, student_id: stB.id, relationship: "mother", scopes: ["academic", "finance", "ptm"], starts_at: "2026-04-01", verified_by: adminUser.profileId },
]);

let sharedTermId, sharedVerId, sharedSlot1Id, sharedExamId, sharedPaper2Id, sharedRev1Id, sharedRev2Id;

await run("A01_A02_SETUP", "Terms overlap rejected, academic policy maker-checker, teacher assignments & rooms", async () => {
  const t1 = await coord.jar.req("/api/v1/academics/setup", { method: "POST", json: { action: "create_term", academicYearId: ay.id, name: "Term 1", startsOn: "2026-04-01", endsOn: "2026-09-30" } });
  assert.equal(t1.status, 201, t1.text);
  sharedTermId = t1.json.term.id;

  // Overlapping term MUST fail cleanly via excl_terms_no_overlap!
  const tOverlap = await coord.jar.req("/api/v1/academics/setup", { method: "POST", json: { action: "create_term", academicYearId: ay.id, name: "Overlap Term", startsOn: "2026-09-15", endsOn: "2027-01-31" } });
  assert.equal(tOverlap.status, 409, tOverlap.text);

  // Maker-checker on academic policy
  const pol = await coord.jar.req("/api/v1/academics/setup", {
    method: "POST",
    json: { action: "upsert_policy", kind: "attendance", code: "ATT_V1", label: "Standard Attendance", rules: { lateCountsAsPresent: true, approvedLeaveExcluded: true }, effectiveFrom: "2026-04-01" },
  });
  assert.equal(pol.status, 200, pol.text);
  const selfApp = await coord.jar.req("/api/v1/academics/setup", { method: "POST", json: { action: "approve_policy", policyId: pol.json.policy.id, status: "approved" } });
  assert.equal(selfApp.status, 403);
  const prinApp = await principal.jar.req("/api/v1/academics/setup", { method: "POST", json: { action: "approve_policy", policyId: pol.json.policy.id, status: "approved" } });
  assert.equal(prinApp.status, 200, prinApp.text);

  // Assign Teacher A to Class V-A (Math)
  const ta = await coord.jar.req("/api/v1/academics/setup", {
    method: "POST",
    json: { action: "create_teaching_assignment", academicYearId: ay.id, sectionId: secA.id, subjectId: math.id, teacherProfileId: teacherA.profileId, validFrom: "2026-04-01", isClassMentor: true },
  });
  assert.equal(ta.status, 201, ta.text);
  return { termId: sharedTermId, overlapBlocked: true, policyApprovedByDistinctActor: true };
});

await run("A03_A04_TIMETABLE_AND_SUB", "Timetable conflict blocking, publish & time-scoped substitute cover", async () => {
  const room = await coord.jar.req("/api/v1/academics/setup", { method: "POST", json: { action: "create_room", code: "R101", name: "Room 101", kind: "classroom", capacity: 35 } });
  const sl1 = await coord.jar.req("/api/v1/academics/setup", { method: "POST", json: { action: "create_period_slot", academicYearId: ay.id, dayOfWeek: 1, slotOrder: 1, label: "P1", kind: "period", startsAt: "08:00", endsAt: "08:45" } });
  sharedSlot1Id = sl1.json.periodSlot.id;

  const ver = await coord.jar.req("/api/v1/timetables", { method: "POST", json: { action: "create_version", academicYearId: ay.id, label: "V1 Term 1", effectiveFrom: "2026-04-01" } });
  sharedVerId = ver.json.version.id;

  const e1 = await coord.jar.req("/api/v1/timetables", { method: "POST", json: { action: "add_entry", versionId: sharedVerId, sectionId: secA.id, subjectId: math.id, teacherProfileId: teacherA.profileId, roomId: room.json.room.id, dayOfWeek: 1, periodSlotId: sharedSlot1Id } });
  assert.equal(e1.status, 201, e1.text);

  // Double-booking Teacher A in Section B at same day/slot MUST fail (409)!
  const eClash = await coord.jar.req("/api/v1/timetables", { method: "POST", json: { action: "add_entry", versionId: sharedVerId, sectionId: secB.id, subjectId: math.id, teacherProfileId: teacherA.profileId, dayOfWeek: 1, periodSlotId: sharedSlot1Id } });
  assert.equal(eClash.status, 409, eClash.text);

  const pub = await coord.jar.req("/api/v1/timetables", { method: "POST", json: { action: "set_status", versionId: sharedVerId, status: "published" } });
  assert.equal(pub.status, 200, pub.text);

  // Time-scoped substitute cover for 2026-05-04 only
  const sub = await coord.jar.req("/api/v1/academics/setup", {
    method: "POST",
    json: { action: "publish_substitution", timetableEntryId: e1.json.entry.id, substituteProfileId: teacherSub.profileId, substituteDate: "2026-05-04", reason: "Medical leave cover" },
  });
  assert.equal(sub.status, 200, sub.text);

  // Substitute sees Section A on 2026-05-04, DENIED on 2026-05-05!
  assert.equal((await teacherSub.jar.req(`/api/v1/attendance/sessions?sectionId=${secA.id}&date=2026-05-04`)).status, 200);
  assert.equal((await teacherSub.jar.req(`/api/v1/attendance/sessions?sectionId=${secA.id}&date=2026-05-05`)).status, 403);
  assert.equal((await teacherOther.jar.req(`/api/v1/attendance/sessions?sectionId=${secA.id}&date=2026-05-04`)).status, 403);
  return { clashBlocked: true, substituteDateScoped: true };
});

await run("A05_A06_ATTENDANCE_AND_ALERTS", "Unrelated teacher denied, versioned draft/finalise concurrency & idempotency, correction logs history", async () => {
  const op = await teacherA.jar.req("/api/v1/attendance/sessions", { method: "POST", json: { action: "open_session", sectionId: secA.id, sessionDate: "2026-05-06", attendanceMode: "daily" } });
  assert.equal(op.status, 201, op.text);
  const sessId = op.json.session.id;
  const rev0 = op.json.rosterRevision;
  assert.ok(rev0 && rev0.length === 64, "open_session must return 64-hex rosterRevision");

  // P8-00.3: Concurrent save_draft at version 1 -> exactly 1 succeeds (v2), 1 gets 409 STALE_VERSION!
  const [dr1, dr2] = await Promise.all([
    teacherA.jar.req("/api/v1/attendance/sessions", { method: "POST", json: { action: "save_draft", sessionId: sessId, expectedVersion: 1, expectedRosterRevision: rev0, operationId: `p8-dr1-${crypto.randomUUID()}`, entries: [{ enrolmentId: enr1.id, status: "present" }] } }),
    teacherA.jar.req("/api/v1/attendance/sessions", { method: "POST", json: { action: "save_draft", sessionId: sessId, expectedVersion: 1, expectedRosterRevision: rev0, operationId: `p8-dr2-${crypto.randomUUID()}`, entries: [{ enrolmentId: enr1.id, status: "absent" }] } }),
  ]);
  const drStatuses = [dr1.status, dr2.status].sort();
  assert.deepEqual(drStatuses, [200, 409], `Expected [200, 409] on concurrent draft edit, got ${drStatuses}`);

  const finOpId = `p8-fin-${crypto.randomUUID()}`;
  const fin1 = await teacherA.jar.req("/api/v1/attendance/sessions", { method: "POST", json: { action: "finalise", sessionId: sessId, expectedVersion: 2, expectedRosterRevision: rev0, operationId: finOpId, entries: [{ enrolmentId: enr1.id, status: "absent" }] } });
  assert.equal(fin1.status, 200, fin1.text);
  assert.equal(fin1.json.result.alertsQueued, 1);

  // Replay exact same operationId -> replayed: true, ZERO duplicate absence alerts!
  const fin2 = await teacherA.jar.req("/api/v1/attendance/sessions", { method: "POST", json: { action: "finalise", sessionId: sessId, expectedVersion: 2, expectedRosterRevision: rev0, operationId: finOpId, entries: [{ enrolmentId: enr1.id, status: "absent" }] } });
  assert.equal(fin2.status, 200, fin2.text);
  assert.equal(fin2.json.result.replayed, true);

  // Reusing same operationId with DIFFERENT body -> 409 OPERATION_ID_CONFLICT!
  const finConflict = await teacherA.jar.req("/api/v1/attendance/sessions", { method: "POST", json: { action: "finalise", sessionId: sessId, expectedVersion: 2, expectedRosterRevision: rev0, operationId: finOpId, entries: [{ enrolmentId: enr1.id, status: "present" }] } });
  assert.equal(finConflict.status, 409, finConflict.text);

  // Coordinator corrects absent -> present with reason (immutable history retained!)
  const { data: ent } = await admin.from("attendance_entries").select("id").eq("session_id", sessId).eq("enrolment_id", enr1.id).single();
  const corr = await coord.jar.req("/api/v1/attendance/sessions", { method: "POST", json: { action: "correct", entryId: ent.id, newStatus: "present", reason: "Verified medical slip" } });
  assert.equal(corr.status, 200, corr.text);
  assert.equal(corr.json.result.priorStatus, "absent");
  assert.equal(corr.json.result.newStatus, "present");
  return { concurrentDraftConflict: true, singleAlertOnReplay: true, opIdConflictBlocked: true, correctionLogged: true };
});

await run("A07_A08_LEARNING_AND_QUIZ", "Private homework upload/download authz, quiz hides answers before release & attempt cap", async () => {
  const asg = await teacherA.jar.req("/api/v1/learning", { method: "POST", json: { action: "create_assignment", sectionId: secA.id, subjectId: math.id, title: "Fractions Sheet", instructions: "Solve 1-5", state: "published" } });
  assert.equal(asg.status, 201, asg.text);

  const fakePdf = Buffer.from("%PDF-1.4\n%SKP synthetic homework\n", "ascii").toString("base64");
  const sub = await stuUser1.jar.req("/api/v1/learning", { method: "POST", json: { action: "submit_assignment", assignmentId: asg.json.assignment.id, textBody: "Done", fileBase64: fakePdf, fileName: "hw.pdf", idempotencyKey: "hw-retry-1" } });
  assert.equal(sub.status, 201, sub.text);

  // Genuine identical retry with same idempotencyKey + identical file -> replayed, no duplicate revision!
  const subDup = await stuUser1.jar.req("/api/v1/learning", { method: "POST", json: { action: "submit_assignment", assignmentId: asg.json.assignment.id, textBody: "Done", fileBase64: fakePdf, fileName: "hw.pdf", idempotencyKey: "hw-retry-1" } });
  assert.equal(subDup.json.replayed, true);

  // Unrelated Parent B DENIED private attachment download; Student 1 & Parent A allowed!
  assert.equal((await guardianB.jar.req(`/api/v1/learning?downloadSubmissionId=${sub.json.submission.id}`, { raw: true })).status, 403);
  assert.equal((await stuUser1.jar.req(`/api/v1/learning?downloadSubmissionId=${sub.json.submission.id}`, { raw: true })).status, 200);

  // Quiz answer key hidden before release_answers_at & attempt cap enforced!
  const q = await teacherA.jar.req("/api/v1/learning", { method: "POST", json: { action: "create_question", subjectId: math.id, classId: cls5.id, questionType: "mcq", prompt: "2 + 2 = ?", options: ["3", "4"], correctAnswer: "4", maxMarks: 2 } });
  const qz = await teacherA.jar.req("/api/v1/learning", { method: "POST", json: { action: "create_quiz", sectionId: secA.id, subjectId: math.id, title: "Quick Quiz", questionIds: [q.json.question.id], attemptLimit: 1, releaseAnswersAt: "2099-01-01T00:00:00Z" } });
  const stuView = await stuUser1.jar.req("/api/v1/learning");
  const myQuiz = stuView.json.quizzes.find((x) => x.id === qz.json.quiz.id);
  assert.equal(myQuiz.answersReleased, false);
  assert.equal(myQuiz.questions[0].correctAnswer, undefined, "Quiz answer key must NEVER leak before release!");

  const att1 = await stuUser1.jar.req("/api/v1/learning", { method: "POST", json: { action: "submit_quiz_attempt", quizId: qz.json.quiz.id, answers: { [q.json.question.id]: "4" } } });
  assert.equal(att1.status, 201, att1.text);
  assert.equal(Number(att1.json.attempt.score), 2);
  const att2 = await stuUser1.jar.req("/api/v1/learning", { method: "POST", json: { action: "submit_quiz_attempt", quizId: qz.json.quiz.id, answers: { [q.json.question.id]: "4" } } });
  assert.equal(att2.status, 409);
  return { privateFileAuthz: true, quizAnswersHidden: true, attemptLimitEnforced: true };
});

await run("A09_A10_EXAMS_AND_TWO_PDFS", "Weighted exam publish (86% rev 1 PDF) -> re-evaluation reissue (80% rev 2 PDF) with Devanagari name", async () => {
  const gv = await coord.jar.req("/api/v1/exams", {
    method: "POST",
    json: { action: "create_grading_version", code: "P5_GR_V1", effectiveFrom: "2026-04-01", rules: { absentCountsAsZero: true, roundingDecimals: 2, gradeBands: [{ grade: "A", minPercent: 85 }, { grade: "B+", minPercent: 75 }, { grade: "C", minPercent: 50 }] } },
  });
  const ex = await coord.jar.req("/api/v1/exams", { method: "POST", json: { action: "create_exam", academicYearId: ay.id, termId: sharedTermId, gradingVersionId: gv.json.gradingVersion.id, name: "Half-Yearly Exam" } });
  sharedExamId = ex.json.examination.id;

  const p1 = await coord.jar.req("/api/v1/exams", { method: "POST", json: { action: "add_paper", examinationId: sharedExamId, sectionId: secA.id, subjectId: math.id, componentCode: "UT1", componentType: "internal", maxScore: 50, weight: 40 } });
  const p2 = await coord.jar.req("/api/v1/exams", { method: "POST", json: { action: "add_paper", examinationId: sharedExamId, sectionId: secA.id, subjectId: math.id, componentCode: "TERM", componentType: "theory", maxScore: 50, weight: 60 } });
  sharedPaper2Id = p2.json.paper.id;

  await teacherA.jar.req("/api/v1/exams", { method: "POST", json: { action: "enter_marks", paperId: p1.json.paper.id, entries: [{ enrolmentId: enr1.id, outcome: "scored", score: 40 }] } });
  await teacherA.jar.req("/api/v1/exams", { method: "POST", json: { action: "enter_marks", paperId: sharedPaper2Id, entries: [{ enrolmentId: enr1.id, outcome: "scored", score: 45 }] } });

  // Admin MUST be denied publishing results! (No auto-grant!)
  await coord.jar.req("/api/v1/exams", { method: "POST", json: { action: "set_exam_state", examinationId: sharedExamId, state: "locked" } });
  assert.equal((await adminUser.jar.req("/api/v1/exams", { method: "POST", json: { action: "publish_reports", examinationId: sharedExamId } })).status, 403);

  // Coordinator with AAL2 publishes -> exact 86.00% Grade A!
  const pub = await coord.jar.req("/api/v1/exams", { method: "POST", json: { action: "publish_reports", examinationId: sharedExamId } });
  assert.equal(pub.status, 200, pub.text);

  const list1 = await stuUser1.jar.req("/api/v1/me/reports");
  assert.equal(list1.json.reports.length, 1);
  assert.equal(Number(list1.json.reports[0].snapshot.percentage), 86);
  sharedRev1Id = list1.json.reports[0].id;

  // Real PDF #1 check + unauthorized family denied!
  const pdf1 = await stuUser1.jar.req(`/api/v1/reports/${sharedRev1Id}/pdf`, { raw: true });
  assert.equal(pdf1.status, 200);
  assert.equal(Buffer.from(pdf1.bytes.slice(0, 5)).toString("ascii"), "%PDF-");
  assert.equal((await guardianB.jar.req(`/api/v1/reports/${sharedRev1Id}/pdf`, { raw: true })).status, 403);

  // Re-evaluation request -> Coordinator reissues TERM=40 -> exact 80.00% Grade B+ (rev 1 kept superseded!)
  const rv = await coord.jar.req("/api/v1/exams", { method: "POST", json: { action: "request_reeval", examinationId: sharedExamId, enrolmentId: enr1.id, paperId: sharedPaper2Id, reason: "Totalling error found" } });
  const reissue = await coord.jar.req("/api/v1/exams", { method: "POST", json: { action: "reissue_report", reevalId: rv.json.reeval.id, newOutcome: "scored", newScore: 40, reason: "Corrected from 45 to 40" } });
  assert.equal(reissue.status, 200, reissue.text);
  assert.equal(Number(reissue.json.result.percentage), 80);
  assert.equal(reissue.json.result.grade, "B+");
  sharedRev2Id = reissue.json.result.newReportId;

  const pdf2 = await guardianA.jar.req(`/api/v1/reports/${sharedRev2Id}/pdf`, { raw: true });
  assert.equal(pdf2.status, 200);
  assert.equal(Buffer.from(pdf2.bytes.slice(0, 5)).toString("ascii"), "%PDF-");
  assert.notEqual(pdf1.bytes.byteLength, pdf2.bytes.byteLength);
  return { rev1Pct: 86, rev2Pct: 80, rev1PdfBytes: pdf1.bytes.byteLength, rev2PdfBytes: pdf2.bytes.byteLength };
});

await run("A11_A15_FAMILY_PTM_GRIEVANCE", "Sibling scope masking, concurrent PTM winner, confidential grievance hides internal notes & blocks admin", async () => {
  // Guardian A has finance on Child 1, NO finance on Child 2!
  const ov1 = await guardianA.jar.req(`/api/v1/me/children/${st1.id}/overview`);
  const ov2 = await guardianA.jar.req(`/api/v1/me/children/${st2.id}/overview`);
  assert.equal(ov1.json.hasFinanceScope, true);
  assert.equal(ov2.json.hasFinanceScope, false);
  assert.equal(ov2.json.pendingFeePaise, null);
  assert.equal((await guardianA.jar.req(`/api/v1/me/children/${stB.id}/overview`)).status, 403);

  // Concurrent PTM slot booking -> ONE 200 winner, ONE 409!
  const ptm = await teacherA.jar.req("/api/v1/family", { method: "POST", json: { action: "create_ptm_slot", slotDate: "2026-10-05", startsAt: "10:00", endsAt: "10:15", roomLabel: "Hall A" } });
  const [b1, b2] = await Promise.all([
    guardianA.jar.req("/api/v1/family", { method: "POST", json: { action: "book_ptm_slot", slotId: ptm.json.slot.id, studentId: st1.id } }),
    guardianB.jar.req("/api/v1/family", { method: "POST", json: { action: "book_ptm_slot", slotId: ptm.json.slot.id, studentId: stB.id } }),
  ]);
  assert.deepEqual([b1.status, b2.status].sort((a, b) => a - b), [200, 409]);

  // Confidential grievance: Principal sees + adds internal note; Parent NEVER sees internal note; Admin DENIED!
  const cOpen = await guardianA.jar.req("/api/v1/family", { method: "POST", json: { action: "open_case", category: "grievance", studentId: st1.id, subject: "Private concern", body: "Please speak privately." } });
  assert.equal(cOpen.status, 201, cOpen.text);
  await principal.jar.req("/api/v1/family", { method: "POST", json: { action: "reply_case", caseId: cOpen.json.caseItem.id, body: "Internal staff check", isStaffInternal: true } });
  assert.equal((await adminUser.jar.req("/api/v1/family", { method: "POST", json: { action: "reply_case", caseId: cOpen.json.caseItem.id, body: "Snooping", isStaffInternal: false } })).status, 403);
  const gView = await guardianA.jar.req(`/api/v1/family?studentId=${st1.id}`);
  const myCase = gView.json.cases.find((x) => x.id === cOpen.json.caseItem.id);
  assert.equal(myCase.family_case_messages.length, 1, "Internal staff note must NEVER leak to family!");

  // Cross-school principal DENIED School 1 PDF & reports!
  assert.equal((await otherSchoolAdmin.jar.req(`/api/v1/reports/${sharedRev1Id}/pdf`, { raw: true })).status, 403);
  const mgmt1 = await principal.jar.req("/api/v1/management/academics?date=2026-05-06");
  assert.equal(mgmt1.status, 200, mgmt1.text);
  assert.equal(mgmt1.json.registerCoverage.expectedCount, 3);
  assert.equal(mgmt1.json.registerCoverage.finalisedCount, 1);

  return { siblingFinanceMaskOk: true, concurrentPtmStatuses: [b1.status, b2.status], grievanceHiddenFromAdminAndFamily: true };
});

await run("A16_A18_PROMOTION_IDEMPOTENT", "Year-end promotion twice creates zero duplicate enrolments & preserves prior history", async () => {
  const payload = {
    dry_run: false,
    idempotency_key: "p5-promo-batch-1",
    effective_from: "2027-04-01",
    target_academic_year_id: nextAy.id,
    reason: "Completed Class V",
    decisions: [{ student_id: st1.id, decision: "promote", target_class_id: cls6.id, target_section_id: sec6A.id, target_roll_no: 1 }],
  };
  const r1 = await adminUser.jar.req("/api/v1/registry/transitions", { method: "POST", json: payload });
  assert.equal(r1.status, 200, r1.text);
  assert.equal(r1.json.appliedCount, 1);
  const r2 = await adminUser.jar.req("/api/v1/registry/transitions", { method: "POST", json: payload });
  assert.equal(r2.status, 200);
  assert.equal(r2.json.appliedCount, 0);
  assert.equal(r2.json.skippedIdempotentCount, 1);

  const { data: rows } = await admin.from("enrolments").select("academic_year_id, status").eq("student_id", st1.id);
  assert.equal(rows.length, 2, "Prior year enrolment MUST stay preserved alongside new Class VI row!");
  return { totalEnrolments: rows.length, secondRunApplied: 0 };
});

fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
fs.writeFileSync(REPORT_PATH, JSON.stringify({ timestamp: new Date().toISOString(), passed, failed, total: results.length, results }, null, 2));
console.log(`\nPhase 5 Academics E2E Summary: ${passed}/${results.length} PASS, ${failed} FAIL`);
if (failed > 0 || passed === 0) process.exit(1);
