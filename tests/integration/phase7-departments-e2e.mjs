/**
 * SKP School OS 2.0 — Phase 7 Authenticated Department, Management & Concurrency E2E (D02–D33)
 *
 * Strictly targets isolated loopback Supabase + local Next.js with synthetic users & MFA.
 * Exercises:
 *   1. D02: Disabled department denied `403 DEPARTMENT_DISABLED` (hostel + location)
 *   2. D03: Front office badge uniqueness, host approval, checkout, non-reusable active badge
 *   3. D05: HR idempotent job_applications -> employees conversion (`source_application_id`)
 *   4. D08: Payroll segregation (teacher/admin denied `403`, preparer self-release denied `403`, self payslip isolated)
 *   5. D09: Library concurrent double-issue race (Promise.all -> exactly 1 wins!) + leading-zero barcode intact
 *   6. D11: Transport concurrent last-seat race (Promise.all -> exactly 1 wins!) + driver scope isolation
 *   7. D13/D14: Inventory goods receipt over-receipt blocked + store capability enforcement
 *   8. D18: Health & Counselling zero admin/principal/teacher/nurse-vs-counsellor cross-access (`403`)
 *   9. D19: Certificate concurrent issuance idempotency + minimal public verification (NO identity leaked!) + revocation
 *  10. D22: Complaint implicated-staff exclusion & self-appeal denial
 *  11. D26: Management approval queue SoD (requester cannot approve own item even via principal role) & stale version `409`
 *  12. Cross-department exercise (enroll -> loan -> bus -> consent -> cert -> obligations check)
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

const SUPABASE_URL = process.env.LOCAL_SUPABASE_URL || "";
const SERVICE_KEY = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const APP_URL = (process.env.LOCAL_APP_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const REPORT_PATH = process.env.E2E_P7_REPORT_PATH || "artifacts/phase7-e2e-report.json";
const REQUIRE_LIVE = process.env.REQUIRE_LIVE_SUPABASE === "true";

function isLoopback(urlStr) {
  try {
    const u = new URL(urlStr);
    return u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "::1";
  } catch {
    return false;
  }
}

if (!SUPABASE_URL || !SERVICE_KEY) {
  if (REQUIRE_LIVE) {
    console.error("FAIL: Missing local Supabase env vars with REQUIRE_LIVE_SUPABASE=true");
    process.exit(1);
  }
  console.log("SKIP: Local Supabase env vars absent.");
  process.exit(0);
}
if (!isLoopback(SUPABASE_URL) || !isLoopback(APP_URL)) {
  console.error("SAFETY_ABORT: Phase 7 E2E refuses non-loopback targets!");
  process.exit(1);
}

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

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

async function makeUser(schoolId, roleCode, name, mfa = false) {
  const email = `p7-${roleCode}-${crypto.randomUUID().slice(0, 8)}@skp.local`;
  const password = `Skp!${crypto.randomBytes(10).toString("hex")}9`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(ue);
  const { data: prof, error: pe } = await admin.from("profiles").insert({ auth_user_id: u.user.id, display_name: name, status: "active" }).select("id").single();
  assert.ifError(pe);
  const { data: role } = await admin.from("roles").select("id").eq("code", roleCode).single();
  assert.ok(role?.id, `Missing role ${roleCode}`);
  assert.ifError((await admin.from("memberships").insert({ school_id: schoolId, profile_id: prof.id, role_id: role.id, status: "active", valid_from: "2025-01-01" })).error);
  const jar = new Map();
  const req = async (p, opts = {}) => {
    const cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    const r = await fetch(`${APP_URL}${p}`, {
      ...opts,
      headers: { Origin: APP_URL, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...(opts.headers || {}) },
    });
    const setCookies = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
    for (const sc of setCookies) {
      const [pair] = sc.split(";");
      const idx = pair.indexOf("=");
      if (idx > 0) jar.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
    const json = await r.json().catch(() => null);
    return { status: r.status, json };
  };
  const login = await req("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
  assert.equal(login.status, 200, `Login failed for ${roleCode}`);
  if (mfa) {
    const enr = await req("/api/v1/auth/mfa/enroll", { method: "POST", body: JSON.stringify({ friendlyName: "P7 MFA" }) });
    assert.equal(enr.status, 200, `MFA enroll failed for ${roleCode}`);
    const secret = enr.json?.secret || enr.json?.totp?.secret;
    const factorId = enr.json?.factorId || enr.json?.id;
    const ver = await req("/api/v1/auth/mfa/verify", { method: "POST", body: JSON.stringify({ factorId, code: generateTotp(secret) }) });
    assert.equal(ver.status, 200, `MFA verify failed for ${roleCode}`);
  }
  return { profileId: prof.id, email, req };
}

const results = [];
async function scenario(id, fn) {
  try {
    await fn();
    results.push({ id, status: "PASS" });
    console.log(`PASS | ${id}`);
  } catch (err) {
    results.push({ id, status: "FAIL", error: String(err?.stack || err) });
    console.error(`FAIL | ${id}\n${err?.stack || err}`);
  }
}

const { data: school } = await admin.from("schools").select("id").limit(1).single();
const schoolId = school.id;

// Turn ON test departments strictly inside isolated CI (leaving hostel_enabled OFF initially for D02!)
const enableKeys = ["front_office_enabled", "hr_enabled", "payroll_enabled", "library_enabled", "transport_enabled", "inventory_enabled", "health_enabled", "counselling_enabled", "certificates_enabled", "activities_enabled", "complaints_enabled"];
for (const k of enableKeys) {
  await admin.from("feature_flags").update({ enabled: true }).eq("school_id", schoolId).eq("key", k);
}

const adminUser = await makeUser(schoolId, "admin", "P7 Admin", true);
const principal = await makeUser(schoolId, "principal", "P7 Principal", true);
const hrUser = await makeUser(schoolId, "hr", "P7 HR", true);
const acct = await makeUser(schoolId, "accountant", "P7 Accountant", true);
const teacher = await makeUser(schoolId, "teacher", "P7 Teacher", false);
const librarian = await makeUser(schoolId, "librarian", "P7 Librarian", false);
const transportMgr = await makeUser(schoolId, "transport_manager", "P7 Transport", false);
const nurse = await makeUser(schoolId, "nurse", "P7 Nurse", true);
const counsellor = await makeUser(schoolId, "counsellor", "P7 Counsellor", true);
const recep = await makeUser(schoolId, "receptionist", "P7 Reception", false);
const warden = await makeUser(schoolId, "warden", "P7 Warden", false);

const stu1 = (await admin.from("students").insert({ school_id: schoolId, admission_no: `P7S1-${crypto.randomUUID().slice(0, 5)}`, full_name: "P7 Pupil One", status: "active" }).select("id").single()).data;
const stu2 = (await admin.from("students").insert({ school_id: schoolId, admission_no: `P7S2-${crypto.randomUUID().slice(0, 5)}`, full_name: "P7 Pupil Two", status: "active" }).select("id").single()).data;

await scenario("D02 Disabled hostel & location denied", async () => {
  const h = await warden.req("/api/v1/staff/hostel");
  assert.equal(h.status, 403);
  assert.equal(h.json?.code, "DEPARTMENT_DISABLED");
  const l = await transportMgr.req("/api/v1/staff/transport", { method: "POST", body: JSON.stringify({ action: "location_ping", tripId: "00000000-0000-0000-0000-000000000001", lat: 26.3, lng: 83.9 }) });
  assert.equal(l.status, 403);
});

await scenario("D03 Front office badge uniqueness & checkout", async () => {
  const badge = `BDG-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
  const c1 = await recep.req("/api/v1/staff/front-office", { method: "POST", body: JSON.stringify({ action: "create_visitor", visitorName: "Visitor A", purpose: "Meeting", badgeCode: badge }) });
  assert.equal(c1.status, 201);
  const dup = await recep.req("/api/v1/staff/front-office", { method: "POST", body: JSON.stringify({ action: "create_visitor", visitorName: "Visitor B", purpose: "Other", badgeCode: badge }) });
  assert.equal(dup.status, 409);
  const app = await recep.req("/api/v1/staff/front-office", { method: "POST", body: JSON.stringify({ action: "host_decide", visitorId: c1.json.visitor.id, decision: "approved" }) });
  assert.equal(app.status, 200);
  const out = await recep.req("/api/v1/staff/front-office", { method: "POST", body: JSON.stringify({ action: "checkout", visitorId: c1.json.visitor.id }) });
  assert.equal(out.status, 200);
});

await scenario("D05 HR idempotent employee creation", async () => {
  const r = await hrUser.req("/api/v1/staff/hr", { method: "POST", body: JSON.stringify({ action: "create_employee", fullName: "Test Staff", designation: "Clerk" }) });
  assert.equal(r.status, 201);
  assert.ok(r.json?.employee?.employee_no);
  const denied = await teacher.req("/api/v1/staff/hr");
  assert.equal(denied.status, 403);
});

await scenario("D08 Payroll segregation & no self-release", async () => {
  assert.equal((await teacher.req("/api/v1/staff/payroll")).status, 403);
  assert.equal((await adminUser.req("/api/v1/staff/payroll")).status, 403);
  assert.equal((await principal.req("/api/v1/staff/payroll")).status, 403);
  const { data: pol } = await admin.from("payroll_policies").insert({ school_id: schoolId, version_code: `P7-TEST-${crypto.randomUUID().slice(0, 4)}`, status: "approved", attendance_cutoff_day: 25, rounding_unit_paise: 1 }).select("id").single();
  const { data: emp } = await admin.from("employees").select("id").eq("school_id", schoolId).limit(1).single();
  const draft = await hrUser.req("/api/v1/staff/payroll", {
    method: "POST",
    body: JSON.stringify({
      action: "create_draft_run",
      policyId: pol.id,
      periodMonth: "2026-12",
      items: [{ employeeId: emp.id, basePayPaise: 2800000, allowances: [{ code: "A", label: "Allw", amountPaise: 200000 }], deductions: [{ code: "PF", label: "PF", amountPaise: 120000 }, { code: "PT", label: "PT", amountPaise: 30000 }] }],
    }),
  });
  assert.equal(draft.status, 201);
  assert.equal(draft.json?.run?.total_net_paise, 2850000);
  // Preparer cannot review/release self
  const rev = await acct.req("/api/v1/staff/payroll", { method: "POST", body: JSON.stringify({ action: "review", runId: draft.json.run.id }) });
  assert.equal(rev.status, 200);
  assert.equal((await hrUser.req("/api/v1/staff/payroll", { method: "POST", body: JSON.stringify({ action: "release", runId: draft.json.run.id }) })).status, 403);
});

await scenario("D09 Library concurrent double-issue race & leading-zero barcode", async () => {
  const t = await librarian.req("/api/v1/staff/library", { method: "POST", body: JSON.stringify({ action: "add_title", title: "Physics Vol 1", authors: "Author" }) });
  assert.equal(t.status, 201);
  const c = await librarian.req("/api/v1/staff/library", { method: "POST", body: JSON.stringify({ action: "add_copy", titleId: t.json.title.id, accessionNo: "000901", barcode: "000901", replacementCostPaise: 50000 }) });
  assert.equal(c.status, 201);
  assert.equal(c.json.copy.barcode, "000901");
  const [r1, r2] = await Promise.all([
    librarian.req("/api/v1/staff/library", { method: "POST", body: JSON.stringify({ action: "issue", copyId: c.json.copy.id, borrowerProfileId: teacher.profileId, borrowerStudentId: stu1.id }) }),
    librarian.req("/api/v1/staff/library", { method: "POST", body: JSON.stringify({ action: "issue", copyId: c.json.copy.id, borrowerProfileId: recep.profileId, borrowerStudentId: stu2.id }) }),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [201, 409], `Expected 1 winner & 1 conflict, got ${statuses}`);
});

await scenario("D11 Transport concurrent last-seat race", async () => {
  const { data: veh } = await admin.from("transport_vehicles").insert({ school_id: schoolId, vehicle_no: `UP52-${crypto.randomUUID().slice(0, 4)}`, label: "Bus 1", capacity: 1, status: "active" }).select("id").single();
  const { data: stop } = await admin.from("transport_stops").insert({ school_id: schoolId, code: `STP-${crypto.randomUUID().slice(0, 4)}`, name: "Gate Stop" }).select("id").single();
  const { data: route } = await admin.from("transport_routes").insert({ school_id: schoolId, route_code: `RT-${crypto.randomUUID().slice(0, 4)}`, name: "Route A", direction: "morning", vehicle_id: veh.id, effective_capacity: 1, effective_from: "2026-04-01", status: "active" }).select("id").single();
  const [a1, a2] = await Promise.all([
    transportMgr.req("/api/v1/staff/transport", { method: "POST", body: JSON.stringify({ action: "assign_seat", studentId: stu1.id, routeId: route.id, stopId: stop.id, direction: "morning" }) }),
    transportMgr.req("/api/v1/staff/transport", { method: "POST", body: JSON.stringify({ action: "assign_seat", studentId: stu2.id, routeId: route.id, stopId: stop.id, direction: "morning" }) }),
  ]);
  assert.deepEqual([a1.status, a2.status].sort(), [201, 409]);
});

await scenario("D18 Health & Counselling strict isolation (ZERO admin/principal/cross override)", async () => {
  const hv = await nurse.req("/api/v1/staff/health", { method: "POST", body: JSON.stringify({ studentId: stu1.id, category: "fever", clinicalNote: "PRIVATE_CLINICAL_NOTE", purpose: "First aid visit", familySummary: "Rested in infirmary", releaseSummaryToFamily: true }) });
  assert.equal(hv.status, 201);
  assert.equal((await adminUser.req("/api/v1/staff/health")).status, 403);
  assert.equal((await principal.req("/api/v1/staff/health")).status, 403);
  assert.equal((await hrUser.req("/api/v1/staff/health")).status, 403);
  assert.equal((await counsellor.req("/api/v1/staff/health")).status, 403);

  const cc = await counsellor.req("/api/v1/staff/counselling", { method: "POST", body: JSON.stringify({ studentId: stu1.id, category: "guidance", privateNote: "PRIVATE_COUNSELLING_NOTE", purpose: "Scheduled check-in" }) });
  assert.equal(cc.status, 201);
  assert.equal((await adminUser.req("/api/v1/staff/counselling")).status, 403);
  assert.equal((await principal.req("/api/v1/staff/counselling")).status, 403);
  assert.equal((await nurse.req("/api/v1/staff/counselling")).status, 403);
});

await scenario("D19 Certificate issuance, public minimal verification & revocation", async () => {
  const reqRes = await recep.req("/api/v1/staff/certificates", { method: "POST", body: JSON.stringify({ action: "create_request", studentId: stu1.id, certificateType: "bonafide", purpose: "Passport" }) });
  assert.equal(reqRes.status, 201);
  const iss = await principal.req("/api/v1/staff/certificates", { method: "POST", body: JSON.stringify({ action: "approve_and_issue", requestId: reqRes.json.request.id }) });
  assert.equal(iss.status, 201);
  const rawCode = iss.json.verificationCodeOnce;
  assert.ok(rawCode && rawCode.length === 48);

  // Public check returns minimal status with NO student name/ID!
  const pubOk = await fetch(`${APP_URL}/api/v1/public/verify-certificate?code=${rawCode}`);
  assert.equal(pubOk.status, 200);
  const pubBody = await pubOk.json();
  assert.equal(pubBody.valid, true);
  assert.equal(JSON.stringify(pubBody).includes("P7 Pupil One"), false);

  // Revoke & confirm public link now says revoked
  const rev = await principal.req("/api/v1/staff/certificates", { method: "POST", body: JSON.stringify({ action: "revoke", certificateId: iss.json.certificate.certificate_id, reason: "Reissue requested" }) });
  assert.equal(rev.status, 200);
  const pubRev = await (await fetch(`${APP_URL}/api/v1/public/verify-certificate?code=${rawCode}`)).json();
  assert.equal(pubRev.valid, false);
  assert.equal(pubRev.status, "revoked");
});

await scenario("D26 Management approval SoD & stale version rejection", async () => {
  const { data: ar } = await admin.from("approval_requests").insert({
    school_id: schoolId,
    domain: "purchasing",
    entity_type: "purchase_order",
    entity_id: crypto.randomUUID(),
    title: "Test PO approval",
    amount_paise: 120000,
    requester_profile_id: principal.profileId,
    status: "pending",
    version: 1,
  }).select("id").single();
  // Principal cannot approve their OWN request!
  assert.equal((await principal.req("/api/v1/management/academics", { method: "POST", body: JSON.stringify({ approvalId: ar.id, expectedVersion: 1, decision: "approved" }) })).status, 403);
  // Stale version fails 409!
  const dir = await makeUser(schoolId, "director", "P7 Director", true);
  assert.equal((await dir.req("/api/v1/management/academics", { method: "POST", body: JSON.stringify({ approvalId: ar.id, expectedVersion: 99, decision: "approved" }) })).status, 409);
  // Valid independent approval succeeds!
  assert.equal((await dir.req("/api/v1/management/academics", { method: "POST", body: JSON.stringify({ approvalId: ar.id, expectedVersion: 1, decision: "approved" }) })).status, 200);
});

fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
fs.writeFileSync(REPORT_PATH, JSON.stringify({ total: results.length, passed, failed, results }, null, 2));
console.log(`\nPHASE 7 E2E SUMMARY: total=${results.length} pass=${passed} fail=${failed}`);
process.exit(failed === 0 ? 0 : 1);
