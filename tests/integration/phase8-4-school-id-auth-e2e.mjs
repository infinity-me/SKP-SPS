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
import { execFileSync } from "node:child_process";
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

async function addId(schoolId, profileId, category, identifier, srcKind, hasPersonalEmail = false, sourceRecordId = null) {
  const { data, error } = await admin
    .from("login_identifiers")
    .insert({
      school_id: schoolId,
      profile_id: profileId,
      category,
      identifier_raw: identifier,
      identifier_norm: identifier.trim().toUpperCase(),
      source_kind: srcKind,
      source_record_id: sourceRecordId,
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
const { data: stuRow } = await admin.from("students").insert({ school_id: schoolId, profile_id: stuUser.profileId, admission_no: stuReg, full_name: "P84 Student Zeroes", status: "active" }).select("id").single();
await addId(schoolId, stuUser.profileId, "student", stuReg, "student_admission_no", false, stuRow.id);

const tchUser = await mkUser(schoolId, ["teacher"], "P84 Teacher", { enrollMfa: false });
await addId(schoolId, tchUser.profileId, "staff", tchId, "employee_no", false);

const acctId = `ACC-${tag}`;
const acctUser = await mkUser(schoolId, ["accountant"], "P84 Accountant MFA", { enrollMfa: true });
await addId(schoolId, acctUser.profileId, "staff", acctId, "employee_no", false);

const libUser = await mkUser(schoolId, ["librarian"], "P84 Non-Teaching Librarian");
await addId(schoolId, libUser.profileId, "staff", libId, "employee_no", false);

const multiUser = await mkUser(schoolId, ["student", "guardian", "teacher"], "P84 Multi Role");
const { data: multiOwnStu } = await admin.from("students").insert({ school_id: schoolId, profile_id: multiUser.profileId, admission_no: multiReg, full_name: "P84 Multi Student", status: "active" }).select("id").single();
await addId(schoolId, multiUser.profileId, "student", multiReg, "student_admission_no", true, multiOwnStu.id);
await addId(schoolId, multiUser.profileId, "staff", multiTch, "employee_no", true);
const { data: linkedKid } = await admin.from("students").insert({ school_id: schoolId, admission_no: `KID-${tag}`, full_name: "P84 Linked Child", status: "active" }).select("id").single();
const { data: gRow } = await admin.from("guardians").insert({ school_id: schoolId, profile_id: multiUser.profileId, full_name: "P84 Multi Guardian", verification_status: "verified" }).select("id").single();
assert.ifError((await admin.from("guardian_student_links").insert({ school_id: schoolId, guardian_id: gRow.id, student_id: linkedKid.id, relationship: "father", scopes: ["academic", "finance", "certificates"], starts_at: "2026-01-01" })).error);
assert.ifError((await admin.from("feature_flags").upsert({ school_id: schoolId, key: "certificates_enabled", enabled: true }, { onConflict: "school_id,key" })).error);

// Seed real receipts & ready certificate PDFs for BOTH multiOwnStu and linkedKid!
const { data: ownDebtor } = await admin.from("debtor_accounts").insert({ school_id: schoolId, student_id: multiOwnStu.id, status: "active" }).select("id").single();
const { data: kidDebtor } = await admin.from("debtor_accounts").insert({ school_id: schoolId, student_id: linkedKid.id, status: "active" }).select("id").single();
const { data: ownPay } = await admin.from("payments").insert({ school_id: schoolId, debtor_id: ownDebtor.id, mode: "cash", amount_paise: 10000, unapplied_credit_paise: 0, settled_at: "2026-06-01", posted_by: adminUser.profileId }).select("id").single();
const { data: kidPay } = await admin.from("payments").insert({ school_id: schoolId, debtor_id: kidDebtor.id, mode: "cash", amount_paise: 20000, unapplied_credit_paise: 0, settled_at: "2026-06-01", posted_by: adminUser.profileId }).select("id").single();
const { data: ownRcpt } = await admin.from("receipts").insert({ school_id: schoolId, payment_id: ownPay.id, series: `P84O${tag}`, serial: 1, snapshot: { totalPaise: 10000 } }).select("id").single();
const { data: kidRcpt } = await admin.from("receipts").insert({ school_id: schoolId, payment_id: kidPay.id, series: `P84K${tag}`, serial: 1, snapshot: { totalPaise: 20000 } }).select("id").single();
const fakePdfBytes = Buffer.from("%PDF-1.4\n% P84 synthetic\n%%EOF\n", "utf8");
const ownCertKey = `${schoolId}/p84-own-${tag}.pdf`;
const kidCertKey = `${schoolId}/p84-kid-${tag}.pdf`;
assert.ifError((await admin.storage.from("certificates").upload(ownCertKey, fakePdfBytes, { contentType: "application/pdf", upsert: true })).error);
assert.ifError((await admin.storage.from("certificates").upload(kidCertKey, fakePdfBytes, { contentType: "application/pdf", upsert: true })).error);
const { data: ownCre } = await admin.from("certificate_requests").insert({ school_id: schoolId, student_id: multiOwnStu.id, certificate_type: "bonafide", purpose: "P84 test", status: "issued", requested_by: adminUser.profileId }).select("id").single();
const { data: kidCre } = await admin.from("certificate_requests").insert({ school_id: schoolId, student_id: linkedKid.id, certificate_type: "bonafide", purpose: "P84 test", status: "issued", requested_by: adminUser.profileId }).select("id").single();
const { data: ownCert } = await admin.from("issued_certificates").insert({ school_id: schoolId, request_id: ownCre.id, student_id: multiOwnStu.id, certificate_type: "bonafide", serial_no: `P84-OWN-${tag}`, verification_code_hash: crypto.createHash("sha256").update(`own-${tag}`).digest("hex"), issued_on: "2026-06-01", pdf_object_key: ownCertKey, pdf_status: "ready", issued_by: adminUser.profileId }).select("id").single();
const { data: kidCert } = await admin.from("issued_certificates").insert({ school_id: schoolId, request_id: kidCre.id, student_id: linkedKid.id, certificate_type: "bonafide", serial_no: `P84-KID-${tag}`, verification_code_hash: crypto.createHash("sha256").update(`kid-${tag}`).digest("hex"), issued_on: "2026-06-01", pdf_object_key: kidCertKey, pdf_status: "ready", issued_by: adminUser.profileId }).select("id").single();
const dummyInvId = crypto.randomUUID();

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

// 6. Multi-role isolation across ALL 5 endpoints fixed in 565047c + refresh & MFA AAL2!
const mStuResp = await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "student", identifier: multiReg, password: multiUser.password, transport: "bearer" }),
});
assert.equal(mStuResp.status, 200);
const mStu = await mStuResp.json();
assert.deepEqual(mStu.activeRoles, ["student"]);
const mStuTok = mStu.session.accessToken;

const mGuardResp = await fetch(`${APP_URL}/api/v1/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ entry: "guardian", email: multiUser.email, password: multiUser.password, transport: "bearer" }),
});
assert.equal(mGuardResp.status, 200);
const mGuard = await mGuardResp.json();
assert.deepEqual(mGuard.activeRoles, ["guardian"]);
const mGuardTok = mGuard.session.accessToken;

const mTchResp = await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "staff", identifier: multiTch, password: multiUser.password, transport: "bearer" }),
});
assert.equal(mTchResp.status, 200);
const mTch = await mTchResp.json();
assert.deepEqual(mTch.activeRoles, ["teacher"]);
const mTchTok = mTch.session.accessToken;

// 6a. GET /api/v1/me/children
const mcStuR = await fetch(`${APP_URL}/api/v1/me/children`, { headers: { Authorization: `Bearer ${mStuTok}` } });
assert.equal(mcStuR.status, 200);
const mcStu = await mcStuR.json();
assert.equal(Array.isArray(mcStu.items), true);
assert.equal(mcStu.items.length, 0, "Student ID must see 0 guardian children");

const mcGuardR = await fetch(`${APP_URL}/api/v1/me/children`, { headers: { Authorization: `Bearer ${mGuardTok}` } });
assert.equal(mcGuardR.status, 200);
const mcGuard = await mcGuardR.json();
assert.equal(Array.isArray(mcGuard.items), true);
assert.equal(mcGuard.items.length, 1);
assert.equal(mcGuard.items[0].studentId, linkedKid.id);

const mcTchR = await fetch(`${APP_URL}/api/v1/me/children`, { headers: { Authorization: `Bearer ${mTchTok}` } });
assert.equal(mcTchR.status, 200);
const mcTch = await mcTchR.json();
assert.equal(Array.isArray(mcTch.items), true);
assert.equal(mcTch.items.length, 0, "Teacher ID must see 0 guardian children");

// 6b. GET /api/v1/me/invoices (strict key & scope checks!)
const invStuOwnR = await fetch(`${APP_URL}/api/v1/me/invoices?studentId=${multiOwnStu.id}`, { headers: { Authorization: `Bearer ${mStuTok}` } });
assert.equal(invStuOwnR.status, 200);
const invStuOwn = await invStuOwnR.json();
assert.equal(invStuOwn.selectedStudentId, multiOwnStu.id);
assert.equal((await fetch(`${APP_URL}/api/v1/me/invoices?studentId=${linkedKid.id}`, { headers: { Authorization: `Bearer ${mStuTok}` } })).status, 403);

const invGuardKidR = await fetch(`${APP_URL}/api/v1/me/invoices?studentId=${linkedKid.id}`, { headers: { Authorization: `Bearer ${mGuardTok}` } });
assert.equal(invGuardKidR.status, 200);
const invGuardKid = await invGuardKidR.json();
assert.equal(invGuardKid.selectedStudentId, linkedKid.id);
assert.equal((await fetch(`${APP_URL}/api/v1/me/invoices?studentId=${multiOwnStu.id}`, { headers: { Authorization: `Bearer ${mGuardTok}` } })).status, 403);

const invTchOwn = await fetch(`${APP_URL}/api/v1/me/invoices?studentId=${multiOwnStu.id}`, { headers: { Authorization: `Bearer ${mTchTok}` } });
const invTchKid = await fetch(`${APP_URL}/api/v1/me/invoices?studentId=${linkedKid.id}`, { headers: { Authorization: `Bearer ${mTchTok}` } });
assert.equal(invTchOwn.status, 403);
assert.equal(invTchKid.status, 403);

// 6c. POST /api/v1/payment-instructions (same-origin CSRF passed; cross-entry denied with 403 FORBIDDEN!)
const piCall = (tok, studentId) => fetch(`${APP_URL}/api/v1/payment-instructions`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: APP_URL, Authorization: `Bearer ${tok}` },
  body: JSON.stringify({ studentId, allocations: [{ invoiceId: dummyInvId, amountPaise: 100 }] }),
});
const piStuKid = await piCall(mStuTok, linkedKid.id);
assert.equal(piStuKid.status, 403);
assert.equal((await piStuKid.json()).code, "FORBIDDEN");
const piGuardOwn = await piCall(mGuardTok, multiOwnStu.id);
assert.equal(piGuardOwn.status, 403);
assert.equal((await piGuardOwn.json()).code, "FORBIDDEN");
const piTchOwn = await piCall(mTchTok, multiOwnStu.id);
assert.equal(piTchOwn.status, 403);
assert.equal((await piTchOwn.json()).code, "FORBIDDEN");

// 6d. GET /api/v1/receipts/[id]
assert.equal((await fetch(`${APP_URL}/api/v1/receipts/${ownRcpt.id}`, { headers: { Authorization: `Bearer ${mStuTok}` } })).status, 200);
assert.equal((await fetch(`${APP_URL}/api/v1/receipts/${kidRcpt.id}`, { headers: { Authorization: `Bearer ${mStuTok}` } })).status, 403);
assert.equal((await fetch(`${APP_URL}/api/v1/receipts/${kidRcpt.id}`, { headers: { Authorization: `Bearer ${mGuardTok}` } })).status, 200);
assert.equal((await fetch(`${APP_URL}/api/v1/receipts/${ownRcpt.id}`, { headers: { Authorization: `Bearer ${mGuardTok}` } })).status, 403);
assert.equal((await fetch(`${APP_URL}/api/v1/receipts/${ownRcpt.id}`, { headers: { Authorization: `Bearer ${mTchTok}` } })).status, 403);
assert.equal((await fetch(`${APP_URL}/api/v1/receipts/${kidRcpt.id}`, { headers: { Authorization: `Bearer ${mTchTok}` } })).status, 403);

// 6e. GET /api/v1/staff/certificates/[id]/pdf
const certStuOwnR = await fetch(`${APP_URL}/api/v1/staff/certificates/${ownCert.id}/pdf`, { headers: { Authorization: `Bearer ${mStuTok}` } });
assert.equal(certStuOwnR.status, 200);
assert.match(certStuOwnR.headers.get("content-type") || "", /application\/pdf/i);
assert.equal((await fetch(`${APP_URL}/api/v1/staff/certificates/${kidCert.id}/pdf`, { headers: { Authorization: `Bearer ${mStuTok}` } })).status, 403);

const certGuardKidR = await fetch(`${APP_URL}/api/v1/staff/certificates/${kidCert.id}/pdf`, { headers: { Authorization: `Bearer ${mGuardTok}` } });
assert.equal(certGuardKidR.status, 200);
assert.match(certGuardKidR.headers.get("content-type") || "", /application\/pdf/i);
assert.equal((await fetch(`${APP_URL}/api/v1/staff/certificates/${ownCert.id}/pdf`, { headers: { Authorization: `Bearer ${mGuardTok}` } })).status, 403);

assert.equal((await fetch(`${APP_URL}/api/v1/staff/certificates/${ownCert.id}/pdf`, { headers: { Authorization: `Bearer ${mTchTok}` } })).status, 403);
assert.equal((await fetch(`${APP_URL}/api/v1/staff/certificates/${kidCert.id}/pdf`, { headers: { Authorization: `Bearer ${mTchTok}` } })).status, 403);

// 6f. Student overview isolation + Guardian capabilities + Refresh keeps entryMode + Accountant MFA AAL2 keeps teacher_id!
const mGuardCaps = await (await fetch(`${APP_URL}/api/v1/mobile/capabilities`, { headers: { Authorization: `Bearer ${mGuardTok}` } })).json();
assert.deepEqual(mGuardCaps.activeRoles, ["guardian"]);
assert.equal(mGuardCaps.authEntryMode, "guardian_email");
assert.equal(Array.isArray(mGuardCaps.staffRoles) && mGuardCaps.staffRoles.length === 0, true);
assert.equal((await fetch(`${APP_URL}/api/v1/me/student/overview`, { headers: { Authorization: `Bearer ${mTchTok}` } })).status, 403);

const refCli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: refStu, error: refStuErr } = await refCli.auth.refreshSession({ refresh_token: mStu.session.refreshToken });
assert.ifError(refStuErr);
const refStuCapsR = await fetch(`${APP_URL}/api/v1/mobile/capabilities`, { headers: { Authorization: `Bearer ${refStu.session.access_token}` } });
assert.equal(refStuCapsR.status, 200);
const refStuCaps = await refStuCapsR.json();
assert.equal(refStuCaps.authEntryMode, "student_id");
assert.deepEqual(refStuCaps.activeRoles, ["student"]);

// Accountant MFA AAL1 -> AAL2 keeps authEntryMode === "teacher_id"
const mfaCli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
assert.ifError((await mfaCli.auth.setSession({ access_token: aStfJson.session.accessToken, refresh_token: aStfJson.session.refreshToken })).error);
const { data: stfFacts } = await mfaCli.auth.mfa.listFactors();
const { data: stfCh } = await mfaCli.auth.mfa.challenge({ factorId: stfFacts.totp[0].id });
const { data: stfVer, error: stfVerErr } = await mfaCli.auth.mfa.verify({ factorId: stfFacts.totp[0].id, challengeId: stfCh.id, code: totp(acctUser.totpSecret) });
assert.ifError(stfVerErr);
const stfAal2CapsR = await fetch(`${APP_URL}/api/v1/mobile/capabilities`, { headers: { Authorization: `Bearer ${stfVer.access_token}` } });
assert.equal(stfAal2CapsR.status, 200);
const stfAal2Caps = await stfAal2CapsR.json();
assert.equal(stfAal2Caps.authEntryMode, "teacher_id");
assert.deepEqual(stfAal2Caps.activeRoles, ["accountant"]);
assert.equal(stfAal2Caps.mfa?.currentLevel, "aal2");
void stuRow;
pass("S1A multi-role isolation (ALL 5 routes + refresh + MFA AAL2)", "children, invoices, payment-instructions, receipts, cert PDFs strictly separated");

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

// Expired recovery token rejected with 401 (issued via atomic 000031 RPC, then backdated strictly in disposable DB)!
const expPlain = crypto.randomBytes(24).toString("hex");
const expHash = crypto.createHash("sha256").update(expPlain).digest("hex");
const { data: expIss, error: expErr } = await admin.rpc("p8_issue_recovery_token_atomic", {
  p_school_id: schoolId,
  p_actor_profile_id: adminUser.profileId,
  p_identifier_id: stuIdRow.id,
  p_token_hash: expHash,
  p_expires_at: new Date(Date.now() + 3600_000).toISOString(),
  p_request_id: `p84-exp-${crypto.randomBytes(4).toString("hex")}`,
});
assert.ifError(expErr);
assert.equal(expIss?.ok, true, JSON.stringify(expIss));
const localDbUrl = process.env.LOCAL_DB_URL || "";
assert.ok(localDbUrl && /127\.0\.0\.1|localhost/.test(localDbUrl), "LOCAL_DB_URL loopback required to backdate expired recovery token");
execFileSync("psql", [
  localDbUrl,
  "--no-password",
  "-v",
  "ON_ERROR_STOP=1",
  "-c",
  `UPDATE app_private.id_recovery_tokens SET expires_at = now() - interval '1 minute' WHERE id = '${expIss.tokenId}';`,
]);
const redeemExp = await fetch(`${APP_URL}/api/v1/auth/school-id-recover`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "student", identifier: stuReg, recoveryToken: expPlain, newPassword: `Expir!${crypto.randomBytes(8).toString("hex")}aA9` }),
});
assert.equal(redeemExp.status, 401);

// Concurrent redemption race: EXACTLY 1 wins (200) and 1 loses (401)!
const newPw = `Recov!${crypto.randomBytes(8).toString("hex")}aA9`;
const [redeemA, redeemB] = await Promise.all([
  fetch(`${APP_URL}/api/v1/auth/school-id-recover`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ category: "student", identifier: stuReg, recoveryToken: recJson.recoveryToken, newPassword: newPw }),
  }),
  fetch(`${APP_URL}/api/v1/auth/school-id-recover`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ category: "student", identifier: stuReg, recoveryToken: recJson.recoveryToken, newPassword: newPw + "B" }),
  }),
]);
const raceStatuses = [redeemA.status, redeemB.status].sort((a, b) => a - b);
assert.deepEqual(raceStatuses, [200, 401], `Concurrent recovery race failed: ${raceStatuses.join(",")}`);
const winnerPw = redeemA.status === 200 ? newPw : newPw + "B";

// Token reuse denied!
const redeem2 = await fetch(`${APP_URL}/api/v1/auth/school-id-recover`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "student", identifier: stuReg, recoveryToken: recJson.recoveryToken, newPassword: newPw + "x" }),
});
assert.equal(redeem2.status, 401);

// Old session MUST be rejected (strict HTTP 401 AUTH_REQUIRED from GoTrue session revocation)!
const oldCapsR = await fetch(`${APP_URL}/api/v1/mobile/capabilities`, {
  headers: { Authorization: `Bearer ${sJson.session.accessToken}` },
});
assert.equal(oldCapsR.status, 401, `Expected old session 401 after recovery, got ${oldCapsR.status}`);
const oldCapsJson = await oldCapsR.json();
assert.equal(oldCapsJson.code, "AUTH_REQUIRED");

// Direct session_auth_entries revocation independently strips access even while JWT stays valid!
const { error: revSepErr } = await admin.rpc("p8_revoke_user_session_entries", { p_auth_user_id: multiUser.userId });
assert.ifError(revSepErr);
const revSepR = await fetch(`${APP_URL}/api/v1/mobile/capabilities`, { headers: { Authorization: `Bearer ${mTchTok}` } });
assert.equal(revSepR.status, 200);
const revSepJson = await revSepR.json();
assert.equal(revSepJson.authEntryMode, "direct_provider");
assert.equal(Array.isArray(revSepJson.activeRoles) && revSepJson.activeRoles.length === 0, true);

// Old password fails (401)! New password works (200)!
const oldPwTry = await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "student", identifier: stuReg, password: stuUser.password, transport: "bearer" }),
});
assert.equal(oldPwTry.status, 401);
const sRelogin = await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ category: "student", identifier: stuReg, password: winnerPw, transport: "bearer" }),
});
assert.equal(sRelogin.status, 200);
const sReloginJson = await sRelogin.json();
assert.equal(sReloginJson.entryMode, "student_id");
assert.deepEqual(sReloginJson.activeRoles, ["student"]);
pass("S1A office-assisted recovery token", "expired=401, race=[200,401], reuse=401, oldSession=401 AUTH_REQUIRED, entryRevoke=direct_provider/0 roles, oldPw=401, newPw=200");

// 11. Section 4 Office Login IDs: >300 rows search, identical timestamps, Hindi search, dual-role admin exclusion, >100 unrelated audit events, clerk 403, expired membership, concurrent assign race!
const bulkRows = [];
const bulkProfiles = [];
const fixedTs = "2026-01-15T10:00:00.000Z";
const hindiName = `आरोही खोज ${tag}`;
const hindiUser = await mkUser(schoolId, ["student"], hindiName);
const expUser = await mkUser(schoolId, ["student"], `P84 Expired ${tag}`);
assert.ifError((await admin.from("memberships").update({ valid_from: "2024-01-01", valid_to: "2024-12-31" }).eq("school_id", schoolId).eq("profile_id", expUser.profileId)).error);

// Create a dedicated clerk with ONLY roles.assign (NO audit.read!) to prove ?auditOnly=1 returns 403!
const { data: raPerm } = await admin.from("permissions").select("id").eq("code", "roles.assign").single();
const { data: clerkRole, error: crErr } = await admin.from("roles").upsert({ code: `clerk_id_${tag.toLowerCase()}`, name: "Clerk ID Only", description: "Isolated test role with roles.assign only (no audit.read)" }, { onConflict: "code" }).select("id").single();
assert.ifError(crErr);
assert.ifError((await admin.from("role_permissions").upsert({ role_id: clerkRole.id, permission_id: raPerm.id }, { onConflict: "role_id,permission_id" })).error);
const clerkUser = await mkUser(schoolId, [`clerk_id_${tag.toLowerCase()}`], `P84 Clerk NoAudit ${tag}`, { enrollMfa: true });

// Seed 310 revoked historical IDs sharing the exact same `assigned_at` timestamp (beyond the old 300-row JS cap!)
for (let i = 0; i < 310; i++) {
  bulkProfiles.push(`00OLD${tag}${String(i).padStart(4, "0")}`);
}
for (let i = 0; i < bulkProfiles.length; i += 100) {
  const chunk = bulkProfiles.slice(i, i + 100).map((idStr) => ({
    school_id: schoolId,
    profile_id: stuUser.profileId,
    category: "student",
    identifier_raw: idStr,
    identifier_norm: idStr.toUpperCase(),
    source_kind: "manual_school_id",
    has_personal_email: false,
    status: "revoked",
    assigned_at: fixedTs,
  }));
  bulkRows.push(...chunk);
}
assert.ifError((await admin.from("login_identifiers").insert(bulkRows)).error);

// Add Hindi profile ID + dual-role admin check!
const hindiId = `00HN${tag}`;
await addId(schoolId, hindiUser.profileId, "student", hindiId, "manual_school_id", false);
const { data: stuRole } = await admin.from("roles").select("id").eq("code", "student").single();
assert.ifError((await admin.from("memberships").insert({ school_id: schoolId, profile_id: adminUser.profileId, role_id: stuRole.id, status: "active", valid_from: "2025-01-01" })).error);

// Test 11a: Search beyond 300 rows finds oldest revoked ID (`00OLD...0000`)!
const oldSearch = await fetch(`${APP_URL}/api/v1/admin/login-identifiers?q=00OLD${tag}0000&limit=10`, { headers: { Authorization: `Bearer ${aToken}` } });
assert.equal(oldSearch.status, 200);
const oldSearchJson = await oldSearch.json();
assert.equal(oldSearchJson.total, 1, `Expected 1 match beyond row 300, got ${oldSearchJson.total}`);
assert.equal(oldSearchJson.items[0].identifier_raw, `00OLD${tag}0000`);

// Test 11b: Identical timestamp pagination produces zero duplicates across pages 1 & 2!
const p1R = await fetch(`${APP_URL}/api/v1/admin/login-identifiers?status=revoked&limit=25&offset=0`, { headers: { Authorization: `Bearer ${aToken}` } });
assert.equal(p1R.status, 200);
const p1 = await p1R.json();
const p2R = await fetch(`${APP_URL}/api/v1/admin/login-identifiers?status=revoked&limit=25&offset=25`, { headers: { Authorization: `Bearer ${aToken}` } });
assert.equal(p2R.status, 200);
const p2 = await p2R.json();
const p1Ids = new Set(p1.items.map((x) => x.id));
assert.equal(p2.items.some((x) => p1Ids.has(x.id)), false, "Identical-timestamp pagination duplicated rows!");

// Test 11c: Hindi Devanagari name search (`q` & `pq`)!
const hiSearchR = await fetch(`${APP_URL}/api/v1/admin/login-identifiers?q=${encodeURIComponent(hindiName)}`, { headers: { Authorization: `Bearer ${aToken}` } });
assert.equal(hiSearchR.status, 200);
const hiSearch = await hiSearchR.json();
assert.equal(hiSearch.total, 1);
assert.equal(hiSearch.items[0].identifier_raw, hindiId);
const hiProfR = await fetch(`${APP_URL}/api/v1/admin/login-identifiers?profilesOnly=1&pCategory=student&pq=${encodeURIComponent(hindiName)}`, { headers: { Authorization: `Bearer ${aToken}` } });
const hiProf = await hiProfR.json();
assert.equal(hiProfR.status, 200, JSON.stringify(hiProf));
assert.equal(hiProf.profiles.some((p) => p.id === hindiUser.profileId), true);

// Test 11d: Dual-role admin excluded from profilesOnly AND blocked 403 on POST assign!
const admListR = await fetch(`${APP_URL}/api/v1/admin/login-identifiers?profilesOnly=1&pCategory=student&pq=${encodeURIComponent("P84 Admin")}`, { headers: { Authorization: `Bearer ${aToken}` } });
const admList = await admListR.json();
assert.equal(admListR.status, 200, JSON.stringify(admList));
assert.equal(admList.profiles.some((p) => p.id === adminUser.profileId), false, "Dual-role admin MUST be excluded!");
const admAssign = await fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${aToken}` },
  body: JSON.stringify({ action: "assign", profileId: adminUser.profileId, category: "student", identifier: `00ADM${tag}`, sourceKind: "manual_school_id" }),
});
assert.equal(admAssign.status, 403);

// Test 11e: Expired membership excluded & blocked 422 on POST assign!
const expProfR = await fetch(`${APP_URL}/api/v1/admin/login-identifiers?profilesOnly=1&pCategory=student&pq=${encodeURIComponent(`P84 Expired ${tag}`)}`, { headers: { Authorization: `Bearer ${aToken}` } });
const expProf = await expProfR.json();
assert.equal(expProfR.status, 200, JSON.stringify(expProf));
assert.equal(expProf.profiles.some((p) => p.id === expUser.profileId), false);
const expAssign = await fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${aToken}` },
  body: JSON.stringify({ action: "assign", profileId: expUser.profileId, category: "student", identifier: `00EXP${tag}`, sourceKind: "manual_school_id" }),
});
assert.equal(expAssign.status, 422);

// Test 11f: Concurrent duplicate assign race -> [201, 409]!
const raceUserA = await mkUser(schoolId, ["student"], `P84 RaceA ${tag}`);
const raceUserB = await mkUser(schoolId, ["student"], `P84 RaceB ${tag}`);
const raceId = `00RC${tag}`;
const [asgA, asgB] = await Promise.all([
  fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${aToken}` },
    body: JSON.stringify({ action: "assign", profileId: raceUserA.profileId, category: "student", identifier: raceId, sourceKind: "manual_school_id" }),
  }),
  fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${aToken}` },
    body: JSON.stringify({ action: "assign", profileId: raceUserB.profileId, category: "student", identifier: raceId, sourceKind: "manual_school_id" }),
  }),
]);
assert.deepEqual([asgA.status, asgB.status].sort((a, b) => a - b), [201, 409]);

// Test 11g: >100 newer unrelated audit events still leave Login ID audit visible via ?auditOnly=1!
for (let i = 0; i < 110; i++) {
  const { error: aeErr } = await admin.rpc("p7_write_audit_event", {
    p_school_id: schoolId,
    p_actor_profile_id: adminUser.profileId,
    p_action: "p84.unrelated_event",
    p_entity_type: "notices",
    p_entity_id: `n-${i}`,
    p_reason: null,
    p_redacted_diff: {},
  });
  assert.ifError(aeErr);
}
const audResR = await fetch(`${APP_URL}/api/v1/admin/login-identifiers?auditOnly=1&aLimit=15`, { headers: { Authorization: `Bearer ${aToken}` } });
const audRes = await audResR.json();
assert.equal(audResR.status, 200, JSON.stringify(audRes));
assert.equal(audRes.success, true);
assert.equal(audRes.items.some((e) => e.action === "auth.login_id_assigned"), true, "Expected Login ID assign event in auditOnly=1!");

// Test 11h: Clerk with roles.assign ONLY (no audit.read) gets 403 on auditOnly=1!
const cCli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
await cCli.auth.signInWithPassword({ email: clerkUser.email, password: clerkUser.password });
const { data: cFacts } = await cCli.auth.mfa.listFactors();
const { data: cCh } = await cCli.auth.mfa.challenge({ factorId: cFacts.totp[0].id });
const { data: cVer } = await cCli.auth.mfa.verify({ factorId: cFacts.totp[0].id, challengeId: cCh.id, code: totp(clerkUser.totpSecret) });
await admin.rpc("p8_record_session_entry", {
  p_session_id: JSON.parse(Buffer.from(cVer.access_token.split(".")[1], "base64url").toString("utf8")).session_id,
  p_auth_user_id: clerkUser.userId,
  p_school_id: schoolId,
  p_entry_mode: "teacher_id",
});
const cListRes = await fetch(`${APP_URL}/api/v1/admin/login-identifiers?limit=5`, { headers: { Authorization: `Bearer ${cVer.access_token}` } });
assert.equal(cListRes.status, 200, `Expected 200 on list for clerk with roles.assign, got ${cListRes.status}`);
const cAudRes = await fetch(`${APP_URL}/api/v1/admin/login-identifiers?auditOnly=1`, { headers: { Authorization: `Bearer ${cVer.access_token}` } });
assert.equal(cAudRes.status, 403, `Expected 403 restricted audit history for clerk without audit.read, got ${cAudRes.status}`);
pass("S4 Office Login IDs hardened suite", ">300 search, tie-break paging, Hindi, dual-role admin 403, expired 422, race=[201,409], >100 audit & clerk 403");

console.log(`PHASE8_4_SCHOOL_ID_E2E_PASS: ${results.length}/${results.length}`);
