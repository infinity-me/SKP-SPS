#!/usr/bin/env node
/**
 * Real Rollback Compatibility & Pre-000029 Upgrade Rehearsal (`tests/integration/phase8-rollback-and-pre29-rehearsal.mjs`).
 *
 * Strictly loopback-only! Never touches hosted Supabase or Cloudflare.
 * Stage 1 (`--stage=seed-pre29`): runs against DB at 000028 using REAL `acd7e19` server (`OLD_APP_URL`).
 *   - Creates published assignment, text submission, real 68-byte PNG submission, unkeyed submission,
 *     and a private draft teacher note (releaseNow: false).
 * Stage 2 (`--stage=verify-upgraded`): runs AFTER applying migration `000029` in-place on that exact DB.
 *   - Verifies genuine pre-000029 rows stayed intact with payload_hash IS NULL and file_sha256 IS NULL.
 *   - Tests REAL `acd7e19` (`OLD_APP_URL`) against upgraded `000029` DB (rollback rehearsal).
 *   - Tests NEW candidate (`NEW_APP_URL`) against same upgraded `000029` DB (retry, collision 409,
 *     PNG SHA-256 parity, zero duplicates, zero orphan storage objects, leak check).
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

const SB_URL = process.env.LOCAL_SUPABASE_URL || "";
const SB_ANON = process.env.LOCAL_SUPABASE_ANON_KEY || "";
const SB_SR = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const OLD_APP_URL = (process.env.OLD_APP_URL || "http://127.0.0.1:3009").replace(/\/$/, "");
const NEW_APP_URL = (process.env.NEW_APP_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const STAGE = process.argv.find((a) => a.startsWith("--stage="))?.slice(8) || "";
const STATE_FILE = process.env.PRE29_STATE_FILE || "/tmp/skp-pre29-state.json";
const REPORT_FILE = process.env.PRE29_REPORT_FILE || "artifacts/phase8-rollback-rehearsal-report.json";

for (const u of [SB_URL, OLD_APP_URL, NEW_APP_URL]) {
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(u)) {
    console.error(`SAFETY_ABORT: Refusing non-loopback URL: ${u}`);
    process.exit(1);
  }
}
if (!SB_ANON || !SB_SR) {
  console.error("ABORT: LOCAL_SUPABASE_ANON_KEY and LOCAL_SUPABASE_SERVICE_ROLE_KEY required.");
  process.exit(1);
}

const admin = createClient(SB_URL, SB_SR, { auth: { persistSession: false, autoRefreshToken: false } });
const TINY_PNG_A = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2Z0AAAAASUVORK5CYII=", "base64");
// Valid 1x1 PNG with different pixel byte (same mime image/png, different SHA-256!)
const TINY_PNG_B = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP8z8AAAAMBAQAY3Y2wAAAAAElFTkSuQmCC", "base64");

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function makeClient(baseUrl, token) {
  return {
    req: async (urlPath, opts = {}) => {
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method: opts.method || "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "x-skp-app-version": "0.1.4",
          ...(opts.headers || {}),
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* binary */ }
      return { status: res.status, text, json };
    },
    reqRaw: async (urlPath) => {
      const res = await fetch(`${baseUrl}${urlPath}`, { headers: { Authorization: `Bearer ${token}` } });
      return { status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) };
    },
  };
}

async function createActor(schoolId, roleCode, displayName) {
  const email = `pre29-${roleCode}-${crypto.randomUUID().slice(0, 8)}@test.local`;
  const password = `Pr29!${crypto.randomBytes(10).toString("hex")}aA1`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(ue);
  const { data: prof, error: pe } = await admin.from("profiles").insert({ auth_user_id: u.user.id, display_name: displayName, status: "active" }).select("id").single();
  assert.ifError(pe);
  const { data: role } = await admin.from("roles").select("id").eq("code", roleCode).single();
  assert.ok(role);
  assert.ifError((await admin.from("memberships").insert({ school_id: schoolId, profile_id: prof.id, role_id: role.id, status: "active", valid_from: "2025-01-01" })).error);
  const cli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: si, error: se } = await cli.auth.signInWithPassword({ email, password });
  assert.ifError(se);
  return { email, password, profileId: prof.id, token: si.session.access_token };
}

if (STAGE === "seed-pre29") {
  // Verify DB is genuinely at pre-000029 schema before seeding!
  const preColCheck = await admin.from("assignment_submissions").select("payload_hash").limit(1);
  assert.ok(preColCheck.error, "Expected pre-000029 DB to NOT have payload_hash column yet!");

  const { data: school, error: sErr } = await admin.from("schools").select("id").limit(1).single();
  assert.ifError(sErr);
  const schoolId = school.id;
  const { data: ay, error: ayErr } = await admin.from("academic_years").insert({ school_id: schoolId, code: `PRE29-${crypto.randomUUID().slice(0, 6)}`, starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: false }).select("id").single();
  assert.ifError(ayErr);
  const { data: cls, error: cErr } = await admin.from("classes").insert({ school_id: schoolId, code: `PR29C-${crypto.randomUUID().slice(0, 4)}`, name: "Class Pre29", sort_order: 88 }).select("id").single();
  assert.ifError(cErr);
  const { data: sec, error: secErr } = await admin.from("sections").insert({ school_id: schoolId, class_id: cls.id, name: "A" }).select("id").single();
  assert.ifError(secErr);
  const { data: subj, error: suErr } = await admin.from("subjects").insert({ school_id: schoolId, code: `PR29S-${crypto.randomUUID().slice(0, 4)}`, name: "History Pre29" }).select("id").single();
  assert.ifError(suErr);

  const teacher = await createActor(schoolId, "teacher", "Pre29 Teacher");
  const pupilA = await createActor(schoolId, "student", "Pre29 Pupil A");
  const siblingB = await createActor(schoolId, "student", "Pre29 Sibling B");

  const { data: stuA, error: saErr } = await admin.from("students").insert({ school_id: schoolId, profile_id: pupilA.profileId, admission_no: `PR29A-${crypto.randomUUID().slice(0, 4)}`, full_name: "Pre29 Pupil A", status: "active" }).select("id").single();
  assert.ifError(saErr);
  const { data: stuB, error: sbErr } = await admin.from("students").insert({ school_id: schoolId, profile_id: siblingB.profileId, admission_no: `PR29B-${crypto.randomUUID().slice(0, 4)}`, full_name: "Pre29 Sibling B", status: "active" }).select("id").single();
  assert.ifError(sbErr);
  assert.ifError((await admin.from("enrolments").insert([
    { school_id: schoolId, student_id: stuA.id, academic_year_id: ay.id, class_id: cls.id, section_id: sec.id, status: "active", effective_from: "2026-04-01", roll_no: 1 },
    { school_id: schoolId, student_id: stuB.id, academic_year_id: ay.id, class_id: cls.id, section_id: sec.id, status: "active", effective_from: "2026-04-01", roll_no: 2 },
  ])).error);
  assert.ifError((await admin.from("teaching_assignments").insert({ school_id: schoolId, profile_id: teacher.profileId, academic_year_id: ay.id, section_id: sec.id, subject_id: subj.id, status: "active", valid_from: "2026-04-01" })).error);

  const oldT = makeClient(OLD_APP_URL, teacher.token);
  const oldP = makeClient(OLD_APP_URL, pupilA.token);

  const asgR = await oldT.req("/api/v1/learning", {
    method: "POST",
    body: { action: "create_assignment", sectionId: sec.id, subjectId: subj.id, title: "Pre-000029 Upgrade HW", instructions: "Text + PNG", allowLate: true, state: "published" },
  });
  assert.equal(asgR.status, 201, asgR.text);
  const asgId = asgR.json.assignment.id;

  const textKey = `pre29-text-${crypto.randomUUID().slice(0, 8)}`;
  const sText = await oldP.req("/api/v1/learning", {
    method: "POST",
    body: { action: "submit_assignment", assignmentId: asgId, textBody: "Pre29 Text Answer", idempotencyKey: textKey },
  });
  assert.equal(sText.status, 201, sText.text);

  const fileKey = `pre29-file-${crypto.randomUUID().slice(0, 8)}`;
  const sFile = await oldP.req("/api/v1/learning", {
    method: "POST",
    body: { action: "submit_assignment", assignmentId: asgId, textBody: "Pre29 With PNG", fileName: "pre29.png", fileBase64: TINY_PNG_A.toString("base64"), idempotencyKey: fileKey },
  });
  assert.equal(sFile.status, 201, sFile.text);

  const sUnkeyed = await oldP.req("/api/v1/learning", {
    method: "POST",
    body: { action: "submit_assignment", assignmentId: asgId, textBody: "Pre29 Unkeyed Answer" },
  });
  assert.equal(sUnkeyed.status, 201, sUnkeyed.text);

  // Teacher saves unreleased private draft note using OLD acd7e19!
  const priv = await oldT.req("/api/v1/learning", {
    method: "POST",
    body: { action: "review_submission", submissionId: sText.json.submission.id, score: 7, feedback: "PRE29_UNRELEASED_NOTE", status: "reviewed", releaseNow: false },
  });
  assert.equal(priv.status, 200, priv.text);

  const state = {
    schoolId,
    asgId,
    stuAId: stuA.id,
    stuBId: stuB.id,
    teacher,
    pupilA,
    siblingB,
    textKey,
    textSubId: sText.json.submission.id,
    fileKey,
    fileSubId: sFile.json.submission.id,
    unkeyedSubId: sUnkeyed.json.submission.id,
    pngASha256: sha256(TINY_PNG_A),
    pngBSha256: sha256(TINY_PNG_B),
  };
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), { mode: 0o600 });
  console.log(`PRE29_SEEDED: asgId=${asgId} textRev=${sText.json.submission.revision_no} fileRev=${sFile.json.submission.revision_no} unkeyedRev=${sUnkeyed.json.submission.revision_no} pngSha=${state.pngASha256}`);
  process.exit(0);
}

if (STAGE === "verify-upgraded") {
  const st = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  const checks = [];
  const check = async (name, fn) => {
    const out = await fn();
    checks.push({ name, status: "PASS", ...(out ? { detail: out } : {}) });
    console.log(`PASS ${name}`, out ? JSON.stringify(out) : "");
  };

  // 1. Pre-000029 rows stayed intact with NULL hashes (no rewrite/backfill!)
  await check("pre29_rows_null_hashes_preserved", async () => {
    const { data, error } = await admin
      .from("assignment_submissions")
      .select("id, revision_no, payload_hash, file_sha256, file_object_key")
      .eq("assignment_id", st.asgId)
      .order("revision_no");
    assert.ifError(error);
    assert.equal(data.length, 3);
    for (const r of data) {
      assert.equal(r.payload_hash, null);
      assert.equal(r.file_sha256, null);
    }
    return { rows: data.length, allHashesNull: true, hasFileObjectKey: Boolean(data[1].file_object_key) };
  });

  // 2. Real acd7e19 (rollback Worker) against upgraded 000029 database!
  const oldP = makeClient(OLD_APP_URL, st.pupilA.token);
  const newP = makeClient(NEW_APP_URL, st.pupilA.token);
  const newB = makeClient(NEW_APP_URL, st.siblingB.token);

  let oldReplayLeakedUnreleasedNote = null;
  await check("old_acd7e19_health_and_read_on_000029", async () => {
    const h = await fetch(`${OLD_APP_URL}/api/v1/health`);
    assert.equal(h.status, 200);
    const l = await oldP.req("/api/v1/learning");
    assert.equal(l.status, 200, l.text);
    assert.equal(l.json.submissions.filter((s) => s.assignment_id === st.asgId).length, 3);
    const dl = await oldP.reqRaw(`/api/v1/learning?downloadSubmissionId=${st.fileSubId}`);
    assert.equal(dl.status, 200);
    assert.equal(sha256(dl.bytes), st.pngASha256);
    const inv = await oldP.req("/api/v1/me/invoices");
    assert.equal(inv.status, 200);
    return { health: h.status, submissionsVisible: 3, pngShaMatched: true, invoicesStatus: inv.status };
  });

  await check("old_acd7e19_replay_and_new_write_on_000029", async () => {
    const rep = await oldP.req("/api/v1/learning", {
      method: "POST",
      body: { action: "submit_assignment", assignmentId: st.asgId, textBody: "Pre29 Text Answer", idempotencyKey: st.textKey },
    });
    assert.equal(rep.status, 200, rep.text);
    assert.equal(rep.json.replayed, true);
    assert.equal(rep.json.submission.id, st.textSubId);
    // Record HONESTLY whether old acd7e19 still leaks unreleased draft feedback on replay if rolled back!
    oldReplayLeakedUnreleasedNote = rep.text.includes("PRE29_UNRELEASED_NOTE");

    const postUpgOld = await oldP.req("/api/v1/learning", {
      method: "POST",
      body: { action: "submit_assignment", assignmentId: st.asgId, textBody: "Written by acd7e19 post-000029", idempotencyKey: `old-post-${crypto.randomUUID().slice(0, 8)}` },
    });
    assert.equal(postUpgOld.status, 201, postUpgOld.text);
    assert.equal(postUpgOld.json.submission.revision_no, 4);
    return { replayedIdMatch: true, oldWriteRev: 4, oldReplayLeakedUnreleasedNote };
  });

  // 3. New HEAD candidate on same upgraded 000029 DB with genuine pre-000029 rows + PNG attachment!
  await check("new_head_pre29_text_retry_no_leak_and_conflict", async () => {
    const okRetry = await newP.req("/api/v1/learning", {
      method: "POST",
      body: { action: "submit_assignment", assignmentId: st.asgId, textBody: "Pre29 Text Answer", idempotencyKey: st.textKey },
    });
    assert.equal(okRetry.status, 200, okRetry.text);
    assert.equal(okRetry.json.replayed, true);
    assert.equal(okRetry.json.submission.id, st.textSubId);
    assert.equal(okRetry.json.submission.feedback, null, "New candidate MUST strip unreleased draft feedback!");
    assert.equal(okRetry.json.submission.score, null);
    assert.equal(okRetry.text.includes("PRE29_UNRELEASED_NOTE"), false);

    const diffText = await newP.req("/api/v1/learning", {
      method: "POST",
      body: { action: "submit_assignment", assignmentId: st.asgId, textBody: "Tampered Text", idempotencyKey: st.textKey },
    });
    assert.equal(diffText.status, 409, diffText.text);
    assert.equal(diffText.json.code, "IDEMPOTENCY_KEY_CONFLICT");
    return { okRetry: 200, leakedNote: false, changedTextStatus: 409 };
  });

  await check("new_head_pre29_attachment_retry_sha_fallback_and_conflict", async () => {
    // Identical pre-000029 attachment retry (file_sha256 is NULL in DB -> compares actual Storage bytes!)
    const okFileRetry = await newP.req("/api/v1/learning", {
      method: "POST",
      body: { action: "submit_assignment", assignmentId: st.asgId, textBody: "Pre29 With PNG", fileName: "pre29.png", fileBase64: TINY_PNG_A.toString("base64"), idempotencyKey: st.fileKey },
    });
    assert.equal(okFileRetry.status, 200, okFileRetry.text);
    assert.equal(okFileRetry.json.replayed, true);
    assert.equal(okFileRetry.json.submission.id, st.fileSubId);
    assert.equal(okFileRetry.json.submission.revision_no, 2);

    // Changed PNG bytes with SAME key & SAME filename -> MUST 409 conflict!
    const diffFile = await newP.req("/api/v1/learning", {
      method: "POST",
      body: { action: "submit_assignment", assignmentId: st.asgId, textBody: "Pre29 With PNG", fileName: "pre29.png", fileBase64: TINY_PNG_B.toString("base64"), idempotencyKey: st.fileKey },
    });
    assert.equal(diffFile.status, 409, diffFile.text);
    assert.equal(diffFile.json.code, "IDEMPOTENCY_KEY_CONFLICT");

    const dl = await newP.reqRaw(`/api/v1/learning?downloadSubmissionId=${st.fileSubId}`);
    assert.equal(dl.status, 200);
    assert.equal(sha256(dl.bytes), st.pngASha256);

    const sibDenied = await newB.reqRaw(`/api/v1/learning?downloadSubmissionId=${st.fileSubId}`);
    assert.equal(sibDenied.status, 403);
    return { identicalPngRetry: 200, differentPngStatus: 409, pngShaMatched: true, siblingDownloadStatus: 403 };
  });

  await check("final_row_and_storage_object_counts_zero_dups", async () => {
    const { data: rows, error } = await admin.from("assignment_submissions").select("id, revision_no, file_object_key").eq("assignment_id", st.asgId).order("revision_no");
    assert.ifError(error);
    assert.equal(rows.length, 4);
    const { data: files, error: fErr } = await admin.storage.from("academic-files").list(`${st.schoolId}/homework/${st.asgId}/${st.stuAId}`);
    assert.ifError(fErr);
    assert.equal(files.length, 1, `Expected exactly 1 stored PNG object, got ${files.length}`);
    return { totalRows: rows.length, storedObjects: files.length };
  });

  fs.mkdirSync(path.dirname(REPORT_FILE), { recursive: true });
  fs.writeFileSync(
    REPORT_FILE,
    JSON.stringify({ oldServerRef: "acd7e19", total: checks.length, passed: checks.length, failed: 0, oldReplayLeakedUnreleasedNote, checks }, null, 2)
  );
  console.log(`ROLLBACK_PRE29_REHEARSAL_PASS: ${checks.length}/${checks.length} oldReplayLeakedUnreleasedNote=${oldReplayLeakedUnreleasedNote}`);
  process.exit(0);
}

console.error("Usage: --stage=seed-pre29 | --stage=verify-upgraded");
process.exit(1);
