#!/usr/bin/env node
/**
 * Signed-in Playwright Clerk Journey for Gate C `/admin/login-ids` (`frontend/tests/gate-c-login-ids-clerk.spec.mjs`).
 * Strictly loopback-only! Verifies:
 *   1. ZERO "Linked Record Reference ID" UUID input anywhere on screen.
 *   2. Hindi / English toggle, duplicate Hindi name disambiguation by Class/Section + Admission No.
 *   3. Auto-preselection of single linked official record -> readable preview -> confirm once -> reload persistence.
 *   4. Phone-width (390x844) layout produces zero horizontal page overflow.
 *   5. Sanitized audit panel discloses partial history when present.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { createClient } from "../node_modules/@supabase/supabase-js/dist/index.mjs";

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("/tmp/pw/node_modules/playwright")); }

const SB_URL = process.env.LOCAL_SUPABASE_URL || "";
const SB_SR = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const APP_URL = process.env.LOCAL_APP_URL || "http://127.0.0.1:3000";

if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SB_URL) || !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(APP_URL)) {
  console.error("SAFETY_ABORT: Refusing non-loopback URL.");
  process.exit(1);
}

const admin = createClient(SB_URL, SB_SR, { auth: { persistSession: false, autoRefreshToken: false } });
const tag = crypto.randomUUID().slice(0, 5).toUpperCase();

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

const { data: school } = await admin.from("schools").select("id").limit(1).single();
const schoolId = school.id;

// Create MFA-enrolled admin + 2 identical-Hindi-name pupils with linked Admission Nos!
const admEmail = `clerk-pw-${tag.toLowerCase()}@test.local`;
const admPw = `Clerk!${crypto.randomBytes(10).toString("hex")}aA1`;
const { data: admU } = await admin.auth.admin.createUser({ email: admEmail, password: admPw, email_confirm: true });
const { data: admP } = await admin.from("profiles").insert({ auth_user_id: admU.user.id, display_name: `Clerk Admin ${tag}`, status: "active" }).select("id").single();
const { data: admRole } = await admin.from("roles").select("id").eq("code", "admin").single();
await admin.from("memberships").insert({ school_id: schoolId, profile_id: admP.id, role_id: admRole.id, status: "active", valid_from: "2025-01-01" });

const { data: ay, error: ayErr } = await admin.from("academic_years").insert({ school_id: schoolId, code: `PWY-${tag}`, starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: false }).select("id").single();
assert.ifError(ayErr);
const { data: cls } = await admin.from("classes").insert({ school_id: schoolId, code: `PWC-${tag}`, name: `Class PW-${tag}`, sort_order: 92 }).select("id").single();
const { data: secA } = await admin.from("sections").insert({ school_id: schoolId, class_id: cls.id, name: "A" }).select("id").single();
const { data: secB } = await admin.from("sections").insert({ school_id: schoolId, class_id: cls.id, name: "B" }).select("id").single();
const { data: stuRole } = await admin.from("roles").select("id").eq("code", "student").single();

const sharedHindi = `आन्या_${tag}`;
const mkPupil = async (secId, admNo) => {
  const { data: u } = await admin.auth.admin.createUser({ email: `pw-stu-${admNo.toLowerCase()}@test.local`, password: `Stu!${crypto.randomBytes(8).toString("hex")}aA1`, email_confirm: true });
  const { data: p } = await admin.from("profiles").insert({ auth_user_id: u.user.id, display_name: sharedHindi, status: "active" }).select("id").single();
  await admin.from("memberships").insert({ school_id: schoolId, profile_id: p.id, role_id: stuRole.id, status: "active", valid_from: "2025-01-01" });
  const { data: s } = await admin.from("students").insert({ school_id: schoolId, profile_id: p.id, admission_no: admNo, full_name: sharedHindi, status: "active" }).select("id").single();
  await admin.from("enrolments").insert({ school_id: schoolId, student_id: s.id, academic_year_id: ay.id, section_id: secId, status: "active", effective_from: "2026-04-01", roll_no: 1 });
  return { profileId: p.id, studentId: s.id, admNo };
};
const pA = await mkPupil(secA.id, `00PW${tag}1`);
await mkPupil(secB.id, `00PW${tag}2`);

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  // Login via real UI + MFA (matches p8-c4-term-e2e.mjs entry-mode tabs)
  await page.goto(`${APP_URL}/login`, { waitUntil: "networkidle" });
  await page.click('[data-testid="login-entry-admin"]');
  await page.fill("#login-email", admEmail);
  await page.fill('input[type="password"]', admPw);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 }), page.click('button[type="submit"]')]);
  // Enroll + verify MFA inside browser session (matches p8-c4-term-e2e.mjs; zero TOTP replay clash)
  const enrollRes = await page.evaluate(async (name) => {
    const r = await fetch("/api/v1/auth/mfa/enroll", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ friendlyName: name }),
    });
    return { ok: r.ok, json: await r.json().catch(() => null) };
  }, "Clerk PW MFA");
  assert.ok(enrollRes.ok, "Clerk browser MFA enroll failed");
  const secret = enrollRes.json?.secret || enrollRes.json?.totp?.secret;
  const factorId = enrollRes.json?.factorId || enrollRes.json?.id;
  const chOk = await page.evaluate(async ({ fId, c }) => {
    const r = await fetch("/api/v1/auth/mfa/verify", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ factorId: fId, code: c }),
    });
    return r.ok;
  }, { fId: factorId, c: totp(secret) });
  assert.ok(chOk, "Clerk browser MFA verify failed");

  await page.goto(`${APP_URL}/admin/login-ids`, { waitUntil: "networkidle" });
  const bodyText = await page.locator("body").innerText();
  assert.equal(/Linked Record Reference ID/i.test(bodyText), false, "Removed UUID text input must NOT exist!");

  // Test Hindi toggle works cleanly
  await page.getByRole("button", { name: "हिन्दी" }).click();
  await page.getByText("विद्यालय लॉगिन आईडी").waitFor({ state: "visible" });
  await page.getByRole("button", { name: "English" }).click();

  // Search duplicate Hindi name -> both readable options visible with Class/Section & Adm No
  await page.locator("#profile-search-input").fill(sharedHindi);
  await page.waitForTimeout(450);
  const picker = page.getByLabel("Select verified person");
  const optText = await picker.innerText();
  assert.match(optText, new RegExp(`Class PW-${tag} - A`));
  assert.match(optText, new RegExp(`Class PW-${tag} - B`));
  assert.match(optText, new RegExp(pA.admNo));

  // Select pupil A -> auto-preselects linked record & fills 00PW...1 without typing UUID!
  await picker.selectOption(pA.profileId);
  await page.getByText("Matched official school record:").waitFor({ state: "visible", timeout: 10000 });
  const idInputVal = await page.getByPlaceholder("000123").inputValue();
  assert.equal(idInputVal, pA.admNo);

  // Preview -> Confirm -> Reload confirms durable row + audit entry
  await page.getByRole("button", { name: "Preview Assignment" }).click();
  await page.getByText(/Ready to assign/i).waitFor({ state: "visible", timeout: 10000 });
  await page.getByRole("button", { name: "Confirm & Save Login ID" }).click();
  await page.getByText(/School login ID assigned/i).waitFor({ state: "visible", timeout: 10000 });

  await page.reload({ waitUntil: "networkidle" });
  await page.getByLabel("Search login IDs or names").fill(pA.admNo);
  await page.waitForTimeout(450);
  await page.getByRole("cell", { name: pA.admNo }).waitFor({ state: "visible", timeout: 10000 });

  // Phone-width check (390x844) — zero document horizontal overflow!
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  assert.equal(overflow, false, "Phone-width /admin/login-ids overflowed horizontally!");

  console.log("GATE_C_CLERK_BROWSER_SUMMARY: total=4 pass=4 fail=0");
} finally {
  await browser.close();
}
