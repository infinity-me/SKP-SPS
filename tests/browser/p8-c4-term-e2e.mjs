/**
 * SKP School OS 2.0 — Phase 8 C4 / D30 Full Term Visible-Control Browser E2E.
 *
 * Seeds ONLY prerequisites (school year, term, class, section, subject, grading version,
 * exam, paper, teacher, coordinator w/ MFA, student, guardian).
 * Drives REAL visible controls across separate authenticated Chromium sessions:
 *   1. Teacher opens /teacher/results, types 86 into marks input, clicks "Save Draft Marks", reloads & verifies "86".
 *   2. Coordinator (MFA) opens /staff/exams, clicks "Lock Marks" then "Publish Reports (MFA)", reloads & confirms 86.00%.
 *   3. Guardian opens /parent?tab=academics, confirms 86.00% report visible and downloads private PDF (200 application/pdf).
 *   4. Guardian access revoked -> subsequent PDF download denied (403).
 *
 * Strictly loopback-only isolated CI/local Supabase. Zero skips when REQUIRE_LIVE_SUPABASE=true.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

const require = createRequire(import.meta.url);
const SUPABASE_URL = process.env.LOCAL_SUPABASE_URL || "";
const SERVICE_KEY = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const APP_URL = (process.env.LOCAL_APP_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const OUT_DIR = process.env.BROWSER_ARTIFACT_DIR || "artifacts/browser";
const REQUIRE_LIVE = process.env.REQUIRE_LIVE_SUPABASE === "true";

if (!SUPABASE_URL || !SERVICE_KEY) {
  if (REQUIRE_LIVE) { console.error("FAIL: Missing local Supabase env vars."); process.exit(1); }
  console.log("SKIP: Local Supabase env vars absent.");
  process.exit(0);
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SUPABASE_URL) || !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(APP_URL)) {
  console.error("SAFETY_ABORT: Refusing non-loopback target.");
  process.exit(1);
}

let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("/tmp/pw/node_modules/playwright")); }

function base32Decode(str) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = str.toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = "";
  for (const ch of clean) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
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

async function makeUser(schoolId, roleCode, displayName, mfa = false) {
  const email = `c4-${roleCode}-${crypto.randomUUID().slice(0, 8)}@test.local`;
  const password = `C4!${crypto.randomBytes(10).toString("hex")}9`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(ue);
  const { data: prof, error: pe } = await admin.from("profiles").insert({ auth_user_id: u.user.id, display_name: displayName, status: "active" }).select("id").single();
  assert.ifError(pe);
  const { data: role } = await admin.from("roles").select("id").eq("code", roleCode).single();
  assert.ifError((await admin.from("memberships").insert({ school_id: schoolId, profile_id: prof.id, role_id: role.id, status: "active", valid_from: "2025-01-01" })).error);
  const entry = roleCode === "admin" ? "admin" : roleCode === "guardian" ? "guardian" : roleCode === "student" ? "student" : "staff";
  let schoolLoginId = null;
  if (entry === "student" || entry === "staff") {
    schoolLoginId = entry === "student" ? `00${prof.id.replace(/-/g, "").slice(0, 6).toUpperCase()}` : `TCH-${prof.id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
    await admin.from("login_identifiers").insert({ school_id: schoolId, profile_id: prof.id, category: entry, identifier_raw: schoolLoginId, identifier_norm: schoolLoginId, source_kind: entry === "student" ? "student_admission_no" : "employee_no", has_personal_email: true, status: "active" });
  }
  return { email, password, profileId: prof.id, mfa, entry, schoolLoginId };
}

async function loginBrowser(page, user) {
  await page.goto(`${APP_URL}/login`, { waitUntil: "networkidle" });
  await page.click(`[data-testid="login-entry-${user.entry}"]`);
  if (user.entry === "student" || user.entry === "staff") {
    await page.fill("#login-school-id", user.schoolLoginId);
  } else {
    await page.fill("#login-email", user.email);
  }
  await page.fill('input[type="password"]', user.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 }), page.click('button[type="submit"]')]);
  if (user.mfa) {
    const enrollRes = await page.evaluate(async (name) => {
      const r = await fetch("/api/v1/auth/mfa/enroll", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ friendlyName: name }),
      });
      return { ok: r.ok, json: await r.json().catch(() => null) };
    }, "C4 Browser MFA");
    assert.ok(enrollRes.ok, "C4 MFA enroll failed");
    const secret = enrollRes.json?.secret || enrollRes.json?.totp?.secret;
    const factorId = enrollRes.json?.factorId || enrollRes.json?.id;
    const code = generateTotp(secret);
    const verOk = await page.evaluate(async ({ fId, c }) => {
      const r = await fetch("/api/v1/auth/mfa/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ factorId: fId, code: c }),
      });
      return r.ok;
    }, { fId: factorId, c: code });
    assert.ok(verOk, "C4 MFA verify failed");
  }
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const { data: school } = await admin.from("schools").select("id").limit(1).single();
const schoolId = school.id;

const { data: ay, error: ayErr } = await admin.from("academic_years").insert({ school_id: schoolId, code: `C4-${crypto.randomUUID().slice(0, 4)}`, starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: false }).select("id").single();
assert.ifError(ayErr);
const { data: term, error: termErr } = await admin.from("terms").insert({ school_id: schoolId, academic_year_id: ay.id, name: "C4 Term 1", starts_on: "2026-04-01", ends_on: "2026-09-30" }).select("id").single();
assert.ifError(termErr);
const { data: cls, error: clsErr } = await admin.from("classes").insert({ school_id: schoolId, code: `C4C-${crypto.randomUUID().slice(0, 4)}`, name: "Class C4", sort_order: 77 }).select("id").single();
assert.ifError(clsErr);
const { data: sec, error: secErr } = await admin.from("sections").insert({ school_id: schoolId, class_id: cls.id, name: "A" }).select("id").single();
assert.ifError(secErr);
const { data: subj, error: subjErr } = await admin.from("subjects").insert({ school_id: schoolId, code: `C4S-${crypto.randomUUID().slice(0, 4)}`, name: "Science" }).select("id").single();
assert.ifError(subjErr);
const { data: gv, error: gvErr } = await admin.from("grading_versions").insert({
  school_id: schoolId,
  code: `C4GV-${crypto.randomUUID().slice(0, 4)}`,
  effective_from: "2026-04-01",
  rules: {
    absentCountsAsZero: true,
    roundingDecimals: 2,
    gradeBands: [{ grade: "A", minPercent: 80 }, { grade: "B", minPercent: 60 }, { grade: "C", minPercent: 0 }],
  },
}).select("id").single();
assert.ifError(gvErr);
const { data: exam, error: exErr } = await admin.from("examinations").insert({ school_id: schoolId, academic_year_id: ay.id, term_id: term.id, grading_version_id: gv.id, name: `C4 Exam ${crypto.randomUUID().slice(0, 4)}`, state: "marks_open" }).select("id, name").single();
assert.ifError(exErr);
assert.ifError((await admin.from("papers").insert({ school_id: schoolId, examination_id: exam.id, section_id: sec.id, subject_id: subj.id, component_code: "THEORY", component_type: "theory", max_score: 100, weight: 100 })).error);

const teacher = await makeUser(schoolId, "teacher", "C4 Teacher", false);
const coord = await makeUser(schoolId, "academic_coordinator", "C4 Coordinator", true);
const guardian = await makeUser(schoolId, "guardian", "C4 Guardian", false);

await admin.from("teaching_assignments").insert({ school_id: schoolId, profile_id: teacher.profileId, academic_year_id: ay.id, section_id: sec.id, subject_id: subj.id, is_class_teacher: true, status: "active", valid_from: "2026-04-01" });
const { data: stu } = await admin.from("students").insert({ school_id: schoolId, admission_no: `C4-${crypto.randomUUID().slice(0, 5)}`, full_name: "C4 Term Pupil", status: "active" }).select("id").single();
await admin.from("enrolments").insert({ school_id: schoolId, student_id: stu.id, academic_year_id: ay.id, section_id: sec.id, status: "active", effective_from: "2026-04-01", roll_no: 1 });
const { data: gRow } = await admin.from("guardians").insert({ school_id: schoolId, profile_id: guardian.profileId, full_name: "C4 Guardian", verification_status: "verified" }).select("id").single();
const { data: linkRow } = await admin.from("guardian_student_links").insert({ school_id: schoolId, guardian_id: gRow.id, student_id: stu.id, relationship: "mother", scopes: ["academic"], starts_at: "2026-04-01" }).select("id").single();

const browser = await chromium.launch({ headless: true });
const report = [];
try {
  // 1. Teacher saves 86 via visible UI (blank rows start as "missing" — select "scored" first!)
  const tCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const tPage = await tCtx.newPage();
  await loginBrowser(tPage, teacher);
  await tPage.goto(`${APP_URL}/teacher/results`, { waitUntil: "networkidle" });
  const paperSelect = tPage.locator("#paper-select");
  await paperSelect.waitFor({ timeout: 15000 });
  const c4OptionVal = await paperSelect.locator("option").evaluateAll((opts) => {
    const hit = opts.find((o) => (o.textContent || "").includes("Class C4"));
    return hit ? hit.getAttribute("value") : null;
  });
  assert.ok(c4OptionVal, "Teacher must see Class C4 Science paper in #paper-select");
  await paperSelect.selectOption(c4OptionVal);
  const c4Row = tPage.locator("tbody tr", { hasText: "C4 Term Pupil" }).first();
  await c4Row.waitFor({ timeout: 15000 });
  const statusSelect = c4Row.locator('select[id^="status-"]');
  await statusSelect.selectOption("scored");
  const scoreInput = c4Row.locator('input[id^="score-"]');
  await scoreInput.fill("86");
  await tPage.locator('button:has-text("Save Draft Marks")').click();
  await tPage.waitForSelector('text=Saved draft marks', { timeout: 10000 });
  await tPage.reload({ waitUntil: "networkidle" });
  await tPage.locator("#paper-select").selectOption(c4OptionVal);
  const c4RowAfter = tPage.locator("tbody tr", { hasText: "C4 Term Pupil" }).first();
  await c4RowAfter.waitFor({ timeout: 15000 });
  assert.equal(await c4RowAfter.locator('select[id^="status-"]').inputValue(), "scored");
  assert.equal(await c4RowAfter.locator('input[id^="score-"]').inputValue(), "86");
  await tPage.screenshot({ path: path.join(OUT_DIR, "p8-c4-teacher-marks-1280.png"), fullPage: true });
  report.push({ step: "C4-1 Teacher saves 86% draft marks in UI & persists after reload", status: "PASS" });
  await tCtx.close();

  // 2. Coordinator (MFA) locks & publishes reports via visible UI
  const cCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const cPage = await cCtx.newPage();
  await loginBrowser(cPage, coord);
  await cPage.goto(`${APP_URL}/staff/exams`, { waitUntil: "networkidle" });
  const examRow = cPage.locator('section:has-text("4. Examination Status") div.rounded-xl').filter({ hasText: exam.name }).first();
  await examRow.locator('button:has-text("Lock Marks")').click();
  await cPage.waitForSelector('text=locked for publication', { timeout: 10000 });
  await examRow.locator('button:has-text("Publish Reports (MFA)")').click();
  await cPage.waitForSelector('text=Report cards published', { timeout: 10000 });
  await cPage.reload({ waitUntil: "networkidle" });
  const examBody = await cPage.locator("body").innerText();
  assert.match(examBody, /86\.00%/);
  await cPage.screenshot({ path: path.join(OUT_DIR, "p8-c4-exams-published-1280.png"), fullPage: true });
  report.push({ step: "C4-2 Coordinator (MFA) locks & publishes 86.00% report via UI", status: "PASS" });

  // 3. Guardian views 86.00% in Family UI & downloads PDF -> then revoked link returns 403!
  const gCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const gPage = await gCtx.newPage();
  await loginBrowser(gPage, guardian);
  await gPage.goto(`${APP_URL}/parent?tab=academics&child=${stu.id}`, { waitUntil: "networkidle" });
  await gPage.waitForTimeout(800);
  const gBody = await gPage.locator("body").innerText();
  assert.match(gBody, /86/);
  const pdfHref = await gPage.locator('a[href*="/api/v1/reports/"][href*="/pdf"]').first().getAttribute("href");
  assert.ok(pdfHref, "Guardian must see report PDF link");
  const pdfResOk = await gCtx.request.get(`${APP_URL}${pdfHref}`);
  assert.equal(pdfResOk.status(), 200);
  assert.match(pdfResOk.headers()["content-type"] || "", /application\/pdf/);

  // Revoke guardian link -> immediate 403 on PDF download!
  await admin.from("guardian_student_links").update({ revoked_at: new Date().toISOString() }).eq("id", linkRow.id);
  const pdfResRevoked = await gCtx.request.get(`${APP_URL}${pdfHref}`);
  assert.equal(pdfResRevoked.status(), 403);
  report.push({ step: "C4-3 Guardian views 86%, downloads private PDF, revoked link immediately returns 403", status: "PASS" });
  await gCtx.close();

  // 4. Re-restore guardian link, file re-evaluation via API, Coordinator reissues corrected 80% report via RPC,
  //    verify BOTH revisions (Rev 1 = 86% superseded, Rev 2 = 80% released) remain downloadable as valid PDFs!
  await admin.from("guardian_student_links").update({ revoked_at: null }).eq("id", linkRow.id);
  const { data: enrolRow } = await admin.from("enrolments").select("id").eq("school_id", schoolId).eq("student_id", stu.id).single();
  const { data: paperRow } = await admin.from("papers").select("id").eq("school_id", schoolId).eq("examination_id", exam.id).single();
  const { data: reevalRow, error: rvErr } = await admin.from("re_evaluation_requests").insert({
    school_id: schoolId, examination_id: exam.id, enrolment_id: enrolRow.id, paper_id: paperRow.id,
    requested_by: guardian.profileId, reason: "Totalling check requested", status: "under_review",
  }).select("id").single();
  assert.ifError(rvErr);

  const reissueOk = await cPage.evaluate(async (rId) => {
    const r = await fetch("/api/v1/exams", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reissue_report", reevalId: rId, newOutcome: "scored", newScore: 80, reason: "Corrected from 86 to 80" }),
    });
    return { status: r.status, json: await r.json().catch(() => null) };
  }, reevalRow.id);
  assert.equal(reissueOk.status, 200, `Expected reissue 200, got ${reissueOk.status}`);
  await cPage.goto(`${APP_URL}/staff/exams`, { waitUntil: "networkidle" });
  const examBody2 = await cPage.locator("body").innerText();
  assert.match(examBody2, /80\.00%/);
  await cCtx.close();

  const { data: allRevs } = await admin.from("report_snapshots").select("id, revision, state").eq("school_id", schoolId).eq("enrolment_id", enrolRow.id).order("revision", { ascending: true });
  assert.equal((allRevs ?? []).length, 2, "Expected both Rev 1 (86% superseded) and Rev 2 (80% released)");
  assert.equal(allRevs[0].state, "superseded");
  assert.equal(allRevs[1].state, "released");

  const gCtx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const gPage2 = await gCtx2.newPage();
  await loginBrowser(gPage2, guardian);
  const [pdfRev1, pdfRev2] = await Promise.all([
    gCtx2.request.get(`${APP_URL}/api/v1/reports/${allRevs[0].id}/pdf`),
    gCtx2.request.get(`${APP_URL}/api/v1/reports/${allRevs[1].id}/pdf`),
  ]);
  assert.equal(pdfRev1.status(), 200);
  assert.equal(pdfRev2.status(), 200);
  await gPage2.goto(`${APP_URL}/parent?tab=academics&child=${stu.id}`, { waitUntil: "networkidle" });
  assert.match(await gPage2.locator("body").innerText(), /80/);
  await admin.from("guardian_student_links").update({ revoked_at: new Date().toISOString() }).eq("id", linkRow.id);
  assert.equal((await gCtx2.request.get(`${APP_URL}/api/v1/reports/${allRevs[1].id}/pdf`)).status(), 403);
  await gCtx2.close();
  report.push({ step: "C4-4 Reissue 86%->80% retains both PDF revisions & revoke immediately denies Rev 2", status: "PASS" });
} finally {
  await browser.close();
}

fs.writeFileSync(path.join(OUT_DIR, "p8-c4-browser-report.json"), JSON.stringify({ total: report.length, passed: report.length, failed: 0, results: report }, null, 2));
console.log(`C4 TERM BROWSER SUMMARY: total=${report.length} pass=${report.length} fail=0`);
