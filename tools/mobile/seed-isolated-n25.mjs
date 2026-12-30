#!/usr/bin/env node
/**
 * Isolated N25 School-Day Fixture Seeder (`tools/mobile/seed-isolated-n25.mjs`).
 *
 * Strictly loopback-only! Refuses any non-local Supabase URL or missing RUN_MARKER.
 * Seeds prerequisites ONLY (accounts, classes, teaching assignments, guardian links,
 * ₹650 exact partial/credit/reversal ledger for Pupil A, finance withheld for Sibling B,
 * expired guardian link, unrelated school & pupil).
 * All assessed school-day actions (homework publish, absence, submit North/South,
 * review/return/release) happen through the VISIBLE app UIs!
 *
 * Never prints passwords, tokens, or TOTP secrets to stdout!
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

const SB_URL = process.env.LOCAL_SUPABASE_URL || "";
const SB_ANON = process.env.LOCAL_SUPABASE_ANON_KEY || "";
const SB_SR = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const RUN_MARKER = process.env.RUN_MARKER || "";
const OUT_FILE = process.argv.find((a) => a.startsWith("--out="))?.slice(6) || "/tmp/skp-n25-fixture.json";

if (!SB_URL || !SB_ANON || !SB_SR) {
  console.error("ABORT: LOCAL_SUPABASE_URL, LOCAL_SUPABASE_ANON_KEY, LOCAL_SUPABASE_SERVICE_ROLE_KEY required.");
  process.exit(1);
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SB_URL)) {
  console.error("SAFETY_ABORT: Refusing non-loopback Supabase URL.");
  process.exit(1);
}
if (!/^[a-z0-9][a-z0-9_-]{5,63}$/i.test(RUN_MARKER)) {
  console.error("ABORT: RUN_MARKER (6-64 safe chars) is required for isolated fixture preflight.");
  process.exit(1);
}

const admin = createClient(SB_URL, SB_SR, { auth: { persistSession: false, autoRefreshToken: false } });

function base32Decode(str) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = String(str).toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = "";
  for (const ch of clean) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function generateTotp(secret) {
  const key = base32Decode(secret);
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  return ((hmac.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, "0");
}

async function createUserAccount(schoolId, roleCode, displayName, enrollMfa = false, schoolIdVal = null) {
  const tag = `${RUN_MARKER.slice(0, 8)}-${crypto.randomUUID().slice(0, 6)}`;
  const email = `n25-${roleCode}-${tag}@test.local`;
  const password = `N25!${crypto.randomBytes(12).toString("hex")}aA1`;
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

  let registrationNo = null;
  let teacherId = null;
  if (roleCode === "student" || (roleCode !== "guardian" && roleCode !== "admin")) {
    const idStr = schoolIdVal || (roleCode === "student" ? `00${prof.id.replace(/-/g, "").slice(0, 6).toUpperCase()}` : `TCH-${prof.id.replace(/-/g, "").slice(0, 6).toUpperCase()}`);
    assert.ifError((await admin.from("login_identifiers").insert({
      school_id: schoolId,
      profile_id: prof.id,
      category: roleCode === "student" ? "student" : "staff",
      identifier_raw: idStr,
      identifier_norm: idStr.toUpperCase(),
      source_kind: roleCode === "student" ? "student_admission_no" : "employee_no",
      has_personal_email: false,
      status: "active",
    })).error);
    if (roleCode === "student") registrationNo = idStr;
    else teacherId = idStr;
  }

  let totpSecret = null;
  if (enrollMfa) {
    const cli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: si, error: se } = await cli.auth.signInWithPassword({ email, password });
    assert.ifError(se);
    const { data: enr, error: ee } = await cli.auth.mfa.enroll({ factorType: "totp", friendlyName: "N25 Staff MFA" });
    assert.ifError(ee);
    const { data: ch, error: ce } = await cli.auth.mfa.challenge({ factorId: enr.id });
    assert.ifError(ce);
    const { error: ve } = await cli.auth.mfa.verify({ factorId: enr.id, challengeId: ch.id, code: generateTotp(enr.totp.secret) });
    assert.ifError(ve);
    totpSecret = enr.totp.secret;
    void si;
  }

  return { userId: u.user.id, profileId: prof.id, email, password, totpSecret, registrationNo, teacherId };
}

const { data: school } = await admin.from("schools").select("id").limit(1).single();
const schoolId = school.id;

// Second unrelated school for cross-school isolation checks
const { data: otherSchool, error: osErr } = await admin
  .from("schools")
  .insert({ slug: `other-iso-${RUN_MARKER.slice(0, 6).toLowerCase()}`, name: `Other Isolated School ${RUN_MARKER.slice(0, 6)}`, timezone: "Asia/Kolkata", status: "active" })
  .select("id")
  .single();
assert.ifError(osErr);

for (const key of ["library_enabled", "certificates_enabled", "inventory_enabled", "payroll_enabled", "activities_enabled", "complaints_enabled", "transport_enabled", "hr_enabled"]) {
  await admin.from("feature_flags").upsert({ school_id: schoolId, key, enabled: true }, { onConflict: "school_id,key" });
}

const { data: ay } = await admin.from("academic_years").insert({ school_id: schoolId, code: `N25-${RUN_MARKER.slice(0, 6)}`, starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: true }).select("id").single();
const { data: cls } = await admin.from("classes").insert({ school_id: schoolId, code: `N25C-${crypto.randomUUID().slice(0, 4)}`, name: "Class N25-6", sort_order: 95 }).select("id").single();
const { data: secA } = await admin.from("sections").insert({ school_id: schoolId, class_id: cls.id, name: "A" }).select("id").single();
const { data: secB } = await admin.from("sections").insert({ school_id: schoolId, class_id: cls.id, name: "B" }).select("id").single();
const { data: subj } = await admin.from("subjects").insert({ school_id: schoolId, code: `N25S-${crypto.randomUUID().slice(0, 4)}`, name: "Geography N25" }).select("id").single();

const teacher = await createUserAccount(schoolId, "teacher", "N25 Teacher Aarav", true);
const substitute = await createUserAccount(schoolId, "teacher", "N25 Cover Meera", false);
const unassignedTeacher = await createUserAccount(schoolId, "teacher", "N25 Unassigned Kabir", false);
const coord = await createUserAccount(schoolId, "academic_coordinator", "N25 Coordinator", true);
const financeStaff = await createUserAccount(schoolId, "accountant", "N25 Accountant", true);
const manager = await createUserAccount(schoolId, "principal", "N25 Principal", true);
const pupilAUser = await createUserAccount(schoolId, "student", "आरोही विद्यार्थी N25");
const guardianUser = await createUserAccount(schoolId, "guardian", "N25 Guardian Parent");
const otherSchoolStaff = await createUserAccount(otherSchool.id, "teacher", "Other School Teacher");

const { data: stuA } = await admin.from("students").insert({ school_id: schoolId, profile_id: pupilAUser.profileId, admission_no: `N25A-${crypto.randomUUID().slice(0, 4)}`, full_name: "आरोही विद्यार्थी N25", status: "active" }).select("id").single();
const { data: stuB } = await admin.from("students").insert({ school_id: schoolId, admission_no: `N25B-${crypto.randomUUID().slice(0, 4)}`, full_name: "रोहन भाई N25 Sibling B", status: "active" }).select("id").single();
const { data: stuExp } = await admin.from("students").insert({ school_id: schoolId, admission_no: `N25E-${crypto.randomUUID().slice(0, 4)}`, full_name: "N25 Expired Child", status: "active" }).select("id").single();
const { data: stuUnrel } = await admin.from("students").insert({ school_id: schoolId, admission_no: `N25U-${crypto.randomUUID().slice(0, 4)}`, full_name: "N25 Unrelated Child", status: "active" }).select("id").single();

await admin.from("enrolments").insert([
  { school_id: schoolId, student_id: stuA.id, academic_year_id: ay.id, class_id: cls.id, section_id: secA.id, status: "active", effective_from: "2026-04-01", roll_no: 1 },
  { school_id: schoolId, student_id: stuB.id, academic_year_id: ay.id, class_id: cls.id, section_id: secB.id, status: "active", effective_from: "2026-04-01", roll_no: 1 },
  { school_id: schoolId, student_id: stuExp.id, academic_year_id: ay.id, class_id: cls.id, section_id: secB.id, status: "active", effective_from: "2026-04-01", roll_no: 2 },
]);

await admin.from("teaching_assignments").insert([
  { school_id: schoolId, profile_id: teacher.profileId, academic_year_id: ay.id, section_id: secA.id, subject_id: subj.id, status: "active", valid_from: "2026-04-01" },
  { school_id: schoolId, profile_id: teacher.profileId, academic_year_id: ay.id, section_id: secB.id, subject_id: subj.id, status: "active", valid_from: "2026-04-01" },
]);

// Guardian links: Child A (academic + finance), Child B (academic ONLY — finance withheld!), Expired child (ends_at in past)
const { data: gRow } = await admin.from("guardians").insert({ school_id: schoolId, profile_id: guardianUser.profileId, full_name: "N25 Guardian Parent", verification_status: "verified" }).select("id").single();
await admin.from("guardian_student_links").insert([
  { school_id: schoolId, guardian_id: gRow.id, student_id: stuA.id, relationship: "mother", scopes: ["academic", "finance", "certificates"], starts_at: "2026-04-01" },
  { school_id: schoolId, guardian_id: gRow.id, student_id: stuB.id, relationship: "mother", scopes: ["academic"], starts_at: "2026-04-01" },
  { school_id: schoolId, guardian_id: gRow.id, student_id: stuExp.id, relationship: "mother", scopes: ["academic", "finance"], starts_at: "2025-04-01", ends_at: "2025-12-31" },
]);

// Exact ₹650 ledger for Pupil A (₹1,500 - ₹100 concession - ₹600 payment - ₹200 credit + ₹50 posted reversal = ₹650)
const { data: debtor } = await admin.from("debtor_accounts").insert({ school_id: schoolId, student_id: stuA.id, status: "active" }).select("id").single();
const { data: inv } = await admin.from("invoices").insert({
  school_id: schoolId, academic_year_id: ay.id, debtor_id: debtor.id, billing_key: `N25-650-${RUN_MARKER.slice(0, 6)}`,
  due_date: "2026-07-01", total_paise: 150000, concession_paise: 10000, state: "partial", source_type: "manual",
}).select("id").single();
const { data: pay } = await admin.from("payments").insert({
  school_id: schoolId, debtor_id: debtor.id, amount_paise: 80000, unapplied_credit_paise: 0, mode: "upi", reference_masked: "****0650",
  settled_at: "2026-06-05", posted_at: "2026-06-05T10:00:00Z", posted_by: financeStaff.profileId,
}).select("id").single();
await admin.from("payment_allocations").insert({ school_id: schoolId, payment_id: pay.id, invoice_id: inv.id, amount_paise: 60000 });
await admin.from("debtor_credit_usages").insert({
  school_id: schoolId, debtor_id: debtor.id, source_payment_id: pay.id, usage_type: "applied_to_invoice",
  invoice_id: inv.id, amount_paise: 20000, created_by: financeStaff.profileId,
});
const { data: rev } = await admin.from("reversals").insert({
  school_id: schoolId, payment_id: pay.id, amount_paise: 5000, reason: "N25 partial reversal", status: "posted", posted_at: "2026-06-06T10:00:00Z", created_by: financeStaff.profileId,
}).select("id").single();
await admin.from("reversal_allocations").insert({ school_id: schoolId, reversal_id: rev.id, invoice_id: inv.id, amount_paise: 5000 });

const fixture = {
  runMarker: RUN_MARKER,
  schoolId,
  otherSchoolId: otherSchool.id,
  academicYearId: ay.id,
  sectionAId: secA.id,
  sectionBId: secB.id,
  subjectId: subj.id,
  studentAId: stuA.id,
  studentBId: stuB.id,
  expiredStudentId: stuExp.id,
  unrelatedStudentId: stuUnrel.id,
  accounts: {
    teacher,
    substitute,
    unassignedTeacher,
    coord,
    financeStaff,
    manager,
    pupilA: pupilAUser,
    guardian: guardianUser,
    otherSchoolStaff,
  },
};

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(fixture, null, 2), { mode: 0o600 });
console.log(`N25_FIXTURE_SEEDED: runMarker=${RUN_MARKER} schoolCount=2 accounts=9 outWritten=true`);
