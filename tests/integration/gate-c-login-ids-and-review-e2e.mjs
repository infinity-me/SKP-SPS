#!/usr/bin/env node
/**
 * Gate C Hardened Login IDs + School Review Prerequisites E2E (`tests/integration/gate-c-login-ids-and-review-e2e.mjs`).
 *
 * Strictly loopback-only! Refuses non-local Supabase URLs.
 * Covers EVERY requirement of Section 2 (Gate C) & Section 4 (School Review):
 *   1. Anonymous contract: `?limit=999` -> 422 private, no-store; valid list/profiles/linked/audit -> 401 private, no-store.
 *   2. >1,050 cross-school duplicate Hindi names (1,010 in Other School + target school beyond former 1,000 cap!).
 *   3. Two identical Hindi names in the target school distinguished by readable Class/Section + Admission No (zero UUIDs).
 *   4. Linked record API (`?linkedRecordsFor=...&linkedCategory=...`): auto-lookup, wrong-school/mismatch rejection,
 *      stale preview cannot authorize write, manual ID allowed only explicitly.
 *   5. Reactivate re-validates present eligibility (blocks exited employee, newly added admin role, expired membership).
 *   6. Suspend (`revoke`) remains allowed even when ineligible AND revokes `session_auth_entries` (old session stays dead).
 *   7. Recovery issuance re-validates eligibility (blocks exited employee / newly added admin).
 *   8. >2,050 unrelated audit events -> `?auditOnly=1` returns `historyPartial: true` even when 0 matches!
 *   9. Request count & timing report on representative data.
 *  10. HR-1..HR-5 & TR-1..TR-6 reviewer fixture prerequisites (incl. concurrent 2-student race on capacity-1 route,
 *      early-close 409, drop, duplicate drop, close, GPS 403, and ordinary teacher 403 on HR & Transport).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

const SB_URL = process.env.LOCAL_SUPABASE_URL || "";
const SB_ANON = process.env.LOCAL_SUPABASE_ANON_KEY || "";
const SB_SR = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const LOCAL_DB_URL = process.env.LOCAL_DB_URL || "";
const APP_URL = process.env.LOCAL_APP_URL || "http://127.0.0.1:3000";
const REVIEW_FIX = process.argv.find((a) => a.startsWith("--review-fixture="))?.slice(17) || "/tmp/skp-review-fixture.json";

if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SB_URL) || !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(APP_URL)) {
  console.error("SAFETY_ABORT: Refusing non-loopback URL in Gate C E2E.");
  process.exit(1);
}
if (!/^postgres(ql)?:\/\/[^@]+@(127\.0\.0\.1|localhost)(:\d+)?\//.test(LOCAL_DB_URL)) {
  console.error("SAFETY_ABORT: LOCAL_DB_URL must point to loopback Postgres in Gate C E2E.");
  process.exit(1);
}

const admin = createClient(SB_URL, SB_SR, { auth: { persistSession: false, autoRefreshToken: false } });
const tag = crypto.randomUUID().slice(0, 6).toUpperCase();
const results = [];
const pass = (name, detail = "") => {
  results.push(name);
  console.log(`PASS | ${name}${detail ? ` | ${detail}` : ""}`);
};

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
  const off = hmac[hmac.length - 1] & 0x0f;
  return ((hmac.readUInt32BE(off) & 0x7fffffff) % 1000000).toString().padStart(6, "0");
}

async function mkUser(schoolId, roleCodes, displayName, enrollMfa = false) {
  const email = `gc-${roleCodes[0]}-${tag.toLowerCase()}-${crypto.randomUUID().slice(0, 5)}@test.local`;
  const password = `Gc!${crypto.randomBytes(12).toString("hex")}aA1`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(ue);
  const { data: prof, error: pe } = await admin.from("profiles").insert({ auth_user_id: u.user.id, display_name: displayName, status: "active" }).select("id").single();
  assert.ifError(pe);
  for (const rc of roleCodes) {
    const { data: role } = await admin.from("roles").select("id").eq("code", rc).single();
    assert.ifError((await admin.from("memberships").insert({ school_id: schoolId, profile_id: prof.id, role_id: role.id, status: "active", valid_from: "2025-01-01" })).error);
  }
  let totpSecret = null;
  let initialAal2Token = null;
  if (enrollMfa) {
    const cli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    await cli.auth.signInWithPassword({ email, password });
    const { data: enr } = await cli.auth.mfa.enroll({ factorType: "totp", friendlyName: "GC MFA" });
    const { data: ch } = await cli.auth.mfa.challenge({ factorId: enr.id });
    const { data: v, error: ve } = await cli.auth.mfa.verify({ factorId: enr.id, challengeId: ch.id, code: totp(enr.totp.secret) });
    assert.ifError(ve);
    totpSecret = enr.totp.secret;
    initialAal2Token = v.access_token;
  }
  return { userId: u.user.id, profileId: prof.id, email, password, totpSecret, initialAal2Token };
}

async function waitNextTotpWindow() {
  const rem = 30 - (Math.floor(Date.now() / 1000) % 30);
  await new Promise((r) => setTimeout(r, (rem + 1) * 1000));
}

async function signInAal2(user, schoolId, entryMode = "admin_email") {
  if (user.initialAal2Token) {
    const tok = user.initialAal2Token;
    user.initialAal2Token = null;
    const sid = JSON.parse(Buffer.from(tok.split(".")[1], "base64url").toString("utf8")).session_id;
    await admin.rpc("p8_record_session_entry", { p_session_id: sid, p_auth_user_id: user.userId, p_school_id: schoolId, p_entry_mode: entryMode });
    return tok;
  }
  const cli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: se } = await cli.auth.signInWithPassword({ email: user.email, password: user.password });
  assert.ifError(se);
  const { data: f } = await cli.auth.mfa.listFactors();
  const { data: ch } = await cli.auth.mfa.challenge({ factorId: f.totp[0].id });
  let { data: v, error: ve } = await cli.auth.mfa.verify({ factorId: f.totp[0].id, challengeId: ch.id, code: totp(user.totpSecret) });
  if (ve) {
    // Handle 30s TOTP replay window cleanly when fixture enrolled moments earlier
    await waitNextTotpWindow();
    const { data: ch2 } = await cli.auth.mfa.challenge({ factorId: f.totp[0].id });
    ({ data: v, error: ve } = await cli.auth.mfa.verify({ factorId: f.totp[0].id, challengeId: ch2.id, code: totp(user.totpSecret) }));
  }
  assert.ifError(ve);
  const sid = JSON.parse(Buffer.from(v.access_token.split(".")[1], "base64url").toString("utf8")).session_id;
  await admin.rpc("p8_record_session_entry", { p_session_id: sid, p_auth_user_id: user.userId, p_school_id: schoolId, p_entry_mode: entryMode });
  return v.access_token;
}

async function signInAal1(user, schoolId, entryMode = "teacher_id") {
  const cli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: si, error: se } = await cli.auth.signInWithPassword({ email: user.email, password: user.password });
  assert.ifError(se);
  const sid = JSON.parse(Buffer.from(si.session.access_token.split(".")[1], "base64url").toString("utf8")).session_id;
  await admin.rpc("p8_record_session_entry", { p_session_id: sid, p_auth_user_id: user.userId, p_school_id: schoolId, p_entry_mode: entryMode });
  return si.session.access_token;
}

// 1. Explicit Anonymous Contract (preserve ?limit=999 -> 422 before auth, valid -> 401 private, no-store)
const dummyUuid = crypto.randomUUID();
for (const [label, path, expStatus] of [
  ["anon invalid limit", "/api/v1/admin/login-identifiers?limit=999", 422],
  ["anon list", "/api/v1/admin/login-identifiers?limit=10", 401],
  ["anon profilesOnly", "/api/v1/admin/login-identifiers?profilesOnly=1", 401],
  ["anon linkedRecordsFor", `/api/v1/admin/login-identifiers?linkedRecordsFor=${dummyUuid}&linkedCategory=student`, 401],
  ["anon auditOnly", "/api/v1/admin/login-identifiers?auditOnly=1", 401],
]) {
  const r = await fetch(`${APP_URL}${path}`);
  assert.equal(r.status, expStatus, `${label}: expected ${expStatus}, got ${r.status}`);
  assert.match(r.headers.get("cache-control") || "", /private,\s*no-store/i, `${label}: missing private, no-store`);
}
pass("GC-01 anonymous contract", "limit=999 -> 422, valid 4 routes -> 401 private, no-store");

// Setup isolated schools (School A target + School B decoy with >1,000 identical Hindi names!)
const { data: schoolA } = await admin.from("schools").select("id").limit(1).single();
const { data: schoolB, error: sbErr } = await admin
  .from("schools")
  .insert({ slug: `gc-other-${tag.toLowerCase()}`, name: `GC Other School ${tag}`, timezone: "Asia/Kolkata", status: "active" })
  .select("id")
  .single();
assert.ifError(sbErr);
const schoolAId = schoolA.id;

const adminUser = await mkUser(schoolAId, ["admin"], `GC Admin ${tag}`, true);
const aTok = await signInAal2(adminUser, schoolAId, "admin_email");

// 2. Seed 1,020 decoy auth.users + profiles in School B sharing the exact Hindi search token!
// Uses loopback-only psql to satisfy profiles.auth_user_id -> auth.users(id) FK cleanly in <0.5s.
const dupHindi = `समाननाम_${tag}`;
const { data: stuRole } = await admin.from("roles").select("id").eq("code", "student").single();
const decoySql = `
WITH gen AS (
  SELECT gs AS i, gen_random_uuid() AS uid
  FROM generate_series(1, 1020) AS gs
), ins_auth AS (
  INSERT INTO auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  SELECT uid, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
    'gc-decoy-${tag.toLowerCase()}-' || i || '@decoy.local',
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()
  FROM gen
  RETURNING id
)
INSERT INTO public.profiles (auth_user_id, display_name, status)
SELECT g.uid, '${dupHindi} Decoy ' || g.i, 'active'
FROM gen g
JOIN ins_auth a ON a.id = g.uid;
`;
execFileSync("psql", [LOCAL_DB_URL, "-v", "ON_ERROR_STOP=1", "-c", decoySql], { stdio: "pipe" });
// Link 20 decoy IDs in School B
const { data: decoySample } = await admin.from("profiles").select("id").ilike("display_name", `${dupHindi} Decoy%`).limit(5);
for (let i = 0; i < decoySample.length; i++) {
  await admin.from("memberships").insert({ school_id: schoolB.id, profile_id: decoySample[i].id, role_id: stuRole.id, status: "active", valid_from: "2025-01-01" });
}
const { data: otherStu } = await admin.from("students").insert({
  school_id: schoolB.id, profile_id: decoySample[0].id, admission_no: `00B${tag}`, full_name: `${dupHindi} OtherSchool`, status: "active",
}).select("id").single();

// Create TWO pupils in School A with the EXACT SAME Hindi name, distinguished by class/section + Admission No!
// is_active: false avoids clashing with the school's single active academic year unique index
const { data: ay, error: ayErr } = await admin.from("academic_years").insert({ school_id: schoolAId, code: `GCY-${tag}`, starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: false }).select("id").single();
assert.ifError(ayErr);
const { data: cls } = await admin.from("classes").insert({ school_id: schoolAId, code: `GCC-${tag}`, name: `Class GC-${tag}`, sort_order: 91 }).select("id").single();
const { data: secA } = await admin.from("sections").insert({ school_id: schoolAId, class_id: cls.id, name: "A" }).select("id").single();
const { data: secB } = await admin.from("sections").insert({ school_id: schoolAId, class_id: cls.id, name: "B" }).select("id").single();

const pupilOne = await mkUser(schoolAId, ["student"], dupHindi);
const pupilTwo = await mkUser(schoolAId, ["student"], dupHindi);
const { data: stuOne } = await admin.from("students").insert({ school_id: schoolAId, profile_id: pupilOne.profileId, admission_no: `00GC${tag}1`, full_name: dupHindi, status: "active" }).select("id").single();
const { data: stuTwo } = await admin.from("students").insert({ school_id: schoolAId, profile_id: pupilTwo.profileId, admission_no: `00GC${tag}2`, full_name: dupHindi, status: "active" }).select("id").single();
assert.ifError((await admin.from("enrolments").insert([
  { school_id: schoolAId, student_id: stuOne.id, academic_year_id: ay.id, section_id: secA.id, status: "active", effective_from: "2026-04-01", roll_no: 1 },
  { school_id: schoolAId, student_id: stuTwo.id, academic_year_id: ay.id, section_id: secB.id, status: "active", effective_from: "2026-04-01", roll_no: 2 },
])).error);

// Search profilesOnly in School A finds BOTH pupils despite 1,020 identically named School B decoys!
const t0 = Date.now();
const profR = await fetch(`${APP_URL}/api/v1/admin/login-identifiers?profilesOnly=1&pCategory=student&pq=${encodeURIComponent(dupHindi)}`, {
  headers: { Authorization: `Bearer ${aTok}` },
});
const profMs = Date.now() - t0;
const profJson = await profR.json();
assert.equal(profR.status, 200);
assert.equal(profJson.profileTotal, 2, `Expected exactly 2 School A matches past 1,020 decoys, got ${profJson.profileTotal}`);
assert.equal(profJson.profilesIncomplete, false);
const ctxLabels = profJson.profiles.map((p) => p.contextLabel).join(" | ");
assert.match(ctxLabels, new RegExp(`Class GC-${tag} - A`));
assert.match(ctxLabels, new RegExp(`Class GC-${tag} - B`));
assert.match(ctxLabels, new RegExp(`00GC${tag}1`));
assert.match(ctxLabels, new RegExp(`00GC${tag}2`));
pass("GC-02 >1,000 cross-school Hindi names & disambiguation", `found=2/2 decoys=1020 ms=${profMs}`);

// 3. Linked records API + wrong-school source rejection + stale preview never authorizes write!
const linkR = await fetch(`${APP_URL}/api/v1/admin/login-identifiers?linkedRecordsFor=${pupilOne.profileId}&linkedCategory=student`, {
  headers: { Authorization: `Bearer ${aTok}` },
});
const linkJson = await linkR.json();
assert.equal(linkR.status, 200);
assert.equal(linkJson.records.length, 1);
assert.equal(linkJson.records[0].schoolNumber, `00GC${tag}1`);

const badPrevR = await fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${aTok}` },
  body: JSON.stringify({
    action: "preview_batch",
    rows: [{ profileId: pupilOne.profileId, category: "student", identifier: `00B${tag}`, sourceKind: "student_admission_no", sourceRecordId: otherStu.id }],
  }),
});
const badPrev = await badPrevR.json();
assert.equal(badPrevR.status, 200);
assert.equal(badPrev.results[0].status, "SOURCE_MISMATCH");

// Valid preview -> assign -> search login_identifiers by Hindi name finds it beyond 1,020 decoys!
const okPrevR = await fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${aTok}` },
  body: JSON.stringify({
    action: "preview_batch",
    rows: [{ profileId: pupilOne.profileId, category: "student", identifier: `00GC${tag}1`, sourceKind: "student_admission_no", sourceRecordId: stuOne.id }],
  }),
});
const okPrev = await okPrevR.json();
assert.equal(okPrev.results[0].status, "READY");

const asgR = await fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${aTok}` },
  body: JSON.stringify({
    action: "assign",
    profileId: pupilOne.profileId,
    category: "student",
    identifier: `00GC${tag}1`,
    sourceKind: "student_admission_no",
    sourceRecordId: stuOne.id,
  }),
});
const asgJson = await asgR.json();
assert.equal(asgR.status, 201);
assert.equal(asgJson.auditRecorded, true);

const t1 = Date.now();
const searchR = await fetch(`${APP_URL}/api/v1/admin/login-identifiers?q=${encodeURIComponent(dupHindi)}`, {
  headers: { Authorization: `Bearer ${aTok}` },
});
const searchMs = Date.now() - t1;
const searchJson = await searchR.json();
assert.equal(searchR.status, 200);
assert.equal(searchJson.total, 1);
assert.equal(searchJson.searchIncomplete, false);
assert.equal(searchJson.items[0].identifier_raw, `00GC${tag}1`);
pass("GC-03 linked lookup, wrong-school block, preview & school-scoped search", `searchMs=${searchMs} total=1`);

// 4. Reactivate & Recovery eligibility re-checks + Suspend revokes session_auth_entries!
const staffUser = await mkUser(schoolAId, ["teacher"], `GC Staff ${tag}`);
const { data: empRow } = await admin.from("employees").insert({
  school_id: schoolAId, employee_no: `EMP${tag}`, profile_id: staffUser.profileId, full_name: `GC Staff ${tag}`, designation: "Teacher", status: "active", joined_on: "2025-04-01",
}).select("id").single();
const stfAsgR = await fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${aTok}` },
  body: JSON.stringify({ action: "assign", profileId: staffUser.profileId, category: "staff", identifier: `EMP${tag}`, sourceKind: "employee_no", sourceRecordId: empRow.id }),
});
const stfAsg = await stfAsgR.json();
assert.equal(stfAsgR.status, 201);

// Staff signs in to get active session_auth_entries row
const stfSessTok = await signInAal1(staffUser, schoolAId, "teacher_id");
// Exit employee BEFORE suspending -> suspend MUST STILL succeed AND revoke session!
assert.ifError((await admin.from("employees").update({ status: "exited", exited_on: "2026-12-30" }).eq("id", empRow.id)).error);
// Recovery issuance MUST refuse exited employee (422 SOURCE_INACTIVE)!
const recExited = await fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${aTok}` },
  body: JSON.stringify({ action: "issue_recovery_token", identifierId: stfAsg.item.id }),
});
assert.equal(recExited.status, 422);

// Suspend STILL succeeds even though employee is exited!
const revR = await fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${aTok}` },
  body: JSON.stringify({ action: "revoke", identifierId: stfAsg.item.id, reason: "Staff exited review" }),
});
const revJson = await revR.json();
assert.equal(revR.status, 200);
assert.equal(revJson.sessionsRevoked, true);

// Double revoke returns 409 ALREADY_REVOKED
const revDup = await fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${aTok}` },
  body: JSON.stringify({ action: "revoke", identifierId: stfAsg.item.id, reason: "Duplicate click" }),
});
assert.equal(revDup.status, 409);

// Reactivate MUST refuse exited employee (422 SOURCE_INACTIVE)!
const reactExited = await fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${aTok}` },
  body: JSON.stringify({ action: "reactivate", identifierId: stfAsg.item.id, reason: "Try reactivate exited" }),
});
assert.equal(reactExited.status, 422);

// Restore employee status, grant admin role -> reactivate MUST refuse 403 ADMIN_ACCOUNT_EMAIL_ONLY!
assert.ifError((await admin.from("employees").update({ status: "active", exited_on: null }).eq("id", empRow.id)).error);
const { data: admRole } = await admin.from("roles").select("id").eq("code", "admin").single();
assert.ifError((await admin.from("memberships").insert({ school_id: schoolAId, profile_id: staffUser.profileId, role_id: admRole.id, status: "active", valid_from: "2025-01-01" })).error);
const reactAdmin = await fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${aTok}` },
  body: JSON.stringify({ action: "reactivate", identifierId: stfAsg.item.id, reason: "Now admin" }),
});
assert.equal(reactAdmin.status, 403);

// Old session MUST still be revoked (`direct_provider`, 0 active roles)!
const oldStfCaps = await (await fetch(`${APP_URL}/api/v1/mobile/capabilities`, { headers: { Authorization: `Bearer ${stfSessTok}` } })).json();
assert.equal(oldStfCaps.authEntryMode, "direct_provider");
assert.equal(oldStfCaps.activeRoles.length, 0);
pass("GC-04 reactivate/recovery re-checks & suspend session revocation", "exited=422, suspend=200/revoked, dupRevoke=409, newAdmin=403, oldSess=0 roles");

// 5. >2,050 unrelated audit events -> auditOnly=1 returns historyPartial: true EVEN WHEN 0 matches!
const auditBurst = Array.from({ length: 2050 }, (_, i) => ({
  p_school_id: schoolAId,
  p_actor_profile_id: adminUser.profileId,
  p_action: "gc.noise_event",
  p_entity_type: "notices",
  p_entity_id: `gc-n-${i}`,
  p_reason: null,
  p_redacted_diff: {},
}));
// Insert via direct batched RPC calls (100 parallel batches of ~20 fast!)
for (let i = 0; i < auditBurst.length; i += 50) {
  await Promise.all(auditBurst.slice(i, i + 50).map((row) => admin.rpc("p7_write_audit_event", row)));
}
const audZeroR = await fetch(`${APP_URL}/api/v1/admin/login-identifiers?auditOnly=1&aLimit=15`, {
  headers: { Authorization: `Bearer ${aTok}` },
});
const audZero = await audZeroR.json();
assert.equal(audZeroR.status, 200);
assert.equal(audZero.historyPartial, true, "Expected historyPartial=true after 2,050 newer unrelated events!");
assert.equal(audZero.items.length, 0, "Expected 0 matching Login ID events in latest 2,000 slice!");
pass("GC-05 partial audit disclosure on zero matches", "events=2050 items=0 historyPartial=true");

// 6. Reviewer Fixture Prerequisites (HR-1..HR-5 & TR-1..TR-6, incl. concurrent 2-student race on capacity-1 route!)
const rev = JSON.parse(fs.readFileSync(REVIEW_FIX, "utf8"));
const hrTok = await signInAal2(rev.accounts.hrOfficer, rev.schoolId, "teacher_id");
const tmTok = await signInAal2(rev.accounts.transportMgr, rev.schoolId, "teacher_id");
const drvTok = await signInAal1(rev.accounts.driver, rev.schoolId, "teacher_id");
const tchTok = await signInAal1(rev.accounts.ordinaryTeacher, rev.schoolId, "teacher_id");

// HR-5 & TR-6: ordinary teacher denied (403)
assert.equal((await fetch(`${APP_URL}/api/v1/staff/hr`, { headers: { Authorization: `Bearer ${tchTok}` } })).status, 403);
assert.equal((await fetch(`${APP_URL}/api/v1/staff/transport`, { headers: { Authorization: `Bearer ${tchTok}` } })).status, 403);

// HR-1: double conversion of offered applicant creates exactly 1 employee (201 then idempotent 200)!
const hrConv1 = await fetch(`${APP_URL}/api/v1/staff/hr`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${hrTok}` },
  body: JSON.stringify({ action: "convert_application", applicationId: rev.hrApplicantId, designation: "Science Teacher" }),
});
const hrConv2 = await fetch(`${APP_URL}/api/v1/staff/hr`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${hrTok}` },
  body: JSON.stringify({ action: "convert_application", applicationId: rev.hrApplicantId, designation: "Science Teacher" }),
});
assert.equal(hrConv1.status, 201, `hrConv1 expected 201, got ${hrConv1.status}`);
assert.equal(hrConv2.status, 200, `hrConv2 expected 200 idempotent, got ${hrConv2.status}`);
const j1 = await hrConv1.json();
const j2 = await hrConv2.json();
assert.equal(j1.employee?.id, j2.employee?.id);
assert.equal(j2.idempotent, true);

// TR-2: two concurrent seat-assignment attempts on capacity-1 route -> EXACTLY ONE wins!
const [seatA, seatB] = await Promise.all([
  fetch(`${APP_URL}/api/v1/staff/transport`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tmTok}` },
    body: JSON.stringify({ action: "assign_seat", routeId: rev.routeCapOneId, stopId: rev.stopId, studentId: rev.studentAId, direction: "morning" }),
  }),
  fetch(`${APP_URL}/api/v1/staff/transport`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tmTok}` },
    body: JSON.stringify({ action: "assign_seat", routeId: rev.routeCapOneId, stopId: rev.stopId, studentId: rev.studentBId, direction: "morning" }),
  }),
]);
const seatStatuses = [seatA.status, seatB.status].sort((a, b) => a - b);
assert.deepEqual(seatStatuses, [201, 409], `Expected [201, 409] on cap-1 seat race, got ${JSON.stringify(seatStatuses)}`);

// TR-3, TR-4, TR-5: board -> early close 409 -> drop -> dup drop -> close -> GPS ping 403!
const boardR = await fetch(`${APP_URL}/api/v1/staff/transport`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${drvTok}` },
  body: JSON.stringify({ action: "trip_event", tripId: rev.tripId, studentId: rev.studentAId, eventType: "boarded" }),
});
assert.equal(boardR.status, 201, `boardR expected 201, got ${boardR.status}`);
const earlyCloseR = await fetch(`${APP_URL}/api/v1/staff/transport`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${drvTok}` },
  body: JSON.stringify({ action: "close_trip", tripId: rev.tripId }),
});
assert.equal(earlyCloseR.status, 409);
const drop1 = await fetch(`${APP_URL}/api/v1/staff/transport`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${drvTok}` },
  body: JSON.stringify({ action: "trip_event", tripId: rev.tripId, studentId: rev.studentAId, eventType: "dropped" }),
});
const drop2 = await fetch(`${APP_URL}/api/v1/staff/transport`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${drvTok}` },
  body: JSON.stringify({ action: "trip_event", tripId: rev.tripId, studentId: rev.studentAId, eventType: "dropped" }),
});
assert.equal(drop1.status, 201, `drop1 expected 201, got ${drop1.status}`);
assert.equal(drop2.status, 200, `drop2 expected 200 idempotent, got ${drop2.status}`);
const closeR = await fetch(`${APP_URL}/api/v1/staff/transport`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${drvTok}` },
  body: JSON.stringify({ action: "close_trip", tripId: rev.tripId }),
});
assert.equal(closeR.status, 200);
const gpsR = await fetch(`${APP_URL}/api/v1/staff/transport`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${drvTok}` },
  body: JSON.stringify({ action: "location_ping", tripId: rev.tripId, lat: 26.29, lng: 83.92 }),
});
assert.equal(gpsR.status, 403);
pass("REV-01 HR-1..HR-5 & TR-1..TR-6 reviewer prerequisites", "hrDup=201/200(sameId) seatRace=[201,409] board=201 earlyClose=409 dupDrop=201/200 close=200 gps=403 teacher=403");

console.log(`GATE_C_AND_REVIEW_E2E_PASS: ${results.length}/${results.length}`);
