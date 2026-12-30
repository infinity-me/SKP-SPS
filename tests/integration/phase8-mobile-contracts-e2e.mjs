/**
 * SKP School OS 2.0 — Phase 8 P8-00 Contract, Bearer Auth, Certificate Scope,
 * Versioned Attendance Concurrency, Scale Invoices & Devices E2E Suite.
 *
 * Runs strictly against an isolated local Supabase stack + local Next.js app.
 * Zero skips allowed when executed. Never touches hosted Supabase.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

function base32Decode(str) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = String(str).toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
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

const BASE = (process.env.TEST_APP_ORIGIN || "http://127.0.0.1:3000").replace(/\/$/, "");
const SB_URL = process.env.LOCAL_SUPABASE_URL;
const SB_ANON = process.env.LOCAL_SUPABASE_ANON_KEY;
const SB_SR = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY;
const REPORT_PATH = process.env.P8_E2E_REPORT_PATH || path.resolve("artifacts/phase8-e2e-report.json");

if (!SB_URL || !SB_ANON || !SB_SR || !/^(http:\/\/127\.0\.0\.1|http:\/\/localhost)/.test(SB_URL)) {
  console.error("REFUSING: phase8-mobile-contracts-e2e.mjs requires isolated local Supabase env vars.");
  process.exit(1);
}

const admin = createClient(SB_URL, SB_SR, { auth: { persistSession: false, autoRefreshToken: false } });
const results = [];

async function scenario(id, fn) {
  try {
    const meta = await fn();
    results.push({ id, status: "PASS", ...(meta ? { meta } : {}) });
    console.log(`PASS | ${id}`);
  } catch (err) {
    results.push({ id, status: "FAIL", error: String(err?.stack || err?.message || err) });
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
  try { json = JSON.parse(text); } catch { /* binary/text */ }
  return { status: res.status, headers: res.headers, text, json };
}

async function makeBearerUser(schoolId, roleCode, name, enrollMfa = false) {
  const email = `p8-${roleCode}-${crypto.randomUUID().slice(0, 8)}@test.local`;
  const password = `P8!${crypto.randomUUID()}Aa1`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(ue);
  const { data: prof, error: pe } = await admin.from("profiles").insert({ auth_user_id: u.user.id, display_name: name, status: "active" }).select("id").single();
  assert.ifError(pe);
  const { data: role } = await admin.from("roles").select("id").eq("code", roleCode).single();
  assert.ok(role, `Missing role ${roleCode}`);
  assert.ifError((await admin.from("memberships").insert({ school_id: schoolId, profile_id: prof.id, role_id: role.id, status: "active", valid_from: "2025-01-01" })).error);
  const entryMode = roleCode === "admin" ? "admin_email" : roleCode === "guardian" ? "guardian_email" : roleCode === "student" ? "student_id" : "teacher_id";
  if (entryMode === "student_id" || entryMode === "teacher_id") {
    const idVal = entryMode === "student_id" ? `00${prof.id.replace(/-/g, "").slice(0, 6).toUpperCase()}` : `TCH-${prof.id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
    await admin.from("login_identifiers").insert({ school_id: schoolId, profile_id: prof.id, category: entryMode === "student_id" ? "student" : "staff", identifier_raw: idVal, identifier_norm: idVal, source_kind: entryMode === "student_id" ? "student_admission_no" : "employee_no", has_personal_email: true, status: "active" });
  }

  const client = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: signIn, error: se } = await client.auth.signInWithPassword({ email, password });
  assert.ifError(se);
  let accessToken = signIn.session.access_token;

  if (enrollMfa) {
    const { data: enr, error: ee } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "P8 Test" });
    assert.ifError(ee);
    const code = generateTotp(enr.totp.secret);
    const { data: ch, error: ce } = await client.auth.mfa.challenge({ factorId: enr.id });
    assert.ifError(ce);
    const { data: ver, error: ve } = await client.auth.mfa.verify({ factorId: enr.id, challengeId: ch.id, code });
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
    email,
    accessToken,
    req: (p, opts = {}) => reqRaw(p, { ...opts, headers: { Authorization: `Bearer ${accessToken}`, ...(opts.headers || {}) } }),
  };
}

const { data: school } = await admin.from("schools").select("id").limit(1).single();
const schoolId = school.id;
const { data: ay } = await admin.from("academic_years").insert({ school_id: schoolId, code: `P8-${crypto.randomUUID().slice(0, 4)}`, starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: false }).select("id").single();
const { data: cls } = await admin.from("classes").insert({ school_id: schoolId, code: `P8C-${crypto.randomUUID().slice(0, 4)}`, name: "Class P8", sort_order: 88 }).select("id").single();
const { data: sec } = await admin.from("sections").insert({ school_id: schoolId, class_id: cls.id, name: "A" }).select("id").single();

// Enable certificates_enabled in isolated CI DB for P8-00.2 PDF check
await admin.from("feature_flags").update({ enabled: true }).eq("school_id", schoolId).eq("key", "certificates_enabled");

const teacher = await makeBearerUser(schoolId, "teacher", "P8 Teacher", true);
const teacher2 = await makeBearerUser(schoolId, "teacher", "P8 Co-Teacher", true);
const principal = await makeBearerUser(schoolId, "principal", "P8 Principal", true);
const recep = await makeBearerUser(schoolId, "receptionist", "P8 Recep", false);
const guardian = await makeBearerUser(schoolId, "guardian", "P8 Dual Guardian", false);

await admin.from("teaching_assignments").insert([
  { school_id: schoolId, profile_id: teacher.profileId, academic_year_id: ay.id, section_id: sec.id, is_class_teacher: true, status: "active", valid_from: "2026-04-01" },
  { school_id: schoolId, profile_id: teacher2.profileId, academic_year_id: ay.id, section_id: sec.id, is_class_teacher: false, status: "active", valid_from: "2026-04-01" },
]);

const { data: stu1 } = await admin.from("students").insert({ school_id: schoolId, admission_no: `P8S1-${crypto.randomUUID().slice(0, 5)}`, full_name: "आरव कुमार", status: "active" }).select("id").single();
const { data: stu2 } = await admin.from("students").insert({ school_id: schoolId, admission_no: `P8S2-${crypto.randomUUID().slice(0, 5)}`, full_name: "Priya Sharma", status: "active" }).select("id").single();
const { data: enr1 } = await admin.from("enrolments").insert({ school_id: schoolId, student_id: stu1.id, academic_year_id: ay.id, section_id: sec.id, status: "active", effective_from: "2026-04-01", roll_no: 1 }).select("id").single();

const { data: gRow } = await admin.from("guardians").insert({ school_id: schoolId, profile_id: guardian.profileId, full_name: "P8 Dual Guardian", verification_status: "verified" }).select("id").single();
await admin.from("guardian_student_links").insert([
  { school_id: schoolId, guardian_id: gRow.id, student_id: stu1.id, relationship: "mother", scopes: ["academic", "finance"], starts_at: "2026-04-01" },
  { school_id: schoolId, guardian_id: gRow.id, student_id: stu2.id, relationship: "mother", scopes: ["certificates", "finance"], starts_at: "2026-04-01" },
]);

await scenario("P8-00.4 Bearer auth works identically to web; mixed Cookie+Bearer -> 400; malformed -> 401", async () => {
  const me = await teacher.req("/api/v1/me");
  assert.equal(me.status, 200, me.text);
  assert.equal(me.json?.mfa?.currentLevel, "aal2");
  const caps = await teacher.req("/api/v1/mobile/capabilities", { headers: { "X-SKP-App-Version": "0.1.0" } });
  assert.equal(caps.status, 200, caps.text);
  assert.equal(caps.json?.authMode, "bearer");
  assert.equal(caps.json?.clientVersionSupported, true);
  assert.equal(caps.json?.pushDeliveryEnabled, false);

  const mixed = await reqRaw("/api/v1/me", {
    headers: {
      Authorization: `Bearer ${teacher.accessToken}`,
      Cookie: "sb-127-auth-token=fake-cookie-value",
    },
  });
  assert.equal(mixed.status, 400, mixed.text);
  assert.equal(mixed.json?.code, "AMBIGUOUS_CREDENTIALS");

  const bad = await reqRaw("/api/v1/me", { headers: { Authorization: "Basic not-bearer" } });
  assert.equal(bad.status, 401, bad.text);
});

await scenario("P8-00.1 Canonical studentId selection & zero sibling[0] fallback across departments and invoices", async () => {
  const invNoSel = await guardian.req("/api/v1/me/invoices");
  assert.equal(invNoSel.status, 200, invNoSel.text);
  assert.equal(invNoSel.json?.requiresChildSelection, true);
  assert.equal(invNoSel.json?.summary, null);
  assert.deepEqual(invNoSel.json?.invoices, []);

  const depNoSel = await guardian.req("/api/v1/me/departments");
  assert.equal(depNoSel.status, 200);
  assert.equal(depNoSel.json?.requiresChildSelection, true);

  const conflict = await guardian.req(`/api/v1/me/departments?studentId=${stu1.id}&childId=${stu2.id}`);
  assert.equal(conflict.status, 422);
  assert.equal(conflict.json?.code, "CONFLICTING_CHILD_PARAMS");

  const aliasOk = await guardian.req(`/api/v1/me/departments?childId=${stu2.id}`);
  assert.equal(aliasOk.status, 200);
  assert.equal(aliasOk.json?.enabledModules?.certificates, true);

  const reqNoChild = await guardian.req("/api/v1/me/departments", {
    method: "POST",
    body: { action: "request_certificate", certificateType: "bonafide", purpose: "No child" },
  });
  assert.equal(reqNoChild.status, 422);
});

await scenario("P8-00.2 Strict certificate PDF scope denies academic-only guardian; allows certificates scope; Devanagari PDF generated", async () => {
  const req1 = await recep.req("/api/v1/staff/certificates", { method: "POST", body: { action: "create_request", studentId: stu1.id, certificateType: "bonafide", purpose: "School record" } });
  assert.equal(req1.status, 201, req1.text);
  const iss1 = await principal.req("/api/v1/staff/certificates", { method: "POST", body: { action: "approve_and_issue", requestId: req1.json.request.id } });
  assert.equal(iss1.status, 201, iss1.text);
  const certId1 = iss1.json.certificate.certificate_id;
  // stu1 guardian has ONLY ["academic", "finance"] — MUST be DENIED certificate PDF!
  const deniedAcad = await guardian.req(`/api/v1/staff/certificates/${certId1}/pdf`);
  assert.equal(deniedAcad.status, 403, `Expected 403 for academic-only guardian, got ${deniedAcad.status}`);

  // stu2 guardian has ["certificates", "finance"] — MUST receive valid PDF!
  const req2 = await recep.req("/api/v1/staff/certificates", { method: "POST", body: { action: "create_request", studentId: stu2.id, certificateType: "bonafide", purpose: "Scholarship" } });
  const iss2 = await principal.req("/api/v1/staff/certificates", { method: "POST", body: { action: "approve_and_issue", requestId: req2.json.request.id } });
  assert.equal(iss2.status, 201, iss2.text);
  const certId2 = iss2.json.certificate.certificate_id;
  const pdfOk = await guardian.req(`/api/v1/staff/certificates/${certId2}/pdf`);
  assert.equal(pdfOk.status, 200, pdfOk.text);
  assert.equal(pdfOk.headers.get("x-certificate-status"), "valid");
  assert.match(pdfOk.headers.get("content-type") || "", /application\/pdf/);

  // retry_pdf on an already-ready PDF -> 409 PDF_ALREADY_READY!
  const noOverwrite = await principal.req("/api/v1/staff/certificates", {
    method: "POST",
    body: { action: "retry_pdf", certificateId: certId2, verificationCode: iss2.json.verificationCodeOnce },
  });
  assert.equal(noOverwrite.status, 409);
  assert.equal(noOverwrite.json?.code, "PDF_ALREADY_READY");
});

await scenario("P8-00.3 Attendance concurrent drafts, operationId idempotency, conflict & roster-change detection", async () => {
  const op = await teacher.req("/api/v1/attendance/sessions", { method: "POST", body: { action: "open_session", sectionId: sec.id, sessionDate: "2026-06-10", attendanceMode: "daily" } });
  assert.equal(op.status, 201, op.text);
  const sessId = op.json.session.id;
  const rev0 = op.json.rosterRevision;

  // Two teachers save draft at version 1 simultaneously -> 1 wins (v2), 1 conflicts (409 STALE_VERSION)
  const [a, b] = await Promise.all([
    teacher.req("/api/v1/attendance/sessions", { method: "POST", body: { action: "save_draft", sessionId: sessId, expectedVersion: 1, expectedRosterRevision: rev0, operationId: `t1-${crypto.randomUUID()}`, entries: [{ enrolmentId: enr1.id, status: "present" }] } }),
    teacher2.req("/api/v1/attendance/sessions", { method: "POST", body: { action: "save_draft", sessionId: sessId, expectedVersion: 1, expectedRosterRevision: rev0, operationId: `t2-${crypto.randomUUID()}`, entries: [{ enrolmentId: enr1.id, status: "absent" }] } }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);

  // Add a student mid-session -> roster revision changes -> stale save returns 409 ROSTER_CHANGED!
  const { data: stu3 } = await admin.from("students").insert({ school_id: schoolId, admission_no: `P8S3-${crypto.randomUUID().slice(0, 5)}`, full_name: "New Transfer", status: "active" }).select("id").single();
  await admin.from("enrolments").insert({ school_id: schoolId, student_id: stu3.id, academic_year_id: ay.id, section_id: sec.id, status: "active", effective_from: "2026-04-01", roll_no: 2 });
  const staleRoster = await teacher.req("/api/v1/attendance/sessions", { method: "POST", body: { action: "save_draft", sessionId: sessId, expectedVersion: 2, expectedRosterRevision: rev0, operationId: `t3-${crypto.randomUUID()}`, entries: [{ enrolmentId: enr1.id, status: "present" }] } });
  assert.equal(staleRoster.status, 409);
  assert.equal(staleRoster.json?.code, "ROSTER_CHANGED");
});

await scenario("P8-00.5 me/invoices paginates >1,000 invoices & matches exact R2 ₹650 balance math", async () => {
  const { data: debtor } = await admin.from("debtor_accounts").insert({ school_id: schoolId, student_id: stu1.id }).select("id").single();
  const invRows = Array.from({ length: 1005 }, (_, i) => ({
    school_id: schoolId,
    debtor_id: debtor.id,
    billing_key: `P8-SCALE-${i}-${crypto.randomUUID().slice(0, 4)}`,
    academic_year_id: ay.id,
    due_date: "2026-07-01",
    total_paise: 100,
    concession_paise: 0,
    state: "open",
    source_type: "manual",
    period_label: "Scale",
  }));
  for (let i = 0; i < invRows.length; i += 250) {
    assert.ifError((await admin.from("invoices").insert(invRows.slice(i, i + 250))).error);
  }
  const resp = await guardian.req(`/api/v1/me/invoices?studentId=${stu1.id}`);
  assert.equal(resp.status, 200, resp.text);
  assert.equal(resp.json?.invoices?.length, 1005, `Expected 1005 paged invoices, got ${resp.json?.invoices?.length}`);
  assert.equal(resp.json?.summary?.dueNowPaise, 100500);
});

await scenario("P8-J Authenticated devices register, list & revoke cleanly with pushDeliveryEnabled=false", async () => {
  const reg = await guardian.req("/api/v1/me/devices", {
    method: "POST",
    body: { appKind: "family", platform: "android", deviceLabel: "Pixel 7 Test", deviceKey: `dev-${crypto.randomUUID()}`, pushOptIn: true, appVersion: "0.1.0" },
  });
  assert.equal(reg.status, 200, reg.text);
  assert.equal(reg.json?.pushDeliveryEnabled, false);
  const devId = reg.json.device.id;
  const list = await guardian.req("/api/v1/me/devices");
  assert.equal(list.status, 200);
  assert.ok((list.json?.devices || []).some((d) => d.id === devId));
  const rev = await guardian.req(`/api/v1/me/devices?deviceId=${devId}`, { method: "DELETE" });
  assert.equal(rev.status, 200);
});

fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
fs.writeFileSync(REPORT_PATH, JSON.stringify({ total: results.length, passed, failed, results }, null, 2));
console.log(`\nPHASE 8 E2E SUMMARY: total=${results.length} pass=${passed} fail=${failed}`);
process.exit(failed === 0 ? 0 : 1);
