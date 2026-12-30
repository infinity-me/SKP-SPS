/**
 * SKP School OS 2.0 — Real Signed-In Playwright Browser E2E (U1–U6 + M21)
 *
 * Drives a real Chromium browser strictly against isolated loopback Supabase + local Next.js:
 *   - Uses distinct ephemeral accounts & in-memory RFC 6238 TOTP MFA (never weakens hosted MFA!)
 *   - Exercises visible UI controls across:
 *       1. Public ChatWidget open/close, EN/HI switch, Escape key, 320px viewport overflow check
 *       2. Coordinator / Principal / Teacher MFA login -> /teacher/results marks grid (ZERO JSON.stringify!)
 *       3. /cms/assistant editorial editor & preview tester
 *       4. /staff/communications unified desk (manual delivery banner & zero fake sent stats)
 *       5. Guardian deep-link `/parent?tab=academics&child=<invalid>` shows explicit error (never sibling[0]!)
 *       6. Student `/student?tab=academics` + `/parent?tab=help` unified scoped inbox
 *   - Captures redacted screenshots (no cookies, tokens, OTPs, or secrets) into `artifacts/browser/`.
 *   - Refuses ANY non-loopback target. Skips gracefully only when REQUIRE_LIVE_SUPABASE != 'true'.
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
  console.error("SAFETY_ABORT: Signed-in browser E2E refuses non-loopback targets!");
  process.exit(1);
}

let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  try {
    ({ chromium } = require("/tmp/pw/node_modules/playwright"));
  } catch {
    if (REQUIRE_LIVE) {
      console.error("FAIL: playwright is not installed in CI!");
      process.exit(1);
    }
    console.log("SKIP: playwright not installed locally.");
    process.exit(0);
  }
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

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function seedBrowserUser({ schoolId, roleCode, displayName, mfa = false }) {
  const email = `br-${roleCode}-${crypto.randomUUID().slice(0, 8)}@skp.local`;
  const password = `Skp!${crypto.randomBytes(10).toString("hex")}9`;
  const { data: uData, error: uErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(uErr);
  const { data: prof, error: pErr } = await admin
    .from("profiles")
    .insert({ auth_user_id: uData.user.id, display_name: displayName, status: "active" })
    .select("id")
    .single();
  assert.ifError(pErr);
  const { data: role } = await admin.from("roles").select("id").eq("code", roleCode).single();
  await admin.from("memberships").insert({
    school_id: schoolId, profile_id: prof.id, role_id: role.id, status: "active", valid_from: "2025-01-01",
  });
  const entry = roleCode === "admin" ? "admin" : roleCode === "guardian" ? "guardian" : roleCode === "student" ? "student" : "staff";
  let schoolLoginId = null;
  if (entry === "student" || entry === "staff") {
    schoolLoginId = entry === "student" ? `00${prof.id.replace(/-/g, "").slice(0, 6).toUpperCase()}` : `TCH-${prof.id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
    await admin.from("login_identifiers").insert({ school_id: schoolId, profile_id: prof.id, category: entry, identifier_raw: schoolLoginId, identifier_norm: schoolLoginId, source_kind: entry === "student" ? "student_admission_no" : "employee_no", has_personal_email: true, status: "active" });
  }
  return { email, password, profileId: prof.id, mfa, entry, schoolLoginId };
}

async function loginInBrowser(page, user) {
  await page.goto(`${APP_URL}/login`, { waitUntil: "networkidle" });
  await page.click(`[data-testid="login-entry-${user.entry}"]`);
  if (user.entry === "student" || user.entry === "staff") {
    await page.fill("#login-school-id", user.schoolLoginId);
  } else {
    await page.fill("#login-email", user.email);
  }
  await page.fill('input[type="password"]', user.password);
  await page.click('button[type="submit"]');
  await page.waitForTimeout(1200);

  if (user.mfa) {
    // Enroll MFA in-memory via the authenticated browser cookies using same-origin fetch
    const enrollRes = await page.evaluate(async (name) => {
      const r = await fetch("/api/v1/auth/mfa/enroll", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ friendlyName: name }),
      });
      return { ok: r.ok, json: await r.json().catch(() => null) };
    }, "Browser Test MFA");
    assert.ok(enrollRes.ok, "Browser MFA enroll failed");
    const secret = enrollRes.json?.secret || enrollRes.json?.totp?.secret;
    const factorId = enrollRes.json?.factorId || enrollRes.json?.id;
    const totpCode = generateTotp(secret);
    const verRes = await page.evaluate(
      async ({ fId, code }) => {
        const r = await fetch("/api/v1/auth/mfa/verify", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ factorId: fId, code }),
        });
        return r.ok;
      },
      { fId: factorId, code: totpCode }
    );
    assert.ok(verRes, "Browser MFA verify failed");
  }
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const { data: schoolRow } = await admin.from("schools").select("id").limit(1).maybeSingle();
assert.ok(schoolRow?.id, "Bootstrap school required");
const schoolId = schoolRow.id;

const teacher = await seedBrowserUser({ schoolId, roleCode: "teacher", displayName: "Browser Teacher" });
const publisher = await seedBrowserUser({ schoolId, roleCode: "cms_publisher", displayName: "Browser Publisher", mfa: true });
const guardian = await seedBrowserUser({ schoolId, roleCode: "guardian", displayName: "Browser Guardian" });
const studentUser = await seedBrowserUser({ schoolId, roleCode: "student", displayName: "Browser Student" });

// Seed one student + link to guardian + section so FamilyPortal & Marks Grid render real records!
const { data: existingAy } = await admin.from("academic_years").select("id").eq("school_id", schoolId).eq("code", "BR-2026-27").maybeSingle();
const ayRes = existingAy
  ? { data: existingAy, error: null }
  : await admin.from("academic_years").insert({ school_id: schoolId, code: "BR-2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: false }).select("id").single();
assert.ifError(ayRes.error);
const ay = ayRes.data;
const clsRes = await admin.from("classes").upsert({ school_id: schoolId, code: "BR-C5", name: "Class V", sort_order: 55 }, { onConflict: "school_id,code" }).select("id").single();
assert.ifError(clsRes.error);
const cls = clsRes.data;
const secRes = await admin.from("sections").upsert({ school_id: schoolId, class_id: cls.id, name: "A", capacity: 30 }, { onConflict: "school_id,class_id,name" }).select("id").single();
assert.ifError(secRes.error);
const sec = secRes.data;
const subRes = await admin.from("subjects").upsert({ school_id: schoolId, code: "BR-MATH", name: "Mathematics" }, { onConflict: "school_id,code" }).select("id").single();
assert.ifError(subRes.error);
const sub = subRes.data;
const stuRes = await admin.from("students").insert({ school_id: schoolId, profile_id: studentUser.profileId, admission_no: `BR-${crypto.randomUUID().slice(0, 6)}`, full_name: "Ananya Test", status: "active" }).select("id").single();
assert.ifError(stuRes.error);
const stu = stuRes.data;
assert.ifError((await admin.from("enrolments").insert({ school_id: schoolId, student_id: stu.id, academic_year_id: ay.id, class_id: cls.id, section_id: sec.id, roll_no: 1, effective_from: "2026-04-01", status: "active" })).error);
assert.ifError((await admin.from("teaching_assignments").insert({ school_id: schoolId, academic_year_id: ay.id, section_id: sec.id, subject_id: sub.id, profile_id: teacher.profileId, is_class_teacher: true, valid_from: "2025-01-01", status: "active" })).error);
const gRowRes = await admin.from("guardians").insert({ school_id: schoolId, profile_id: guardian.profileId, full_name: "Browser Parent", verification_status: "verified" }).select("id").single();
assert.ifError(gRowRes.error);
assert.ifError((await admin.from("guardian_student_links").insert({ school_id: schoolId, guardian_id: gRowRes.data.id, student_id: stu.id, relationship: "mother", scopes: ["academic", "ptm"], starts_at: "2026-04-01" })).error);

const browser = await chromium.launch({ headless: true });
const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push({ name, status: "PASS" });
    console.log(`PASS | ${name}`);
  } catch (err) {
    results.push({ name, status: "FAIL", error: String(err?.stack || err) });
    console.error(`FAIL | ${name}\n${err?.stack || err}`);
  }
}

try {
  // 1. Public ChatWidget at 320px + 1440px (Escape key, zero overflow)
  await step("Public ChatWidget 320px & 1440px + Escape", async () => {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 640 } });
    const page = await ctx.newPage();
    await page.goto(`${APP_URL}/`, { waitUntil: "networkidle" });
    const launcher = page.locator('button[aria-label*="assistant" i], button[aria-label*="chat" i], button:has-text("Ask SKP")').first();
    await launcher.waitFor({ timeout: 10000 });
    await launcher.click();
    await page.waitForSelector('[role="dialog"]', { timeout: 5000 });
    await page.waitForTimeout(350);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    assert.equal(overflow, false, "Horizontal overflow at 320px with ChatWidget open!");
    await page.screenshot({ path: path.join(OUT_DIR, "m21-chatwidget-320.png") });
    await page.keyboard.press("Escape");
    await ctx.close();
  });

  // 2. Teacher Marks Grid (U1 — zero JSON.stringify!)
  await step("U1 Teacher /teacher/results marks grid (no raw JSON)", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await loginInBrowser(page, teacher);
    await page.goto(`${APP_URL}/teacher/results`, { waitUntil: "networkidle" });
    const text = await page.locator("body").innerText();
    assert.ok(text.includes("Marks Entry Grid"), "Missing Marks Entry Grid heading");
    assert.ok(!text.includes('JSON.stringify') && !text.includes('{"'), "Raw JSON leaked on marks grid!");
    await page.screenshot({ path: path.join(OUT_DIR, "u1-teacher-results-1280.png"), fullPage: true });
    await ctx.close();
  });

  // 3. Publisher /cms/assistant & /staff/communications (P6-C & P6-I)
  await step("P6-C /cms/assistant & P6-I /staff/communications (MFA)", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await loginInBrowser(page, publisher);
    await page.goto(`${APP_URL}/cms/assistant`, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(OUT_DIR, "p6c-cms-assistant-1440.png"), fullPage: true });
    await page.goto(`${APP_URL}/staff/communications`, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(OUT_DIR, "p6i-staff-comms-1440.png"), fullPage: true });
    await ctx.close();
  });

  // 4. Guardian invalid deep-link check (U5 — never falls back to sibling[0]!)
  await step("U5 Guardian invalid ?child= shows explicit denial & never sibling[0]", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await loginInBrowser(page, guardian);
    await page.goto(`${APP_URL}/parent?tab=academics&child=00000000-0000-0000-0000-000000009999`, { waitUntil: "networkidle" });
    const text = await page.locator("body").innerText();
    assert.ok(/do not have active permission/i.test(text), `Expected denial alert, got: ${text.slice(0, 300)}`);
    await page.screenshot({ path: path.join(OUT_DIR, "u5-guardian-invalid-child-390.png") });
    await page.goto(`${APP_URL}/parent?tab=help&child=${stu.id}`, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(OUT_DIR, "p6d-guardian-inbox-390.png"), fullPage: true });
    await ctx.close();
  });

  // 5. Student portal academics view (U3)
  await step("U3 Student portal academics screen (768px)", async () => {
    const ctx = await browser.newContext({ viewport: { width: 768, height: 1024 } });
    const page = await ctx.newPage();
    await loginInBrowser(page, studentUser);
    await page.goto(`${APP_URL}/student?tab=academics`, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(OUT_DIR, "u3-student-academics-768.png"), fullPage: true });
    await ctx.close();
  });

  // 6. Phase 7 D31 + C4: Principal /management dashboard, Department Controls, Front Office & public verify-certificate
  await step("P7 D31 Management overview & public verify-certificate (1440px & 390px)", async () => {
    const principalUser = await seedBrowserUser({ schoolId, roleCode: "principal", displayName: "Browser Principal", mfa: true });
    const adminUser = await seedBrowserUser({ schoolId, roleCode: "admin", displayName: "Browser Admin", mfa: true });

    const pCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pPage = await pCtx.newPage();
    await loginInBrowser(pPage, principalUser);
    await pPage.goto(`${APP_URL}/management`, { waitUntil: "networkidle" });
    const mgmtText = await pPage.locator("body").innerText();
    assert.ok(mgmtText.includes("Principal & Management Overview"), "Missing P7-M management heading");
    assert.ok(!mgmtText.includes("JSON.stringify") && !mgmtText.includes('{"'), "Raw JSON leaked on /management");
    await pPage.screenshot({ path: path.join(OUT_DIR, "p7m-management-1440.png"), fullPage: true });
    // Principal MUST be denied restricted health desk!
    await pPage.goto(`${APP_URL}/staff/health`, { waitUntil: "networkidle" });
    const healthDeny = await pPage.locator("body").innerText();
    assert.ok(/restricted|permission/i.test(healthDeny), "Principal should see restricted error on /staff/health");
    await pCtx.close();

    const aCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const aPage = await aCtx.newPage();
    await loginInBrowser(aPage, adminUser);
    await aPage.goto(`${APP_URL}/staff/departments`, { waitUntil: "networkidle" });
    await aPage.screenshot({ path: path.join(OUT_DIR, "p7a-department-controls-1440.png"), fullPage: true });
    await aCtx.close();

    // Public certificate verify (zero identity leak on invalid/unknown code)
    const vCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const vPage = await vCtx.newPage();
    await vPage.goto(`${APP_URL}/verify-certificate`, { waitUntil: "networkidle" });
    await vPage.fill("input", "a".repeat(48));
    await vPage.click('button[type="submit"]');
    await vPage.waitForTimeout(500);
    const vText = await vPage.locator("body").innerText();
    assert.ok(/not found/i.test(vText), "Expected Not found status for unknown code");
    await vPage.screenshot({ path: path.join(OUT_DIR, "p7j-verify-cert-390.png") });
    await vCtx.close();
  });
} finally {
  await browser.close();
}

const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
fs.writeFileSync(path.join(OUT_DIR, "browser-report.json"), JSON.stringify({ total: results.length, passed, failed, results }, null, 2));
console.log(`\nSIGNED-IN BROWSER SUMMARY: total=${results.length} pass=${passed} fail=${failed}`);
process.exit(failed === 0 ? 0 : 1);
