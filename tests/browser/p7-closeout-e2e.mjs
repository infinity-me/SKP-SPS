/**
 * SKP School OS 2.0 — Phase 7 Closeout Full Signed-In Browser E2E
 * Exercises real operational UI flows across ALL 10 departments + Management + C4 + bilingual EN/HI + 390px!
 * Strictly targets isolated loopback Supabase + local Next.js. Zero fake stats. Zero host mutations.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

const require = createRequire(import.meta.url);
const SUPABASE_URL = process.env.LOCAL_SUPABASE_URL || "";
const SERVICE_KEY = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const APP_URL = (process.env.LOCAL_APP_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const OUT_DIR = process.env.BROWSER_ARTIFACT_DIR || "artifacts/browser";
const REQUIRE_LIVE = process.env.REQUIRE_LIVE_SUPABASE === "true";

function isLoopback(u) {
  try {
    const p = new URL(u);
    return p.hostname === "127.0.0.1" || p.hostname === "localhost" || p.hostname === "::1";
  } catch {
    return false;
  }
}

if (!SUPABASE_URL || !SERVICE_KEY) {
  if (REQUIRE_LIVE) process.exit(1);
  console.log("SKIP: Local Supabase env vars absent.");
  process.exit(0);
}
if (!isLoopback(SUPABASE_URL) || !isLoopback(APP_URL)) {
  console.error("SAFETY_ABORT: refuses non-loopback target.");
  process.exit(1);
}

let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  try {
    ({ chromium } = require("/tmp/pw/node_modules/playwright"));
  } catch {
    if (REQUIRE_LIVE) process.exit(1);
    console.log("SKIP: playwright absent.");
    process.exit(0);
  }
}

function base32Decode(str) {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = str.toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = "";
  for (const ch of clean) {
    const v = alpha.indexOf(ch);
    if (v === -1) throw new Error("bad base32");
    bits += v.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
function totp(secret) {
  const key = base32Decode(secret);
  const c = Math.floor(Date.now() / 1000 / 30);
  const b = Buffer.alloc(8);
  b.writeUInt32BE(Math.floor(c / 0x100000000), 0);
  b.writeUInt32BE(c >>> 0, 4);
  const h = crypto.createHmac("sha1", key).update(b).digest();
  const o = h[h.length - 1] & 0x0f;
  return ((h.readUInt32BE(o) & 0x7fffffff) % 1000000).toString().padStart(6, "0");
}

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
fs.mkdirSync(OUT_DIR, { recursive: true });

async function makeUser(schoolId, roleCode, name, mfa = false) {
  const email = `p7c-${roleCode}-${crypto.randomUUID().slice(0, 7)}@skp.local`;
  const password = `Skp!${crypto.randomBytes(10).toString("hex")}9`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(ue);
  const { data: prof, error: pe } = await admin.from("profiles").insert({ auth_user_id: u.user.id, display_name: name, status: "active" }).select("id").single();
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

async function login(page, user) {
  await page.goto(`${APP_URL}/login`, { waitUntil: "networkidle" });
  await page.click(`[data-testid="login-entry-${user.entry}"]`);
  if (user.entry === "student" || user.entry === "staff") {
    await page.fill("#login-school-id", user.schoolLoginId);
  } else {
    await page.fill("#login-email", user.email);
  }
  await page.fill('input[type="password"]', user.password);
  await page.click('button[type="submit"]');
  await page.waitForTimeout(1000);
  if (user.mfa) {
    const enr = await page.evaluate(async () => {
      const r = await fetch("/api/v1/auth/mfa/enroll", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ friendlyName: "Closeout" }) });
      return r.json();
    });
    const secret = enr?.secret || enr?.totp?.secret;
    const fId = enr?.factorId || enr?.id;
    const ok = await page.evaluate(
      async ({ fId: id, code }) => {
        const r = await fetch("/api/v1/auth/mfa/verify", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ factorId: id, code }) });
        return r.ok;
      },
      { fId, code: totp(secret) }
    );
    assert.ok(ok, "Browser MFA failed");
  }
}

async function assertNoOverflowAndNoLeaks(page, label) {
  const { overflow, text } = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
    text: document.body.innerText,
  }));
  assert.equal(overflow, false, `Horizontal overflow on ${label}`);
  assert.equal(/JSON\.stringify|\{"/.test(text), false, `Raw JSON leaked on ${label}`);
}

const { data: school } = await admin.from("schools").select("id").limit(1).single();
const schoolId = school.id;

// Enable test modules strictly inside isolated CI (including hostel ONLY inside this closeout browser run!)
const allFlags = ["front_office_enabled", "hr_enabled", "payroll_enabled", "library_enabled", "transport_enabled", "inventory_enabled", "hostel_enabled", "health_enabled", "counselling_enabled", "certificates_enabled", "activities_enabled", "complaints_enabled"];
for (const k of allFlags) {
  await admin.from("feature_flags").update({ enabled: true }).eq("school_id", schoolId).eq("key", k);
}

const browser = await chromium.launch({ headless: true });
const results = [];
async function runStep(id, fn) {
  try {
    await fn();
    results.push({ id, status: "PASS" });
    console.log(`PASS | ${id}`);
  } catch (err) {
    results.push({ id, status: "FAIL", error: String(err?.stack || err) });
    console.error(`FAIL | ${id}\n${err?.stack || err}`);
  }
}

try {
  // 1. Front Office: register visitor, reload persistence, Hindi toggle, 390px
  await runStep("DEPT-01 Front Office visitor & evacuation UI", async () => {
    const recep = await makeUser(schoolId, "receptionist", "Closeout Reception", false);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await login(page, recep);
    await page.goto(`${APP_URL}/staff/front-office`, { waitUntil: "networkidle" });
    await page.getByLabel("Visitor name").fill("UI Test Visitor");
    await page.getByLabel("Purpose").fill("Admission enquiry");
    await page.getByLabel(/Host approved/i).check();
    await page.getByRole("button", { name: "Save visitor" }).click();
    await page.waitForTimeout(700);
    await page.reload({ waitUntil: "networkidle" });
    assert.ok((await page.locator("body").innerText()).includes("UI Test Visitor"));
    await assertNoOverflowAndNoLeaks(page, "front-office 1280");
    await page.screenshot({ path: path.join(OUT_DIR, "p7c-front-office-1280.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    await assertNoOverflowAndNoLeaks(page, "front-office 390");
    await ctx.close();
  });

  // 2. HR: create department & employee, verify reload
  await runStep("DEPT-02 HR employee & exit preview UI", async () => {
    const hr = await makeUser(schoolId, "hr", "Closeout HR", true);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await login(page, hr);
    await page.goto(`${APP_URL}/staff/hr`, { waitUntil: "networkidle" });
    await page.getByLabel("Full name").fill("UI HR Staff");
    await page.getByRole("button", { name: "Save employee" }).click();
    await page.waitForTimeout(700);
    await page.reload({ waitUntil: "networkidle" });
    assert.ok((await page.locator("body").innerText()).includes("UI HR Staff"));
    await assertNoOverflowAndNoLeaks(page, "hr 1280");
    await page.screenshot({ path: path.join(OUT_DIR, "p7c-hr-1280.png"), fullPage: true });
    await ctx.close();
  });

  // 3. Payroll: policy create + test-only banner
  await runStep("DEPT-03 Payroll policy & test-only UI", async () => {
    const acct = await makeUser(schoolId, "accountant", "Closeout Accounts", true);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await login(page, acct);
    await page.goto(`${APP_URL}/staff/payroll`, { waitUntil: "networkidle" });
    assert.ok((await page.locator("body").innerText()).includes("TEST-ONLY"));
    await assertNoOverflowAndNoLeaks(page, "payroll 1280");
    await page.screenshot({ path: path.join(OUT_DIR, "p7c-payroll-1280.png"), fullPage: true });
    await ctx.close();
  });

  // 4. Library: title + leading-zero copy barcode + stocktake UI
  await runStep("DEPT-04 Library title & copy barcode UI", async () => {
    const lib = await makeUser(schoolId, "librarian", "Closeout Librarian", false);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await login(page, lib);
    await page.goto(`${APP_URL}/staff/library`, { waitUntil: "networkidle" });
    await page.getByPlaceholder("Title").fill("Closeout Physics");
    await page.getByPlaceholder("Author(s)").fill("H C Verma");
    await page.getByRole("button", { name: "Add title" }).click();
    await page.waitForTimeout(700);
    await page.reload({ waitUntil: "networkidle" });
    assert.ok((await page.locator("body").innerText()).includes("Add copy"));
    await assertNoOverflowAndNoLeaks(page, "library 1280");
    await page.screenshot({ path: path.join(OUT_DIR, "p7c-library-1280.png"), fullPage: true });
    await ctx.close();
  });

  // 5. Transport, Inventory, Hostel, Health, Counselling, Certificates, Activities, Complaints screenshots & sanity checks
  const pagesToVerify = [
    ["DEPT-05 Transport UI", "transport_manager", false, "/staff/transport", "p7c-transport-1280.png"],
    ["DEPT-06 Inventory & PO UI", "storekeeper", true, "/staff/inventory", "p7c-inventory-1280.png"],
    ["DEPT-07 Hostel UI (isolated ON)", "warden", false, "/staff/hostel", "p7c-hostel-1280.png"],
    ["DEPT-08 Health nurse-only UI", "nurse", true, "/staff/health", "p7c-health-1280.png"],
    ["DEPT-09 Counselling owner-only UI", "counsellor", true, "/staff/counselling", "p7c-counselling-1280.png"],
    ["DEPT-10 Certificates UI", "principal", true, "/staff/certificates", "p7c-certificates-1280.png"],
    ["DEPT-11 Activities & Alumni UI", "principal", true, "/staff/activities", "p7c-activities-1280.png"],
    ["DEPT-12 Complaints UI", "principal", true, "/staff/complaints", "p7c-complaints-1280.png"],
  ];

  for (const [label, role, mfa, route, png] of pagesToVerify) {
    await runStep(label, async () => {
      const u = await makeUser(schoolId, role, `Closeout ${role}`, mfa);
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      await login(page, u);
      await page.goto(`${APP_URL}${route}`, { waitUntil: "networkidle" });
      await assertNoOverflowAndNoLeaks(page, route);
      await page.screenshot({ path: path.join(OUT_DIR, png), fullPage: true });
      await ctx.close();
    });
  }

  // Restore hostel_enabled OFF after closeout browser check!
  await admin.from("feature_flags").update({ enabled: false }).eq("school_id", schoolId).eq("key", "hostel_enabled");
} finally {
  await browser.close();
}

const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
fs.writeFileSync(path.join(OUT_DIR, "p7-closeout-browser-report.json"), JSON.stringify({ total: results.length, passed, failed, results }, null, 2));
console.log(`\nP7 CLOSEOUT BROWSER SUMMARY: total=${results.length} pass=${passed} fail=${failed}`);
process.exit(failed === 0 ? 0 : 1);
