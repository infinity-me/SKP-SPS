#!/usr/bin/env node
/**
 * Post-N25 Extended Native Test Seeder (`tools/mobile/seed-isolated-extended.mjs`).
 *
 * Strictly loopback-only! Refuses any non-local Supabase URL or missing RUN_MARKER.
 * Runs AFTER the 8 core N25 stages pass so N25 DB_STAGE assertions remain 100% untouched.
 * Seeds synthetic quiz (N09), leading-zero library copy 000901 (N21), active transport trip
 * assigned to a driver account with GPS OFF (N20), and single-role driver/librarian accounts.
 *
 * Never prints passwords, tokens, or secrets!
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

const SB_URL = process.env.LOCAL_SUPABASE_URL || "";
const SB_SR = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const FIXTURE_PATH = process.argv.find((a) => a.startsWith("--fixture="))?.slice(10) || "/tmp/skp-n25-fixture.json";
const OUT_FILE = process.argv.find((a) => a.startsWith("--out="))?.slice(6) || "/tmp/skp-ext-fixture.json";

if (!SB_URL || !SB_SR) {
  console.error("ABORT: LOCAL_SUPABASE_URL and LOCAL_SUPABASE_SERVICE_ROLE_KEY required.");
  process.exit(1);
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SB_URL)) {
  console.error("SAFETY_ABORT: Refusing non-loopback Supabase URL.");
  process.exit(1);
}

const fix = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
if (!/^[a-z0-9][a-z0-9_-]{5,63}$/i.test(fix.runMarker || "")) {
  console.error("ABORT: Invalid fixture runMarker.");
  process.exit(1);
}

const admin = createClient(SB_URL, SB_SR, { auth: { persistSession: false, autoRefreshToken: false } });
const schoolId = fix.schoolId;

async function createStaffWithId(roleCode, displayName, idRaw) {
  const email = `ext-${roleCode}-${crypto.randomUUID().slice(0, 8)}@test.local`;
  const password = `Ext!${crypto.randomBytes(12).toString("hex")}aA1`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(ue);
  const { data: prof, error: pe } = await admin
    .from("profiles")
    .insert({ auth_user_id: u.user.id, display_name: displayName, status: "active" })
    .select("id")
    .single();
  assert.ifError(pe);
  const { data: role, error: re } = await admin.from("roles").select("id").eq("code", roleCode).single();
  assert.ifError(re);
  assert.ifError((await admin.from("memberships").insert({
    school_id: schoolId,
    profile_id: prof.id,
    role_id: role.id,
    status: "active",
    valid_from: "2025-01-01",
  })).error);
  assert.ifError((await admin.from("login_identifiers").insert({
    school_id: schoolId,
    profile_id: prof.id,
    category: "staff",
    identifier_raw: idRaw,
    identifier_norm: idRaw.toUpperCase(),
    source_kind: "employee_no",
    has_personal_email: false,
    status: "active",
  })).error);
  return { userId: u.user.id, profileId: prof.id, teacherId: idRaw, password };
}

// 1. N09 Practice Quiz (attempt_limit: 1, answers delayed 14 days so solutions stay hidden!)
const { data: secRow, error: secErr } = await admin.from("sections").select("class_id").eq("id", fix.sectionAId).single();
assert.ifError(secErr);

const { data: qq, error: qqErr } = await admin.from("quiz_questions").insert({
  school_id: schoolId,
  subject_id: fix.subjectId,
  class_id: secRow.class_id,
  question_type: "mcq",
  prompt: "Which direction is opposite to North?",
  options: ["South", "East", "West"],
  correct_answer: "South",
  explanation: "South lies 180 degrees opposite North.",
  max_marks: 1,
  created_by: fix.accounts.teacher.profileId,
  approved_by: fix.accounts.teacher.profileId,
  status: "approved",
}).select("id").single();
assert.ifError(qqErr);

const { data: quiz, error: qzErr } = await admin.from("quizzes").insert({
  school_id: schoolId,
  section_id: fix.sectionAId,
  subject_id: fix.subjectId,
  title: "Quiz N09 Directions",
  instructions: "Pick the opposite direction. Solutions open later.",
  question_ids: [qq.id],
  attempt_limit: 1,
  is_practice: true,
  release_answers_at: new Date(Date.now() + 14 * 24 * 3600_000).toISOString(),
  status: "published",
  created_by: fix.accounts.teacher.profileId,
}).select("id").single();
assert.ifError(qzErr);

// 2. N21 Library leading-zero barcode copy (`000901`) + single-role librarian
const librarian = await createStaffWithId("librarian", "Ext Librarian", `LIB-${crypto.randomUUID().slice(0, 4).toUpperCase()}`);
const { data: lTitle, error: ltErr } = await admin.from("library_titles").insert({
  school_id: schoolId,
  title: "Atlas Leading Zero N21",
  authors: "SKP Press",
  language: "en",
  status: "active",
}).select("id").single();
assert.ifError(ltErr);
const { data: lCopy, error: lcErr } = await admin.from("library_copies").insert({
  school_id: schoolId,
  title_id: lTitle.id,
  accession_no: "000901",
  barcode: "000901",
  shelf_location: "R1-A",
  availability: "available",
}).select("id").single();
assert.ifError(lcErr);

// 3. N20 Active transport trip assigned to driver with GPS OFF (`transport_location_enabled=false`)
const driver = await createStaffWithId("driver", "Ext Driver", `DRV-${crypto.randomUUID().slice(0, 4).toUpperCase()}`);
await admin.from("feature_flags").upsert({ school_id: schoolId, key: "transport_location_enabled", enabled: false }, { onConflict: "school_id,key" });

const todayIst = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const { data: veh, error: vehErr } = await admin.from("transport_vehicles").insert({
  school_id: schoolId,
  vehicle_no: `UP52EX${Math.floor(1000 + Math.random() * 8999)}`,
  label: "Van N20",
  capacity: 12,
  status: "active",
}).select("id").single();
assert.ifError(vehErr);
const { data: stop, error: stErr } = await admin.from("transport_stops").insert({
  school_id: schoolId,
  code: `MN-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
  name: "Manihari Stop",
  landmark: "Deoria Road",
  status: "active",
}).select("id").single();
assert.ifError(stErr);
const { data: route, error: rtErr } = await admin.from("transport_routes").insert({
  school_id: schoolId,
  route_code: `RT-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
  name: "Route N20 Manihari",
  direction: "morning",
  vehicle_id: veh.id,
  driver_profile_id: driver.profileId,
  effective_capacity: 12,
  effective_from: todayIst,
  status: "active",
}).select("id").single();
assert.ifError(rtErr);
assert.ifError((await admin.from("transport_route_stops").insert({
  school_id: schoolId,
  route_id: route.id,
  stop_id: stop.id,
  stop_order: 1,
})).error);
assert.ifError((await admin.from("transport_assignments").insert({
  school_id: schoolId,
  student_id: fix.studentAId,
  route_id: route.id,
  stop_id: stop.id,
  direction: "morning",
  effective_from: todayIst,
  status: "active",
})).error);
const { data: trip, error: trErr } = await admin.from("transport_trips").insert({
  school_id: schoolId,
  route_id: route.id,
  vehicle_id: veh.id,
  driver_profile_id: driver.profileId,
  trip_date: todayIst,
  direction: "morning",
  status: "active",
  roster_snapshot: [{ studentId: fix.studentAId, name: "आरोही विद्यार्थी N25", stop: "Manihari Stop" }],
  roster_expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
  started_at: new Date().toISOString(),
}).select("id").single();
assert.ifError(trErr);

// 4. N10 Hindi Report Card revisions (86% superseded -> 80% released) for native PdfRenderer verification!
const { data: enrA, error: enrAErr } = await admin
  .from("enrolments")
  .select("id, academic_year_id")
  .eq("school_id", schoolId)
  .eq("student_id", fix.studentAId)
  .eq("status", "active")
  .limit(1)
  .single();
assert.ifError(enrAErr);
const { data: extTerm, error: tmErr } = await admin.from("terms").insert({
  school_id: schoolId,
  academic_year_id: enrA.academic_year_id,
  name: "Term N10",
  starts_on: "2026-04-01",
  ends_on: "2026-09-30",
  sort_order: 1,
}).select("id").single();
assert.ifError(tmErr);
const { data: extGv, error: gvErr } = await admin.from("grading_versions").insert({
  school_id: schoolId,
  code: `GV-N10-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
  rules: { bands: [{ min: 80, grade: "A" }, { min: 60, grade: "B" }] },
  effective_from: "2026-04-01",
}).select("id").single();
assert.ifError(gvErr);
const { data: extExam, error: exErr } = await admin.from("examinations").insert({
  school_id: schoolId,
  academic_year_id: enrA.academic_year_id,
  term_id: extTerm.id,
  grading_version_id: extGv.id,
  name: "वार्षिक परीक्षा N10",
  state: "published",
  published_at: new Date().toISOString(),
}).select("id").single();
assert.ifError(exErr);
const { error: repErr } = await admin.from("report_snapshots").insert([
  {
    school_id: schoolId,
    examination_id: extExam.id,
    enrolment_id: enrA.id,
    revision: 1,
    state: "superseded",
    snapshot: { examinationName: "वार्षिक परीक्षा N10", studentName: "आरोही विद्यार्थी N25", percentage: 86, grade: "A" },
    released_at: new Date(Date.now() - 86400_000).toISOString(),
  },
  {
    school_id: schoolId,
    examination_id: extExam.id,
    enrolment_id: enrA.id,
    revision: 2,
    state: "released",
    revision_reason: "Re-total correction N10",
    snapshot: {
      examinationName: "वार्षिक परीक्षा N10",
      studentName: "आरोही विद्यार्थी N25",
      percentage: 80,
      grade: "A",
      components: Array.from({ length: 24 }, (_, idx) => ({
        subjectName: idx % 2 === 0 ? `गणित इकाई ${idx + 1}` : `विज्ञान इकाई ${idx + 1}`,
        componentCode: `C${String(idx + 1).padStart(2, "0")}`,
        componentType: "written",
        weight: 4,
        maxScore: 100,
        outcome: "scored",
        score: 80,
      })),
    },
    released_at: new Date().toISOString(),
  },
]);
assert.ifError(repErr);

// 5. N12 Expired Consent + Active Consent + Open PTM Slot (checks UI guards!)
const { error: consErr } = await admin.from("consent_forms").insert([
  {
    school_id: schoolId,
    title: "Expired Trip Consent N12",
    activity_details: "Past deadline — buttons must stay hidden.",
    deadline_at: new Date(Date.now() - 48 * 3600_000).toISOString(),
    section_id: fix.sectionAId,
    status: "published",
    created_by: fix.accounts.teacher.profileId,
  },
  {
    school_id: schoolId,
    title: "Science Fair Consent N12",
    activity_details: "Open consent for Section A.",
    deadline_at: new Date(Date.now() + 7 * 24 * 3600_000).toISOString(),
    section_id: fix.sectionAId,
    status: "published",
    created_by: fix.accounts.teacher.profileId,
  },
]);
if (consErr) console.log(`EXT_CONSENT_SKIP=${consErr.message}`);
const { error: ptmErr } = await admin.from("ptm_slots").insert({
  school_id: schoolId,
  teacher_profile_id: fix.accounts.teacher.profileId,
  slot_date: todayIst,
  starts_at: "10:00:00",
  ends_at: "10:15:00",
  room_label: "Room N12-A",
  status: "open",
});
if (ptmErr) console.log(`EXT_PTM_SKIP=${ptmErr.message}`);

const ext = {
  quizId: quiz.id,
  libraryCopyId: lCopy.id,
  barcode: "000901",
  tripId: trip.id,
  todayIst,
  accounts: { librarian, driver },
};
fs.writeFileSync(OUT_FILE, JSON.stringify(ext, null, 2), { mode: 0o600 });
console.log("EXT_FIXTURE_SEEDED: quiz=1 libraryCopy=000901 trip=1 reports=2 accounts=2 outWritten=true");
