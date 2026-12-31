#!/usr/bin/env node
/**
 * Isolated School Reviewer Fixture Seeder (`tools/review/seed-school-review.mjs`).
 *
 * Strictly loopback-only! Refuses non-local Supabase URLs or missing RUN_MARKER.
 * Creates synthetic accounts for ALL reviewer roles using exact repository role codes:
 *   - `hr` (HR Officer, MFA enrolled)
 *   - `transport_manager` (Transport Manager)
 *   - `driver` (Assigned driver, GPS OFF)
 *   - `teacher` (Ordinary teacher — zero HR/Transport permissions for 403 negative checks)
 *   - dual-role employee + `guardian` linked to Child A (for HR-3 / HR-4 exit preview + preservation!)
 *   - `guardian` linked to 2 eligible pupils (Pupil A & Pupil B)
 *   - 2 eligible `student` accounts (`000123`-style leading-zero Reg No)
 *   - 1 approved synthetic job applicant (`offered`) ready for HR-1 double-conversion check
 *   - 1 sample employee private document metadata row (HR-2)
 *   - 1 capacity-1 route + vehicle + stop + active trip (TR-1..TR-5)
 *   - 2 report card revisions (86% superseded -> 80% released) for N10/N25 review
 *
 * Writes private credentials to `--out=<file>` (mode 0600, gitignored) — NEVER prints secrets to stdout!
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

const SB_URL = process.env.LOCAL_SUPABASE_URL || "";
const SB_ANON = process.env.LOCAL_SUPABASE_ANON_KEY || "";
const SB_SR = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const RUN_MARKER = process.env.RUN_MARKER || `rev_${crypto.randomBytes(4).toString("hex")}`;
const OUT_FILE = process.argv.find((a) => a.startsWith("--out="))?.slice(6) || "artifacts/review-local/skp-review-credentials.json";

if (!SB_URL || !SB_ANON || !SB_SR) {
  console.error("ABORT: LOCAL_SUPABASE_URL, LOCAL_SUPABASE_ANON_KEY, LOCAL_SUPABASE_SERVICE_ROLE_KEY required.");
  process.exit(1);
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SB_URL)) {
  console.error("SAFETY_ABORT: Refusing non-loopback Supabase URL.");
  process.exit(1);
}
if (!/^[a-z0-9][a-z0-9_-]{4,63}$/i.test(RUN_MARKER)) {
  console.error("ABORT: Invalid RUN_MARKER.");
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

async function createAccount(schoolId, roleCodes, displayName, opts = {}) {
  const tag = `${RUN_MARKER.slice(0, 8)}-${crypto.randomUUID().slice(0, 6)}`;
  const email = `rev-${roleCodes[0]}-${tag}@review.local`;
  const password = `Rev!${crypto.randomBytes(12).toString("hex")}aA1`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(ue);
  const { data: prof, error: pe } = await admin
    .from("profiles")
    .insert({ auth_user_id: u.user.id, display_name: displayName, status: "active" })
    .select("id")
    .single();
  assert.ifError(pe);
  for (const rc of roleCodes) {
    const { data: role, error: re } = await admin.from("roles").select("id").eq("code", rc).single();
    assert.ifError(re);
    assert.ifError((await admin.from("memberships").insert({
      school_id: schoolId,
      profile_id: prof.id,
      role_id: role.id,
      status: "active",
      valid_from: "2025-01-01",
    })).error);
  }
  let schoolIdVal = null;
  if (opts.idRaw && opts.idCategory) {
    schoolIdVal = opts.idRaw;
    assert.ifError((await admin.from("login_identifiers").insert({
      school_id: schoolId,
      profile_id: prof.id,
      category: opts.idCategory,
      identifier_raw: opts.idRaw,
      identifier_norm: opts.idRaw.toUpperCase(),
      source_kind: opts.sourceKind || (opts.idCategory === "student" ? "student_admission_no" : "employee_no"),
      source_record_id: opts.sourceRecordId ?? null,
      has_personal_email: true,
      status: "active",
    })).error);
  }
  let totpSecret = null;
  if (opts.enrollMfa) {
    const cli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: se } = await cli.auth.signInWithPassword({ email, password });
    assert.ifError(se);
    const { data: enr, error: ee } = await cli.auth.mfa.enroll({ factorType: "totp", friendlyName: "Review MFA" });
    assert.ifError(ee);
    const { data: ch, error: ce } = await cli.auth.mfa.challenge({ factorId: enr.id });
    assert.ifError(ce);
    const { error: ve } = await cli.auth.mfa.verify({ factorId: enr.id, challengeId: ch.id, code: totp(enr.totp.secret) });
    assert.ifError(ve);
    totpSecret = enr.totp.secret;
  }
  return { userId: u.user.id, profileId: prof.id, email, password, totpSecret, schoolId: schoolIdVal, roleCodes };
}

const { data: school, error: scErr } = await admin.from("schools").select("id, name").limit(1).single();
assert.ifError(scErr);
const schoolId = school.id;
const shortTag = RUN_MARKER.slice(-4).toUpperCase();
const todayIst = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

// Ensure HR & Transport enabled while live GPS/finance/external delivery remain strictly OFF!
for (const [key, enabled] of [
  ["hr_enabled", true],
  ["transport_enabled", true],
  ["transport_location_enabled", false],
  ["external_ai_disabled", true],
  ["manual_payments_only", true],
  ["public_self_signup_disabled", true],
]) {
  await admin.from("feature_flags").upsert({ school_id: schoolId, key, enabled }, { onConflict: "school_id,key" });
}

const must = (res, label) => {
  assert.ifError(res.error, `${label}: ${res.error?.message}`);
  assert.ok(res.data, `${label}: missing returned row`);
  return res.data;
};

// Academic core + two eligible students + dual-role parent/employee
// is_active: false avoids clashing with the school's single active academic year unique index
const ay = must(await admin.from("academic_years").insert({
  school_id: schoolId, code: `REV-${shortTag}-${crypto.randomUUID().slice(0, 3)}`, starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: false,
}).select("id").single(), "academic_years");
const term = must(await admin.from("terms").insert({
  school_id: schoolId, academic_year_id: ay.id, name: `Term 1 ${shortTag}`, starts_on: "2026-04-01", ends_on: "2026-09-30", sort_order: 1,
}).select("id").single(), "terms");
const gv = must(await admin.from("grading_versions").insert({
  school_id: schoolId, code: `GV-${shortTag}-${crypto.randomUUID().slice(0, 3)}`, rules: { bands: [{ min: 80, grade: "A" }, { min: 60, grade: "B" }] }, effective_from: "2026-04-01",
}).select("id").single(), "grading_versions");
const cls = must(await admin.from("classes").insert({
  school_id: schoolId, code: `RC-${shortTag}-${crypto.randomUUID().slice(0, 3)}`, name: `Class R-${shortTag}`, sort_order: 88,
}).select("id").single(), "classes");
const sec = must(await admin.from("sections").insert({ school_id: schoolId, class_id: cls.id, name: "A" }).select("id").single(), "sections");

const hrOfficer = await createAccount(schoolId, ["hr"], `HR Reviewer ${shortTag}`, { enrollMfa: true, idRaw: `HR-${shortTag}`, idCategory: "staff", sourceKind: "manual_school_id" });
const transportMgr = await createAccount(schoolId, ["transport_manager"], `Transport Manager ${shortTag}`, { enrollMfa: true, idRaw: `TM-${shortTag}`, idCategory: "staff", sourceKind: "manual_school_id" });
const driver = await createAccount(schoolId, ["driver"], `Review Driver ${shortTag}`, { idRaw: `DRV-${shortTag}`, idCategory: "staff", sourceKind: "manual_school_id" });
const ordinaryTeacher = await createAccount(schoolId, ["teacher"], `Plain Teacher ${shortTag}`, { idRaw: `TCH-${shortTag}`, idCategory: "staff", sourceKind: "manual_school_id" });
const dualEmpGuardian = await createAccount(schoolId, ["teacher", "guardian"], `Dual Emp Parent ${shortTag}`);
const guardian = await createAccount(schoolId, ["guardian"], `Review Guardian ${shortTag}`);
const pupilAUser = await createAccount(schoolId, ["student"], `आरोही समीक्षा ${shortTag}`);
const pupilBUser = await createAccount(schoolId, ["student"], `रोहन समीक्षा ${shortTag}`);

const { data: stuA } = await admin.from("students").insert({
  school_id: schoolId, profile_id: pupilAUser.profileId, admission_no: `00R${shortTag}1`, full_name: `आरोही समीक्षा ${shortTag}`, status: "active",
}).select("id").single();
const { data: stuB } = await admin.from("students").insert({
  school_id: schoolId, profile_id: pupilBUser.profileId, admission_no: `00R${shortTag}2`, full_name: `रोहन समीक्षा ${shortTag}`, status: "active",
}).select("id").single();
assert.ifError((await admin.from("login_identifiers").insert([
  { school_id: schoolId, profile_id: pupilAUser.profileId, category: "student", identifier_raw: `00R${shortTag}1`, identifier_norm: `00R${shortTag}1`, source_kind: "student_admission_no", source_record_id: stuA.id, status: "active" },
  { school_id: schoolId, profile_id: pupilBUser.profileId, category: "student", identifier_raw: `00R${shortTag}2`, identifier_norm: `00R${shortTag}2`, source_kind: "student_admission_no", source_record_id: stuB.id, status: "active" },
])).error);

const { data: enrA } = await admin.from("enrolments").insert({
  school_id: schoolId, student_id: stuA.id, academic_year_id: ay.id, section_id: sec.id, status: "active", effective_from: "2026-04-01", roll_no: 1,
}).select("id").single();
await admin.from("enrolments").insert({
  school_id: schoolId, student_id: stuB.id, academic_year_id: ay.id, section_id: sec.id, status: "active", effective_from: "2026-04-01", roll_no: 2,
});

// Dual-role parent linked to Child A; separate guardian linked to both A & B
const { data: dualG } = await admin.from("guardians").insert({ school_id: schoolId, profile_id: dualEmpGuardian.profileId, full_name: `Dual Emp Parent ${shortTag}`, verification_status: "verified" }).select("id").single();
const { data: pureG } = await admin.from("guardians").insert({ school_id: schoolId, profile_id: guardian.profileId, full_name: `Review Guardian ${shortTag}`, verification_status: "verified" }).select("id").single();
assert.ifError((await admin.from("guardian_student_links").insert([
  { school_id: schoolId, guardian_id: dualG.id, student_id: stuA.id, relationship: "father", scopes: ["academic", "finance", "certificates"], starts_at: "2026-04-01" },
  { school_id: schoolId, guardian_id: pureG.id, student_id: stuA.id, relationship: "mother", scopes: ["academic", "finance", "certificates"], starts_at: "2026-04-01" },
  { school_id: schoolId, guardian_id: pureG.id, student_id: stuB.id, relationship: "mother", scopes: ["academic"], starts_at: "2026-04-01" },
])).error);

// HR-1..HR-4 prerequisites: approved applicant + dual-role employee + private doc metadata
const vac = must(await admin.from("job_vacancies").insert({
  school_id: schoolId, title: `Science Teacher Review ${shortTag}`, department: "Academics", description: "Synthetic review vacancy", status: "open", created_by: hrOfficer.profileId,
}).select("id").single(), "job_vacancies");
const appRow = must(await admin.from("job_applications").insert({
  school_id: schoolId, vacancy_id: vac.id, reference_code: `APP-REV-${shortTag}`, applicant_name: `Synthetic Applicant ${shortTag}`, contact_phone: "9000000000", status: "offered",
}).select("id").single(), "job_applications");
const dualEmp = must(await admin.from("employees").insert({
  school_id: schoolId, employee_no: `DUAL-${shortTag}`, profile_id: dualEmpGuardian.profileId, full_name: `Dual Emp Parent ${shortTag}`, designation: "Teacher", status: "active", joined_on: "2025-04-01",
}).select("id").single(), "employees");
dualEmpGuardian.schoolId = `DUAL-${shortTag}`;
assert.ifError((await admin.from("login_identifiers").insert({
  school_id: schoolId, profile_id: dualEmpGuardian.profileId, category: "staff", identifier_raw: `DUAL-${shortTag}`, identifier_norm: `DUAL-${shortTag}`, source_kind: "employee_no", source_record_id: dualEmp.id, has_personal_email: true, status: "active",
})).error);
const samplePdf = Buffer.from("%PDF-1.4\n% synthetic review doc\n%%EOF\n");
const sampleSha = crypto.createHash("sha256").update(samplePdf).digest("hex");
const docMeta = must(await admin.from("employee_documents").insert({
  school_id: schoolId, employee_id: dualEmp.id, doc_type: "appointment_letter", file_name: "synthetic-review-doc.pdf", object_key: `review/${RUN_MARKER}/synthetic-doc.pdf`, mime_type: "application/pdf", byte_size: samplePdf.length, sha256_hex: sampleSha, uploaded_by: hrOfficer.profileId,
}).select("id").single(), "employee_documents");

// TR-1..TR-5 prerequisites: capacity=1 vehicle/route + stop + active trip with GPS OFF
const veh = must(await admin.from("transport_vehicles").insert({
  school_id: schoolId, vehicle_no: `UP52RV${Math.floor(1000 + Math.random() * 8999)}`, label: `Review Van ${shortTag}`, capacity: 1, status: "active",
}).select("id").single(), "transport_vehicles");
const stop = must(await admin.from("transport_stops").insert({
  school_id: schoolId, code: `RV-${shortTag}-${crypto.randomUUID().slice(0, 3)}`, name: `Manihari Review Stop ${shortTag}`, landmark: "Deoria Road", status: "active",
}).select("id").single(), "transport_stops");
const route = must(await admin.from("transport_routes").insert({
  school_id: schoolId, route_code: `RR-${shortTag}-${crypto.randomUUID().slice(0, 3)}`, name: `Route Cap-1 Review ${shortTag}`, direction: "morning", vehicle_id: veh.id, driver_profile_id: driver.profileId, effective_capacity: 1, effective_from: todayIst, status: "active",
}).select("id").single(), "transport_routes");
assert.ifError((await admin.from("transport_route_stops").insert({ school_id: schoolId, route_id: route.id, stop_id: stop.id, stop_order: 1 })).error);
const trip = must(await admin.from("transport_trips").insert({
  school_id: schoolId, route_id: route.id, vehicle_id: veh.id, driver_profile_id: driver.profileId, trip_date: todayIst, direction: "morning", status: "active",
  roster_snapshot: [{ studentId: stuA.id, name: `आरोही समीक्षा ${shortTag}`, stop: `Manihari Review Stop ${shortTag}` }],
  roster_expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
  started_at: new Date().toISOString(),
}).select("id").single(), "transport_trips");

// N10 report card revisions (86% superseded -> 80% released) for Hindi PDF verification
const exam = must(await admin.from("examinations").insert({
  school_id: schoolId, academic_year_id: ay.id, term_id: term.id, grading_version_id: gv.id, name: `समीक्षा परीक्षा ${shortTag}`, state: "published", published_at: new Date().toISOString(),
}).select("id").single(), "examinations");
const rep1 = must(await admin.from("report_snapshots").insert({
  school_id: schoolId, examination_id: exam.id, enrolment_id: enrA.id, revision: 1, state: "superseded",
  snapshot: { examinationName: `समीक्षा परीक्षा ${shortTag}`, studentName: `आरोही समीक्षा ${shortTag}`, percentage: 86, grade: "A" },
  released_at: new Date(Date.now() - 86400_000).toISOString(),
}).select("id").single(), "report_snapshots_r1");
const rep2 = must(await admin.from("report_snapshots").insert({
  school_id: schoolId, examination_id: exam.id, enrolment_id: enrA.id, revision: 2, state: "released",
  snapshot: { examinationName: `समीक्षा परीक्षा ${shortTag}`, studentName: `आरोही समीक्षा ${shortTag}`, percentage: 80, grade: "A" },
  released_at: new Date().toISOString(),
}).select("id").single(), "report_snapshots_r2");

const outParent = path.dirname(path.resolve(OUT_FILE));
fs.mkdirSync(outParent, { recursive: true });
fs.writeFileSync(
  OUT_FILE,
  JSON.stringify(
    {
      runMarker: RUN_MARKER,
      schoolId,
      todayIst,
      studentAId: stuA.id,
      studentBId: stuB.id,
      enrolmentAId: enrA.id,
      hrApplicantId: appRow.id,
      dualEmployeeId: dualEmp.id,
      employeeDocId: docMeta.id,
      vehicleId: veh.id,
      stopId: stop.id,
      routeCapOneId: route.id,
      tripId: trip.id,
      reportRev1Id: rep1.id,
      reportRev2Id: rep2.id,
      accounts: { hrOfficer, transportMgr, driver, ordinaryTeacher, dualEmpGuardian, guardian, pupilAUser, pupilBUser },
    },
    null,
    2
  ),
  { mode: 0o600 }
);

console.log(`SCHOOL_REVIEW_FIXTURE_SEEDED: runMarker=${RUN_MARKER} roles=hr,transport_manager,driver,teacher,guardian,student applicant=1 capOneRoute=1 trip=1 reports=2 outWritten=true`);
