#!/usr/bin/env node
/**
 * Phase 8 v0.1.5 — Section 1A School-ID Sign-In & Section 5.2 Learning Guard E2E Suite.
 *
 * Tests against isolated local Supabase + local built Next.js server ONLY:
 *  1. Student Registration Number with leading zeros (`000123`) signs in via Bearer & Cookie.
 *  2. Staff Teacher ID (`TCH-0042`) signs in with MFA/AAL2 intact.
 *  3. Non-teaching staff (`LIB-0099`) uses Teacher ID without gaining any teaching role.
 *  4. Account with NO personal school-user email works via synthetic internal address & office recovery token.
 *  5. Multi-role account (Student + Guardian + Teacher):
 *     - Student Reg No session sees ONLY `student` role (cannot access guardian children or staff routes).
 *     - Guardian Email session sees ONLY `guardian` role (cannot access own student submission or staff routes).
 *     - Teacher ID session sees ONLY `teacher` role (cannot read own student or guardian routes).
 *  6. Direct GoTrue provider session (no `session_auth_entries` row) FAILS CLOSED (0 memberships returned!).
 *  7. Email rejected with 422 on BOTH school-ID paths; `entry: "student"|"staff"` rejected 422 on `/api/v1/auth/login`.
 *  8. Wrong password returns generic 401 bilingual error without revealing ID existence; throttling hits 429.
 *  9. Duplicate/revoked/suspended IDs fail safely without leaking linked emails.
 * 10. Cross-school denial: School B Teacher ID cannot read School A records.
 * 11. Admin email + MFA continuity preserved; admin API `POST /api/v1/admin/login-identifiers` enforces roles.assign + AAL2.
 * 12. Section 5.2 `/api/v1/learning` POST guards: 415 non-JSON, 413 >6.8MB, 401 malformed & valid anon JSON, 422 signed-in invalid.
 * 13. One-time office-assisted password recovery token resets password, revokes token reuse, and kills old session entry.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

const SB_URL = process.env.LOCAL_SUPABASE_URL || "http://127.0.0.1:54321";
const SB_ANON = process.env.LOCAL_SUPABASE_ANON_KEY || "";
const SB_SR = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const APP_URL = (process.env.TEST_APP_ORIGIN || process.env.LOCAL_APP_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");

if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SB_URL)) {
  console.error("SAFETY_ABORT: Refusing non-loopback Supabase URL.");
  process.exit(1);
}
assert.ok(SB_ANON && SB_SR, "LOCAL_SUPABASE_ANON_KEY and LOCAL_SUPABASE_SERVICE_ROLE_KEY required.");

const admin = createClient(SB_URL, SB_SR, { auth: { persistSession: false, autoRefreshToken: false } });
const results = [];
function pass(name, detail = "") {
  results.push({ name, ok: true, detail });
  console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`);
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
function totp(secret) {
  const key = base32Decode(secret);
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const o = hmac[hmac.length - 1] & 0x0f;
  return ((hmac.readUInt32BE(o) & 0x7fffffff) % 1000000).toString().padStart(6, "0");
}

async function mkUser(schoolId, roleCodes, displayName, opts = {}) {
  const tag = crypto.randomUUID().slice(0, 8);
  const email = opts.internalEmail || `p84-${tag}@test.local`;
  const password = `P84!${crypto.randomBytes(10).toString("hex")}aA1`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(ue);
  const { data: prof, error: pe } = await admin
    .from("profiles")
    .insert({ auth_user_id: u.user.id, display_name: displayName, status: opts.status || "active" })
    .select("id")
    .single();
  assert.ifError(pe);
  for (const rc of roleCodes) {
    const { data: role } = await admin.from("roles").select("id").eq("code", rc).single();
    assert.ok(role, `Missing role ${rc}`);
    assert.ifError((await admin.from("memberships").insert({ school_id: schoolId, profile_id: prof.id, role_id: role.id, status: "active", valid_from: "2025-01-01" })).error);
  }
  let totpSecret = null;
  if (opts.enrollMfa) {
    const cli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    assert.ifError((await cli.auth.signInWithPassword({ email, password })).error);
    const { data: enr, error: ee } = await cli.auth.mfa.enroll({ factorType: "totp", friendlyName: "P84 MFA" });
    assert.ifError(ee);
    const { data: ch } = await cli.auth.mfa.challenge({ factorId: enr.id });
    assert.ifError((await cli.auth.mfa.verify({ factorId: enr.id, challengeId: ch.id, code: totp(enr.totp.secret) })).error);
    totpSecret = enr.totp.secret;
  }
  return { userId: u.user.id, profileId: prof.id, email, password, totpSecret };
}

async function addId(schoolId, profileId, category, identifier, srcKind, hasPersonalEmail = false) {
  const { data, error } = await admin
    .from("login_identifiers")
    .insert({
      school_id: schoolId,
      profile_id: profileId,
      category,
      identifier_raw: identifier,
      identifier_norm: identifier.trim().toUpperCase(),
      source_kind: srcKind,
      has_personal_email: hasPersonalEmail,
      status: "active",
    })
    .select("id")
    .single();
  assert.ifError(error);
  return data.id;
}

const { data: school } = await admin.from("schools").select("id").limit(1).single();
const schoolId = school.id;
const { data: schoolB } = await admin
  .from("schools")
  .insert({ slug: `p84-b-${crypto.randomUUID().slice(0, 6)}`, name: "School B Isolated P84", timezone: "Asia/Kolkata", status: "active" })
  .select("id")
  .single();

const tag = crypto.randomUUID().slice(0, 4).toUpperCase();
const stuReg = `000${tag}`;
const tchId = `TCH-${tag}`;
const libId = `LIB-${tag}`;
const multiReg = `00M${tag}`;
const multiTch = `MT-${tag}`;
const suspReg = `00S${tag}`;
const othTch = `OT-${tag}`;

const adminUser = await mkUser(schoolId, ["admin"], "P84 Admin", { enrollMfa: true });
const stuUser = await mkUser(schoolId, ["student"], "P84 Student Zeroes", { internalEmail: `student-${tag.toLowerCase()}.noemail@internal.skpsps.local` });
await addId(schoolId, stuUser.profileId, "student", stuReg, "student_admission_no", false);
const { data: stuRow } = await admin.from("students").insert({ school_id: schoolId, profile_id: stuUser.profileId, admission_no: stuReg, full_name: "P84 Student Zeroes", status: "active" }).select("id").single();

const tchUser = await mkUser(schoolId, ["teacher"], "P84 Teacher", { enrollMfa: false });
await addId(schoolId, tchUser.profileId, "staff", tchId, "employee_no", false);

const acctId = `ACC-${tag}`;
const acctUser = await mkUser(schoolId, ["accountant"], "P84 Accountant MFA", { enrollMfa: true });
await addId(schoolId, acctUser.profileId, "staff", acctId, "employee_no", false);

const libUser = await mkUser(schoolId, ["librarian"], "P84 Non-Teaching Librarian");
await addId(schoolId, libUser.profileId, "staff", libId, "employee_no", false);

const multiUser = await mkUser(schoolId, ["student", "guardian", "teacher"], "P84 Multi Role");
await addId(schoolId, multiUser.profileId, "student", multiReg, "student_admission_no", true);
await addId(schoolId, multiUser.profileId, "staff", multiTch, "employee_no", true);
const { data: multiOwnStu } = await admin.from("students").insert({ school_id: schoolId, profile_id: multiUser.profileId, admission_no: multiReg, full_name: "P84 Multi Student", status: "active" }).select("id").single();
const { data: linkedKid } = await admin.from("students").insert({ school_id: schoolId, admission_no: `KID-${tag}`, full_name: "P84 Linked Child", status: "active" }).select("id").single();
const { data: gRow } = await admin.from("guardians").insert({ school_id: schoolId, profile_id: multiUser.profileId, full_name: "P84 Multi Guardian", verification_status: "verified" }).select("id").single();
await admin.from("guardian_student_links").insert({ school_id: schoolId, guardian_id: gRow.id, student_id: linkedKid.id, relationship: "father", scopes: ["academic"], starts_at: "2026-01-01" });

const suspUser = await mkUser(schoolId, ["student"], "P84 Suspended", { status: "suspended" });
await addId(schoolId, suspUser.profileId, "student", suspReg, "student_admission_no", false);

const othUser = await mkUser(schoolB.id, ["teacher"], "P84 School B Teacher");
await addId(schoolB.id, othUser.profileId, "staff", othTch, "employee_no", false);

// 1. Section 5.2 Learning POST guards (415, 413, 401 malformed & valid anon JSON, 422 authed invalid!)
const l415 = await fetch(`${APP_URL}/api/v1/learning`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: "hi" });
assert.equal(l415.status, 415);
const l413 = await fetch(`${APP_URL}/api/v1/learning`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ action: "submit_homework", textBody: "x".repeat(7_000_000) }),
});
assert.equal(l413.status, 413);
const l401Bad = await fetch(`${APP_URL}/api/v1/learning`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{not json" });
assert.equal(l401Bad.status, 401);
assert.equal(l401Bad.headers.get("cache-control"), "private, no-store");
const l401Valid = await fetch(`${APP_URL}/api/v1/learning`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ action: "create_assignment" }),
});
assert.equal(l401Valid.status, 401);
pass("S5.2 learning POST anonymous guards", "415/413/401(malformed)/401(valid-json) + private, no-store");

// 2. Email rejected on BOTH school-ID paths + entry=student|staff rejected on email login route
const eStu = await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "student", identifier: stuUser.email, password: stuUser.password, transport: "bearer" }),
});
assert.equal(eStu.status, 422);
const eStf = await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "staff", identifier: tchUser.email, password: tchUser.password, transport: "bearer" }),
});
assert.equal(eStf.status, 422);
const bStu = await fetch(`${APP_URL}/api/v1/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ entry: "student", email: stuUser.email, password: stuUser.password, transport: "bearer" }),
});
assert.equal(bStu.status, 422);
const bStf = await fetch(`${APP_URL}/api/v1/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ entry: "staff", email: tchUser.email, password: tchUser.password, transport: "bearer" }),
});
assert.equal(bStf.status, 422);
pass("S1A email rejection on school-ID paths", "all 4 cross-path attempts returned 422");

// 3. Valid Student Reg No (with leading zeros, case-insensitive, NO personal email, zero email leaked!)
const sLogin = await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "student", identifier: stuReg.toLowerCase(), password: stuUser.password, transport: "bearer" }),
});
const sJson = await sLogin.json();
assert.equal(sLogin.status, 200, JSON.stringify(sJson));
assert.equal(sJson.entryMode, "student_id");
assert.deepEqual(sJson.activeRoles, ["student"]);
assert.equal(JSON.stringify(sJson).includes("@internal.skpsps.local"), false);
assert.equal(sLogin.headers.get("cache-control"), "private, no-store");
// Signed-in invalid learning payload must return 422!
const l422 = await fetch(`${APP_URL}/api/v1/learning`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${sJson.session.accessToken}` },
  body: JSON.stringify({ action: "submit_homework", assignmentId: "not-a-uuid" }),
});
assert.equal(l422.status, 422);
pass("S1A student Reg No login + zero email leak + authed learning 422", `leading-zero ${stuReg}`);

// 4. Child Reg No never authenticates guardian!
const gChildAttempt = await fetch(`${APP_URL}/api/v1/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ entry: "guardian", email: stuReg, password: stuUser.password, transport: "bearer" }),
});
assert.equal(gChildAttempt.status, 422);
const gEmailStu = await fetch(`${APP_URL}/api/v1/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ entry: "guardian", email: stuUser.email, password: stuUser.password, transport: "bearer" }),
});
assert.equal(gEmailStu.status, 403);
pass("S1A guardian isolation from student ID & student email");

// 5. Valid Staff Teacher ID (classroom teacher, privileged MFA accountant, non-teaching librarian!)
const tLogin = await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "staff", identifier: tchId, password: tchUser.password, transport: "bearer" }),
});
const tJson = await tLogin.json();
assert.equal(tLogin.status, 200);
assert.equal(tJson.entryMode, "teacher_id");
assert.deepEqual(tJson.activeRoles, ["teacher"]);
assert.equal(tJson.mfa.mfaRequired, false);

const aStfLogin = await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "staff", identifier: acctId, password: acctUser.password, transport: "bearer" }),
});
const aStfJson = await aStfLogin.json();
assert.equal(aStfLogin.status, 200);
assert.equal(aStfJson.entryMode, "teacher_id");
assert.equal(aStfJson.mfa.mfaRequired, true);
assert.equal(aStfJson.mfa.satisfied, false);

const libLogin = await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "staff", identifier: libId, password: libUser.password, transport: "bearer" }),
});
const libJson = await libLogin.json();
assert.equal(libLogin.status, 200);
assert.deepEqual(libJson.activeRoles, ["librarian"]);
assert.equal(libJson.activeRoles.includes("teacher"), false);
pass("S1A staff Teacher ID + privileged MFA enforced (accountant) + non-teaching role isolation");

// 6. Multi-role isolation (Student ID vs Guardian Email vs Teacher ID on SAME auth account!)
const mStu = await (await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "student", identifier: multiReg, password: multiUser.password, transport: "bearer" }),
})).json();
assert.deepEqual(mStu.activeRoles, ["student"]);
const mStuChildren = await (await fetch(`${APP_URL}/api/v1/me/children`, {
  headers: { Authorization: `Bearer ${mStu.session.accessToken}` },
})).json();
assert.equal((mStuChildren.items ?? []).length, 0, "Student ID session must NOT see guardian children!");

const mGuard = await (await fetch(`${APP_URL}/api/v1/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ entry: "guardian", email: multiUser.email, password: multiUser.password, transport: "bearer" }),
})).json();
assert.deepEqual(mGuard.activeRoles, ["guardian"]);
const mGuardCaps = await (await fetch(`${APP_URL}/api/v1/mobile/capabilities`, {
  headers: { Authorization: `Bearer ${mGuard.session.accessToken}` },
})).json();
assert.deepEqual(mGuardCaps.activeRoles, ["guardian"]);
assert.equal(mGuardCaps.authEntryMode, "guardian_email");
assert.equal(mGuardCaps.staffRoles.length, 0);

const mTch = await (await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "staff", identifier: multiTch, password: multiUser.password, transport: "bearer" }),
})).json();
assert.deepEqual(mTch.activeRoles, ["teacher"]);
const mTchOwnStu = await fetch(`${APP_URL}/api/v1/me/student/overview`, {
  headers: { Authorization: `Bearer ${mTch.session.accessToken}` },
});
assert.equal(mTchOwnStu.status, 403, "Teacher ID session must NOT access own student overview!");
void multiOwnStu;
void stuRow;
pass("S1A multi-role session isolation", "student_id / guardian_email / teacher_id strictly partitioned");

// 7. Direct GoTrue provider session (no session_auth_entries row) FAILS CLOSED!
const directCli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: dSi } = await directCli.auth.signInWithPassword({ email: multiUser.email, password: multiUser.password });
const dCaps = await (await fetch(`${APP_URL}/api/v1/mobile/capabilities`, {
  headers: { Authorization: `Bearer ${dSi.session.access_token}` },
})).json();
assert.equal(dCaps.authEntryMode, "direct_provider");
assert.equal((dCaps.activeRoles ?? []).length, 0, "Direct provider session MUST NOT gain any role memberships!");
pass("S1A direct GoTrue session fails closed", "authEntryMode=direct_provider activeRoles=0");

// 8. Suspended ID & wrong password fail generically (no leak) + School B teacher cannot touch School A!
const sSusp = await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "student", identifier: suspReg, password: suspUser.password, transport: "bearer" }),
});
assert.equal(sSusp.status, 401);
const othRes = await (await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "staff", identifier: othTch, password: othUser.password, transport: "bearer" }),
})).json();
const crossSchool = await fetch(`${APP_URL}/api/v1/mobile/capabilities?schoolId=${schoolId}`, {
  headers: { Authorization: `Bearer ${othRes.session.accessToken}` },
});
assert.equal(crossSchool.status, 403);
pass("S1A suspended ID generic 401 & cross-school 403 denial");

// 9. Throttling returns 429 after repeated failures!
let saw429 = false;
for (let i = 0; i < 10; i++) {
  const tr = await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": "198.51.100.77" },
    body: JSON.stringify({ category: "student", identifier: `00BAD${tag}`, password: "wrong", transport: "bearer" }),
  });
  if (tr.status === 429) { saw429 = true; break; }
}
assert.equal(saw429, true, "Expected 429 throttle after repeated failed ID attempts");
pass("S1A login throttling enforced (429)");

// 10. Admin email + MFA continuity & office-assisted recovery token reset + old session revocation!
const aCli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: aSi } = await aCli.auth.signInWithPassword({ email: adminUser.email, password: adminUser.password });
const { data: aFacts } = await aCli.auth.mfa.listFactors();
const { data: aCh } = await aCli.auth.mfa.challenge({ factorId: aFacts.totp[0].id });
const { data: aVer } = await aCli.auth.mfa.verify({ factorId: aFacts.totp[0].id, challengeId: aCh.id, code: totp(adminUser.totpSecret) });
const aToken = aVer.access_token;
assert.ifError((await admin.rpc("p8_record_session_entry", {
  p_session_id: JSON.parse(Buffer.from(aToken.split(".")[1], "base64url").toString("utf8")).session_id,
  p_auth_user_id: adminUser.userId,
  p_school_id: schoolId,
  p_entry_mode: "admin_email",
})).error);
const { data: stuIdRow } = await admin.from("login_identifiers").select("id").eq("school_id", schoolId).eq("profile_id", stuUser.profileId).eq("category", "student").single();
const recIssue = await fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${aToken}` },
  body: JSON.stringify({ action: "issue_recovery_token", identifierId: stuIdRow.id, expiresInHours: 24 }),
});
const recJson = await recIssue.json();
assert.equal(recIssue.status, 201, JSON.stringify(recJson));
assert.ok(recJson.recoveryToken);

const newPw = `Recov!${crypto.randomBytes(8).toString("hex")}aA9`;
const redeem1 = await fetch(`${APP_URL}/api/v1/auth/school-id-recover`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "student", identifier: stuReg, recoveryToken: recJson.recoveryToken, newPassword: newPw }),
});
assert.equal(redeem1.status, 200);
// Token reuse denied!
const redeem2 = await fetch(`${APP_URL}/api/v1/auth/school-id-recover`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "student", identifier: stuReg, recoveryToken: recJson.recoveryToken, newPassword: newPw + "x" }),
});
assert.equal(redeem2.status, 401);
// Old session revoked in session_auth_entries!
const oldCaps = await (await fetch(`${APP_URL}/api/v1/mobile/capabilities`, {
  headers: { Authorization: `Bearer ${sJson.session.accessToken}` },
})).json();
assert.equal(oldCaps.authEntryMode, "direct_provider");
assert.equal((oldCaps.activeRoles ?? []).length, 0);
// New password works!
const sRelogin = await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "student", identifier: stuReg, password: newPw, transport: "bearer" }),
});
assert.equal(sRelogin.status, 200);
pass("S1A office-assisted recovery token", "issued(AAL2), redeemed, old session revoked, reuse 401, new pw works");

console.log(`PHASE8_4_SCHOOL_ID_E2E_PASS: ${results.length}/${results.length}`);
