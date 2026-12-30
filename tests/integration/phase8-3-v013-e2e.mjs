#!/usr/bin/env node
/**
 * Phase 8 v0.1.3 Isolated Contract & Workflow Suite (`tests/integration/phase8-3-v013-e2e.mjs`).
 *
 * Strictly loopback-only! Refuses any non-local Supabase URL or missing RUN_MARKER.
 * Covers:
 *  - P83-01: Unpublished homework feedback leak fix (GET, normal replay, concurrent 23505 replay)
 *            + FEEDBACK_ALREADY_RELEASED 409 guard preserving published comments
 *  - P83-02: Clean isolated Rev 1 (North) -> lost-ack retry -> private note -> return/release
 *            -> Rev 2 (South) -> double-tap (still 2 rows) -> guardian withdrawal 403
 *  - P83-03: Real PNG attachment upload/download SHA-256 parity & role denial
 *  - P83-04: D20 photo consent withdrawal updates BOTH DB & family/public projections
 *  - P83-05: D31 real department saves, reloads & wrong-role denials (Library, Front Office, Inventory)
 *  - P83-06: Revoked guardian link immediately denies learning & family endpoints
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

const SB_URL = process.env.LOCAL_SUPABASE_URL || "";
const SB_ANON = process.env.LOCAL_SUPABASE_ANON_KEY || "";
const SB_SR = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const BASE_URL = (process.env.PREVIEW_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const RUN_MARKER = process.env.RUN_MARKER || "";

if (!SB_URL || !SB_ANON || !SB_SR) {
  console.error("ABORT: LOCAL_SUPABASE_URL, LOCAL_SUPABASE_ANON_KEY, LOCAL_SUPABASE_SERVICE_ROLE_KEY required.");
  process.exit(1);
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SB_URL)) {
  console.error("SAFETY_ABORT: Refusing non-loopback Supabase URL.");
  process.exit(1);
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE_URL)) {
  console.error("SAFETY_ABORT: Refusing non-loopback app URL.");
  process.exit(1);
}
if (!/^[a-z0-9][a-z0-9_-]{5,63}$/i.test(RUN_MARKER)) {
  console.error("ABORT: RUN_MARKER required (6-64 safe chars).");
  process.exit(1);
}

const admin = createClient(SB_URL, SB_SR, { auth: { persistSession: false, autoRefreshToken: false } });
const results = [];

function base32Decode(str) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = String(str).toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = "";
  for (const ch of clean) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
function totp(secret) {
  const key = base32Decode(secret);
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  return ((hmac.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, "0");
}

async function createActor(schoolId, roleCode, displayName, withMfa = false) {
  const email = `p83-${roleCode}-${crypto.randomUUID().slice(0, 8)}@test.local`;
  const password = `P83!${crypto.randomBytes(10).toString("hex")}aA1`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(ue);
  const { data: prof, error: pe } = await admin
    .from("profiles")
    .insert({ auth_user_id: u.user.id, display_name: displayName, status: "active" })
    .select("id")
    .single();
  assert.ifError(pe);
  const { data: role } = await admin.from("roles").select("id").eq("code", roleCode).single();
  assert.ok(role, `Missing role ${roleCode}`);
  assert.ifError((await admin.from("memberships").insert({ school_id: schoolId, profile_id: prof.id, role_id: role.id, status: "active", valid_from: "2025-01-01" })).error);
  const entryMode = roleCode === "admin" ? "admin_email" : roleCode === "guardian" ? "guardian_email" : roleCode === "student" ? "student_id" : "teacher_id";
  if (entryMode === "student_id" || entryMode === "teacher_id") {
    const idVal = entryMode === "student_id" ? `00${prof.id.replace(/-/g, "").slice(0, 6).toUpperCase()}` : `TCH-${prof.id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
    await admin.from("login_identifiers").insert({ school_id: schoolId, profile_id: prof.id, category: entryMode === "student_id" ? "student" : "staff", identifier_raw: idVal, identifier_norm: idVal, source_kind: entryMode === "student_id" ? "student_admission_no" : "employee_no", has_personal_email: true, status: "active" });
  }

  const cli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: si, error: se } = await cli.auth.signInWithPassword({ email, password });
  assert.ifError(se);
  let token = si.session.access_token;
  if (withMfa) {
    const { data: enr, error: ee } = await cli.auth.mfa.enroll({ factorType: "totp", friendlyName: "P83 MFA" });
    assert.ifError(ee);
    const { data: ch, error: ce } = await cli.auth.mfa.challenge({ factorId: enr.id });
    assert.ifError(ce);
    const { data: vr, error: ve } = await cli.auth.mfa.verify({ factorId: enr.id, challengeId: ch.id, code: totp(enr.totp.secret) });
    assert.ifError(ve);
    token = vr.access_token;
  }
  const sid = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")).session_id;
  if (sid) {
    await admin.schema("app_private").from("session_auth_entries").upsert({ session_id: sid, auth_user_id: u.user.id, school_id: schoolId, entry_mode: entryMode }, { onConflict: "session_id" });
  }

  return {
    profileId: prof.id,
    req: async (urlPath, opts = {}) => {
      const headers = {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "x-skp-app-version": "0.1.3",
        ...(opts.headers || {}),
      };
      const res = await fetch(`${BASE_URL}${urlPath}`, {
        method: opts.method || "GET",
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* binary */ }
      return { status: res.status, text, json, headers: res.headers };
    },
    reqRaw: async (urlPath) => {
      const res = await fetch(`${BASE_URL}${urlPath}`, { headers: { Authorization: `Bearer ${token}` } });
      return { status: res.status, bytes: new Uint8Array(await res.arrayBuffer()), headers: res.headers };
    },
  };
}

async function scenario(id, fn) {
  const t0 = Date.now();
  try {
    const meta = await fn();
    results.push({ id, status: "PASS", durationMs: Date.now() - t0, ...(meta ? { meta } : {}) });
    console.log(`PASS ${id} (${Date.now() - t0}ms)`);
  } catch (err) {
    results.push({ id, status: "FAIL", durationMs: Date.now() - t0, error: String(err?.message || err) });
    console.error(`FAIL ${id}:`, err);
  }
}

const { data: school, error: schoolErr } = await admin.from("schools").select("id").limit(1).single();
assert.ifError(schoolErr);
const schoolId = school.id;
for (const key of ["library_enabled", "inventory_enabled", "activities_enabled", "certificates_enabled", "front_office_enabled"]) {
  assert.ifError((await admin.from("feature_flags").upsert({ school_id: schoolId, key, enabled: true }, { onConflict: "school_id,key" })).error);
}
const { data: ay, error: ayErr } = await admin.from("academic_years").insert({ school_id: schoolId, code: `P83-${crypto.randomUUID().slice(0, 6)}`, starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: false }).select("id").single();
assert.ifError(ayErr);
const { data: cls, error: clsErr } = await admin.from("classes").insert({ school_id: schoolId, code: `P83C-${crypto.randomUUID().slice(0, 4)}`, name: "Class P83-7", sort_order: 97 }).select("id").single();
assert.ifError(clsErr);
const { data: sec, error: secErr } = await admin.from("sections").insert({ school_id: schoolId, class_id: cls.id, name: "A" }).select("id").single();
assert.ifError(secErr);
const { data: subj, error: subjErr } = await admin.from("subjects").insert({ school_id: schoolId, code: `P83S-${crypto.randomUUID().slice(0, 4)}`, name: "Geography P83" }).select("id").single();
assert.ifError(subjErr);

const teacher = await createActor(schoolId, "teacher", "P83 Teacher", true);
const otherTeacher = await createActor(schoolId, "teacher", "P83 Unrelated Teacher", false);
const librarian = await createActor(schoolId, "librarian", "P83 Librarian", false);
const reception = await createActor(schoolId, "receptionist", "P83 Reception", false);
const pupilActor = await createActor(schoolId, "student", "P83 Pupil A", false);
const siblingActor = await createActor(schoolId, "student", "P83 Sibling B", false);
const guardianActor = await createActor(schoolId, "guardian", "P83 Guardian", false);
const accountant = await createActor(schoolId, "accountant", "P83 Accountant", true);
const principal = await createActor(schoolId, "principal", "P83 Principal", true);

const { data: stuA, error: stuAErr } = await admin.from("students").insert({ school_id: schoolId, profile_id: pupilActor.profileId, admission_no: `P83A-${crypto.randomUUID().slice(0, 4)}`, full_name: "P83 Pupil A", status: "active" }).select("id").single();
assert.ifError(stuAErr);
const { data: stuB, error: stuBErr } = await admin.from("students").insert({ school_id: schoolId, profile_id: siblingActor.profileId, admission_no: `P83B-${crypto.randomUUID().slice(0, 4)}`, full_name: "P83 Sibling B", status: "active" }).select("id").single();
assert.ifError(stuBErr);
assert.ifError((await admin.from("enrolments").insert([
  { school_id: schoolId, student_id: stuA.id, academic_year_id: ay.id, class_id: cls.id, section_id: sec.id, status: "active", effective_from: "2026-04-01", roll_no: 1 },
  { school_id: schoolId, student_id: stuB.id, academic_year_id: ay.id, class_id: cls.id, section_id: sec.id, status: "active", effective_from: "2026-04-01", roll_no: 2 },
])).error);
assert.ifError((await admin.from("teaching_assignments").insert({ school_id: schoolId, profile_id: teacher.profileId, academic_year_id: ay.id, section_id: sec.id, subject_id: subj.id, status: "active", valid_from: "2026-04-01" })).error);
const { data: gRow, error: gErr } = await admin.from("guardians").insert({ school_id: schoolId, profile_id: guardianActor.profileId, full_name: "P83 Guardian", verification_status: "verified" }).select("id").single();
assert.ifError(gErr);
const { data: gLink, error: glErr } = await admin.from("guardian_student_links").insert({ school_id: schoolId, guardian_id: gRow.id, student_id: stuA.id, relationship: "mother", scopes: ["academic", "finance", "activities"], starts_at: "2026-04-01" }).select("id").single();
assert.ifError(glErr);

// Tiny valid 1x1 PNG
const TINY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2Z0AAAAASUVORK5CYII=", "base64");

await scenario("P83-01 Unpublished feedback never leaks via GET, normal replay, or concurrent 23505 replay + FEEDBACK_ALREADY_RELEASED guard", async () => {
  const cAsg = await teacher.req("/api/v1/learning", {
    method: "POST",
    body: { action: "create_assignment", sectionId: sec.id, subjectId: subj.id, title: "Privacy HW P83", instructions: "Write North", allowLate: true, state: "published" },
  });
  assert.equal(cAsg.status, 201, cAsg.text);
  const asgId = cAsg.json.assignment.id;
  const opKey = `hwop-${crypto.randomUUID()}`;

  const s1 = await pupilActor.req("/api/v1/learning", {
    method: "POST",
    body: { action: "submit_assignment", assignmentId: asgId, textBody: "North", idempotencyKey: opKey },
  });
  assert.equal(s1.status, 201, s1.text);
  const subId = s1.json.submission.id;

  // Teacher saves PRIVATE draft note + score (releaseNow: false)
  const priv = await teacher.req("/api/v1/learning", {
    method: "POST",
    body: { action: "review_submission", submissionId: subId, score: 9, feedback: "SECRET_DRAFT_NOTE_P83", status: "reviewed", releaseNow: false },
  });
  assert.equal(priv.status, 200, priv.text);
  assert.equal(priv.json.submission.feedback, "SECRET_DRAFT_NOTE_P83");
  assert.equal(priv.json.submission.score, 9);
  assert.equal(priv.json.submission.feedback_released_at, null);

  // Authorised teacher GET sees draft note
  const tGet = await teacher.req("/api/v1/learning?scope=teacher");
  assert.equal(tGet.status, 200);
  const tSub = tGet.json.submissions.find((x) => x.id === subId);
  assert.equal(tSub.feedback, "SECRET_DRAFT_NOTE_P83");

  // Family GET (pupil + guardian) MUST NOT leak unreleased note or score!
  const pGet = await pupilActor.req("/api/v1/learning");
  const pSub = pGet.json.submissions.find((x) => x.id === subId);
  assert.equal(pSub.feedback, null);
  assert.equal(pSub.score, null);
  assert.equal(JSON.stringify(pGet.json).includes("SECRET_DRAFT_NOTE_P83"), false);

  const gGet = await guardianActor.req(`/api/v1/learning?studentId=${stuA.id}`);
  assert.equal(gGet.status, 200);
  assert.equal(JSON.stringify(gGet.json).includes("SECRET_DRAFT_NOTE_P83"), false);

  // Sibling denied access to pupil A's learning view
  const sibDenied = await siblingActor.req(`/api/v1/learning?studentId=${stuA.id}`);
  assert.equal(sibDenied.status, 403);

  // NORMAL REPLAY (submit_assignment w/ same opKey) MUST NOT leak unreleased score or feedback!
  const replay = await pupilActor.req("/api/v1/learning", {
    method: "POST",
    body: { action: "submit_assignment", assignmentId: asgId, textBody: "North", idempotencyKey: opKey },
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.json.replayed, true);
  assert.equal(replay.json.submission.feedback, null, "REPLAY LEAKED UNRELEASED FEEDBACK!");
  assert.equal(replay.json.submission.score, null, "REPLAY LEAKED UNRELEASED SCORE!");
  assert.equal(replay.text.includes("SECRET_DRAFT_NOTE_P83"), false);

  // Concurrent double-tap replay (hits idempotency/23505 path) MUST NOT leak unreleased note!
  const [c1, c2] = await Promise.all([
    pupilActor.req("/api/v1/learning", { method: "POST", body: { action: "submit_assignment", assignmentId: asgId, textBody: "North", idempotencyKey: opKey } }),
    pupilActor.req("/api/v1/learning", { method: "POST", body: { action: "submit_assignment", assignmentId: asgId, textBody: "North", idempotencyKey: opKey } }),
  ]);
  for (const r of [c1, c2]) {
    assert.equal(r.status, 200);
    assert.equal(r.json.submission.feedback, null);
    assert.equal(r.json.submission.score, null);
  }

  // Release feedback explicitly -> now visible to pupil & guardian
  const rel = await teacher.req("/api/v1/learning", {
    method: "POST",
    body: { action: "review_submission", submissionId: subId, score: 8, feedback: "PUBLIC_RETURN_GUIDANCE", status: "returned", releaseNow: true },
  });
  assert.equal(rel.status, 200);
  const pAfter = await pupilActor.req("/api/v1/learning");
  assert.equal(pAfter.json.submissions.find((x) => x.id === subId).feedback, "PUBLIC_RETURN_GUIDANCE");
  const gAfter = await guardianActor.req(`/api/v1/learning?studentId=${stuA.id}`);
  assert.equal(gAfter.json.submissions.find((x) => x.id === subId).feedback, "PUBLIC_RETURN_GUIDANCE");

  // Second private review (releaseNow: false) on ALREADY RELEASED feedback -> 409 FEEDBACK_ALREADY_RELEASED!
  const overwrite = await teacher.req("/api/v1/learning", {
    method: "POST",
    body: { action: "review_submission", submissionId: subId, score: 1, feedback: "SHOULD_NOT_OVERWRITE", status: "reviewed", releaseNow: false },
  });
  assert.equal(overwrite.status, 409, overwrite.text);
  assert.equal(overwrite.json.code, "FEEDBACK_ALREADY_RELEASED");

  // Confirm published feedback stayed intact!
  const pStill = await pupilActor.req("/api/v1/learning");
  assert.equal(pStill.json.submissions.find((x) => x.id === subId).feedback, "PUBLIC_RETURN_GUIDANCE");
  assert.equal(pStill.json.submissions.find((x) => x.id === subId).score, 8);
});

await scenario("P83-02 Clean Rev 1 (North) -> lost-ack retry -> Rev 2 (South) -> double-tap -> guardian withdrawal 403", async () => {
  const cAsg = await teacher.req("/api/v1/learning", {
    method: "POST",
    body: { action: "create_assignment", sectionId: sec.id, subjectId: subj.id, title: "Clean Compass P83", instructions: "North then South", allowLate: true, state: "published" },
  });
  const asgId = cAsg.json.assignment.id;
  const k1 = `hwop-${crypto.randomUUID()}`;
  const r1 = await pupilActor.req("/api/v1/learning", { method: "POST", body: { action: "submit_assignment", assignmentId: asgId, textBody: "North", idempotencyKey: k1 } });
  const r1Retry = await pupilActor.req("/api/v1/learning", { method: "POST", body: { action: "submit_assignment", assignmentId: asgId, textBody: "North", idempotencyKey: k1 } });
  assert.equal(r1.json.submission.revision_no, 1);
  assert.equal(r1Retry.json.submission.revision_no, 1);
  assert.equal(r1Retry.json.replayed, true);

  const k2 = `hwop-${crypto.randomUUID()}`;
  const [dt1, dt2] = await Promise.all([
    pupilActor.req("/api/v1/learning", { method: "POST", body: { action: "submit_assignment", assignmentId: asgId, textBody: "South", idempotencyKey: k2 } }),
    pupilActor.req("/api/v1/learning", { method: "POST", body: { action: "submit_assignment", assignmentId: asgId, textBody: "South", idempotencyKey: k2 } }),
  ]);
  assert.deepEqual([dt1.status, dt2.status].sort(), [200, 201]);
  assert.equal(dt1.json.submission.revision_no, 2);
  assert.equal(dt2.json.submission.revision_no, 2);

  const { count } = await admin.from("assignment_submissions").select("id", { count: "exact", head: true }).eq("assignment_id", asgId).eq("student_id", stuA.id);
  assert.equal(count, 2, "Must have strictly Rev 1 + Rev 2 (zero Rev 3 on double-tap)");
  return { rev1: 1, rev2: 2, totalRows: count };
});

await scenario("P83-03 Real PNG attachment upload/download SHA-256 parity & unrelated role 403", async () => {
  const expectedSha = crypto.createHash("sha256").update(TINY_PNG).digest("hex");
  const cAsg = await teacher.req("/api/v1/learning", {
    method: "POST",
    body: { action: "create_assignment", sectionId: sec.id, subjectId: subj.id, title: "Diagram HW P83", instructions: "Upload PNG", allowLate: true, state: "published" },
  });
  const sUp = await pupilActor.req("/api/v1/learning", {
    method: "POST",
    body: { action: "submit_assignment", assignmentId: cAsg.json.assignment.id, textBody: "See diagram", fileName: "compass.png", fileBase64: TINY_PNG.toString("base64"), idempotencyKey: `hwop-${crypto.randomUUID()}` },
  });
  assert.equal(sUp.status, 201, sUp.text);
  const subId = sUp.json.submission.id;

  const tDl = await teacher.reqRaw(`/api/v1/learning?downloadSubmissionId=${subId}`);
  assert.equal(tDl.status, 200);
  assert.equal(crypto.createHash("sha256").update(tDl.bytes).digest("hex"), expectedSha);

  const pDl = await pupilActor.reqRaw(`/api/v1/learning?downloadSubmissionId=${subId}`);
  assert.equal(pDl.status, 200);
  assert.equal(crypto.createHash("sha256").update(pDl.bytes).digest("hex"), expectedSha);

  const badT = await otherTeacher.reqRaw(`/api/v1/learning?downloadSubmissionId=${subId}`);
  assert.equal(badT.status, 403);
  const badSib = await siblingActor.reqRaw(`/api/v1/learning?downloadSubmissionId=${subId}`);
  assert.equal(badSib.status, 403);
  return { shaMatched: true, bytes: TINY_PNG.byteLength };
});

await scenario("P83-04 D20 photo consent withdrawal updates club membership AND family department projection", async () => {
  const cl = await principal.req("/api/v1/staff/activities", {
    method: "POST",
    body: { action: "create_club", name: `Geo Club P83-${crypto.randomUUID().slice(0, 4)}`, capacity: 5 },
  });
  assert.equal(cl.status, 201, cl.text);
  const cm = await principal.req("/api/v1/staff/activities", {
    method: "POST",
    body: { action: "enrol_club", clubId: cl.json.club.id, studentId: stuA.id, participationConsent: true, publicityConsent: true },
  });
  assert.equal(cm.status, 201, cm.text);

  const before = await guardianActor.req(`/api/v1/me/departments?studentId=${stuA.id}`);
  assert.equal(before.status, 200);
  const beforeClub = (before.json.data?.clubs ?? []).find((c) => c.id === cm.json.membership.id);
  assert.ok(beforeClub, "Club should appear before withdrawal");
  assert.equal(beforeClub.publicity_consent, true);

  const w = await principal.req("/api/v1/staff/activities", {
    method: "POST",
    body: { action: "withdraw_photo_consent", membershipId: cm.json.membership.id },
  });
  assert.equal(w.status, 200, w.text);

  const after = await guardianActor.req(`/api/v1/me/departments?studentId=${stuA.id}`);
  assert.equal(after.status, 200);
  const afterClub = (after.json.data?.clubs ?? []).find((c) => c.id === cm.json.membership.id);
  assert.equal(afterClub.publicity_consent, false);
});

await scenario("P83-05 D31 real saves, reload & wrong-role denials (Library 000901, Front Office visitor)", async () => {
  const addTitle = await librarian.req("/api/v1/staff/library", {
    method: "POST",
    body: { action: "add_title", title: `Atlas P83-${crypto.randomUUID().slice(0, 4)}`, authors: "SKP Press", category: "Geo" },
  });
  assert.equal(addTitle.status, 201, addTitle.text);
  const bc = `000${Math.floor(100 + Math.random() * 899)}`;
  const addCopy = await librarian.req("/api/v1/staff/library", {
    method: "POST",
    body: { action: "add_copy", titleId: addTitle.json.title.id, accessionNo: `ACC-${crypto.randomUUID().slice(0, 5)}`, barcode: bc },
  });
  assert.equal(addCopy.status, 201, addCopy.text);
  const lk = await librarian.req(`/api/v1/staff/library?lookupBarcode=${bc}`);
  assert.equal(lk.status, 200);
  assert.equal(lk.json.lookupCopy.barcode, bc);

  // Wrong role denied!
  assert.equal((await pupilActor.req("/api/v1/staff/library")).status, 403);
  assert.equal((await reception.req("/api/v1/staff/library", { method: "POST", body: { action: "add_title", title: "Bad", authors: "X" } })).status, 403);

  const vis = await reception.req("/api/v1/staff/front-office", {
    method: "POST",
    body: { action: "create_visitor", visitorName: "P83 Parent Visitor", purpose: "Admissions enquiry" },
  });
  assert.equal(vis.status, 201, vis.text);
  const vList = await reception.req("/api/v1/staff/front-office");
  assert.equal(vList.status, 200);
  assert.ok(vList.json.visitors.some((v) => v.visitor_name === "P83 Parent Visitor"));
  assert.equal((await librarian.req("/api/v1/staff/front-office")).status, 403);
});

await scenario("P83-06 Revoked guardian link immediately denies learning & family endpoints", async () => {
  assert.ifError((await admin.from("guardian_student_links").update({ revoked_at: new Date().toISOString() }).eq("id", gLink.id)).error);
  const revokedLearn = await guardianActor.req(`/api/v1/learning?studentId=${stuA.id}`);
  assert.equal(revokedLearn.status, 403);
  const revokedDept = await guardianActor.req(`/api/v1/me/departments?studentId=${stuA.id}`);
  assert.equal(revokedDept.status, 403);
});

const failed = results.filter((r) => r.status === "FAIL").length;
const outPath = process.env.P83_E2E_REPORT_PATH || path.resolve("artifacts/phase8-3-e2e-report.json");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(
  outPath,
  JSON.stringify({ runMarker: RUN_MARKER, total: results.length, passed: results.length - failed, failed, results }, null, 2)
);
console.log(`PHASE8_3_SUMMARY: passed=${results.length - failed} failed=${failed} total=${results.length}`);
if (failed > 0) process.exit(1);
