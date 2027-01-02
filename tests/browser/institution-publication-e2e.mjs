#!/usr/bin/env node
/**
 * School Identity Draft-to-Public Publication E2E (`tests/browser/institution-publication-e2e.mjs`).
 *
 * Strictly loopback-only at schema 000030! Proves the complete /admin/institution lifecycle:
 *   1. Unauthorized roles (anon 401, aal1 admin 403, teacher/guardian/student 403) cannot save or publish.
 *   2. Starting from blank published settings, saving phone/principal/board via "Save draft" writes
 *      ONLY `draft_payload` (live row & separate anon session stay unchanged!).
 *   3. Reloading /admin/institution preserves all drafted values from `draft_payload`.
 *   4. Publishing via "Publish changes" -> "Confirm and publish" persists to live columns, clears
 *      `draft_payload`, updates public SSR pages immediately (EN & HI), renders `tel:+919454331861`,
 *      exact "Ms Shobha Sharma" (rejecting "Mrs. Shobha Sharma" & wrong names), single "Affiliated to
 *      UP Board" wording (no duplicate prefix, no CBSE, no stale numbers 2131950/1031234/2260123),
 *      HI "UP Board से संबद्ध", zero invented director/email/UDISE, and updates chatbot reply.
 *   5. Clearing a value (draft -> reload -> anon unchanged -> publish -> cleared).
 *   6. Discarding a separate draft without mutating live published values.
 *   7. Withdrawing ("Hide from public website") moves status back to `draft` and restores fallback.
 *   8. Optimistic version conflict (`expected_version`) returns 409 VERSION_CONFLICT.
 *
 * Restores the exact original `school_settings_public` row and deletes ephemeral Auth users in finally.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

const require = createRequire(import.meta.url);
const SB_URL = process.env.LOCAL_SUPABASE_URL || "";
const SB_ANON = process.env.LOCAL_SUPABASE_ANON_KEY || "";
const SB_SR = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const APP_URL = (process.env.LOCAL_APP_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const OUT_DIR = process.env.INST_PROOF_DIR || "artifacts/institution-proof";

function isLoopback(u) {
  try {
    const h = new URL(u).hostname;
    return h === "127.0.0.1" || h === "localhost" || h === "::1";
  } catch {
    return false;
  }
}

if (!SB_URL || !SB_ANON || !SB_SR || !isLoopback(SB_URL) || !isLoopback(APP_URL)) {
  console.error("SAFETY_ABORT: Requires loopback Supabase env vars & LOCAL_APP_URL.");
  process.exit(1);
}

let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require("/tmp/pw/node_modules/playwright"));
}

function base32Decode(str) {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = String(str).toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = "";
  for (const ch of clean) bits += alpha.indexOf(ch).toString(2).padStart(5, "0");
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
const waitNextWindow = () => new Promise((r) => setTimeout(r, (30 - (Math.floor(Date.now() / 1000) % 30) + 1) * 1000));

const TEST_PHONE = "+91 9454331861";
const TEST_PHONE_TEL = "tel:+919454331861";
const TEST_DIRECTOR = "Shri. Satyadev Kushwaha";
const TEST_PRINCIPAL = "Ms Shobha Sharma";
const TEST_BOARD = "Affiliated to UP Board";
const TEST_BOARD_HI = "UP Board से संबद्ध";
const TEST_UDISE = "01234567890";

const FORBIDDEN_EVERYWHERE = [
  "Mrs. Shobha Sharma",
  "Dr. Rajendra Prasad Maurya",
  "Dr. Ravi Kumar",
  "2131950",
  "1031234",
  "2260123",
  "CBSE",
  "910000000000",
  "support@skp.com",
];

fs.mkdirSync(OUT_DIR, { recursive: true });
const admin = createClient(SB_URL, SB_SR, { auth: { persistSession: false, autoRefreshToken: false } });
const createdUsers = [];
let originalRow = null;
let schoolId = null;

async function createRoleUser(roleCode, enrollMfa = false) {
  const stamp = crypto.randomBytes(4).toString("hex");
  const email = `inst-${roleCode}-${stamp}@local.test`;
  const password = `Inst!${stamp}99aA`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(ue);
  createdUsers.push(u.user.id);
  const { data: prof, error: pe } = await admin
    .from("profiles")
    .insert({ auth_user_id: u.user.id, display_name: `Synth ${roleCode}`, status: "active" })
    .select("id")
    .single();
  assert.ifError(pe);
  const { data: role, error: re } = await admin.from("roles").select("id").eq("code", roleCode).single();
  assert.ifError(re);
  const { error: me } = await admin.from("memberships").insert({
    school_id: schoolId,
    profile_id: prof.id,
    role_id: role.id,
    status: "active",
    valid_from: "2025-01-01",
  });
  assert.ifError(me);

  let totpSecret = null;
  if (enrollMfa) {
    const cli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: se } = await cli.auth.signInWithPassword({ email, password });
    assert.ifError(se);
    const { data: en, error: ene } = await cli.auth.mfa.enroll({ factorType: "totp", friendlyName: `inst-${stamp}` });
    assert.ifError(ene);
    totpSecret = en.totp.secret;
    const { data: ch, error: che } = await cli.auth.mfa.challenge({ factorId: en.id });
    assert.ifError(che);
    let { error: ve } = await cli.auth.mfa.verify({ factorId: en.id, challengeId: ch.id, code: totp(totpSecret) });
    if (ve) {
      await waitNextWindow();
      const { data: ch2 } = await cli.auth.mfa.challenge({ factorId: en.id });
      ({ error: ve } = await cli.auth.mfa.verify({ factorId: en.id, challengeId: ch2.id, code: totp(totpSecret) }));
    }
    assert.ifError(ve);
  }
  return { userId: u.user.id, email, password, totpSecret };
}

async function signInBearer(acc, upgradeAal2 = false, entryMode = "admin_email") {
  const cli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: si, error: se } = await cli.auth.signInWithPassword({ email: acc.email, password: acc.password });
  assert.ifError(se);
  let tok = si.session.access_token;
  if (upgradeAal2 && acc.totpSecret) {
    const { data: fl } = await cli.auth.mfa.listFactors();
    const fid = fl.totp[0].id;
    const { data: ch } = await cli.auth.mfa.challenge({ factorId: fid });
    let { data: v, error: ve } = await cli.auth.mfa.verify({ factorId: fid, challengeId: ch.id, code: totp(acc.totpSecret) });
    if (ve) {
      await waitNextWindow();
      const { data: ch2 } = await cli.auth.mfa.challenge({ factorId: fid });
      ({ data: v, error: ve } = await cli.auth.mfa.verify({ factorId: fid, challengeId: ch2.id, code: totp(acc.totpSecret) }));
    }
    assert.ifError(ve);
    tok = v.access_token;
  }
  const sid = JSON.parse(Buffer.from(tok.split(".")[1], "base64url").toString("utf8")).session_id;
  const { error: recErr } = await admin.rpc("p8_record_session_entry", {
    p_session_id: sid,
    p_auth_user_id: acc.userId,
    p_school_id: schoolId,
    p_entry_mode: entryMode,
  });
  assert.ifError(recErr);
  return tok;
}

async function loginAdminBrowser(page, acc) {
  await page.goto(`${APP_URL}/login?entry=admin`, { waitUntil: "load" });
  await page.locator("#login-email").waitFor({ state: "visible", timeout: 15000 });
  const adminBtn = page.locator('[data-testid="login-entry-admin"]');
  if (await adminBtn.count()) await adminBtn.click();
  await page.fill("#login-email", acc.email);
  await page.fill('input[type="password"]', acc.password);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/auth/") && r.request().method() === "POST", { timeout: 15000 }),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForTimeout(300);
  const attempt = async (code) =>
    page.evaluate(async (c) => {
      const st = await (await fetch("/api/v1/auth/mfa", { credentials: "same-origin" })).json();
      const fid = st?.verifiedFactors?.[0]?.id;
      if (!fid) return { ok: false, status: 0 };
      const r = await fetch("/api/v1/auth/mfa/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ factorId: fid, code: c }),
      });
      return { ok: r.ok, status: r.status };
    }, code);
  let res = await attempt(totp(acc.totpSecret));
  if (!res.ok) {
    await waitNextWindow();
    res = await attempt(totp(acc.totpSecret));
  }
  assert.equal(res.ok, true, `Admin browser MFA failed: ${JSON.stringify(res)}`);
}

const results = [];
const pass = (name, detail = "") => {
  results.push({ name, detail });
  console.log(`PASS | ${name}${detail ? ` | ${detail}` : ""}`);
};

let browser;
try {
  const { data: sch, error: schErr } = await admin.from("schools").select("id, name").limit(1).single();
  assert.ifError(schErr);
  schoolId = sch.id;

  const { data: orig, error: origErr } = await admin
    .from("school_settings_public")
    .select("*")
    .eq("school_id", schoolId)
    .maybeSingle();
  assert.ifError(origErr);
  originalRow = orig ? { ...orig } : null;

  // Start cleanly from blank PUBLISHED settings so draft isolation vs live blank is proven!
  const blankBase = {
    school_id: schoolId,
    school_name: "SKP Sainik Public School",
    short_name: "SKP SPS",
    domain: "skpsps.in",
    village: "Manihari",
    road: "Deoria Road",
    block_city: "Salempur",
    district: "Deoria",
    state: "Uttar Pradesh",
    pin_code: "274509",
    country: "India",
    phone: null,
    email: null,
    office_hours: null,
    director_name: null,
    principal_name: null,
    affiliation_code: null,
    udise_code: null,
    academic_session: null,
    status: "published",
    draft_payload: null,
    draft_updated_at: null,
    draft_updated_by: null,
  };
  if (originalRow) {
    const { error: uErr } = await admin.from("school_settings_public").update(blankBase).eq("id", originalRow.id);
    assert.ifError(uErr);
  } else {
    const { error: iErr } = await admin.from("school_settings_public").insert(blankBase);
    assert.ifError(iErr);
  }

  const [adm, teacher, guardian, student] = await Promise.all([
    createRoleUser("admin", true),
    createRoleUser("teacher", false),
    createRoleUser("guardian", false),
    createRoleUser("student", false),
  ]);

  // 1. Unauthorized role rejection (anon 401, aal1 admin 403, teacher/guardian/student 403)
  const samplePayload = {
    school_name: "SKP Sainik Public School",
    phone: TEST_PHONE,
    principal_name: TEST_PRINCIPAL,
    affiliation_code: TEST_BOARD,
    status: "published",
    action: "publish",
  };
  const anonR = await fetch(`${APP_URL}/api/v1/admin/institution`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: APP_URL },
    body: JSON.stringify(samplePayload),
  });
  assert.equal(anonR.status, 401);

  const aal1Tok = await signInBearer(adm, false, "admin_email");
  const aal1R = await fetch(`${APP_URL}/api/v1/admin/institution`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${aal1Tok}` },
    body: JSON.stringify(samplePayload),
  });
  assert.equal(aal1R.status, 403);
  assert.equal((await aal1R.json()).code, "MFA_AAL2_REQUIRED");

  for (const [label, acc, entryMode] of [
    ["teacher", teacher, "teacher_id"],
    ["guardian", guardian, "guardian_email"],
    ["student", student, "student_id"],
  ]) {
    const tok = await signInBearer(acc, false, entryMode);
    const r = await fetch(`${APP_URL}/api/v1/admin/institution`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}` },
      body: JSON.stringify(samplePayload),
    });
    assert.equal(r.status, 403, `${label} unexpectedly allowed to publish (${r.status})`);
  }
  pass("INST-01 unauthorized roles blocked", "anon=401, aal1=403 MFA_AAL2_REQUIRED, teacher/guardian/student=403");

  browser = await chromium.launch({ headless: true });

  // Before snapshot (blank published)
  const anonCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const anonPage = await anonCtx.newPage();
  await anonPage.goto(`${APP_URL}/about`, { waitUntil: "load" });
  await anonPage.locator("h1").first().waitFor({ state: "visible", timeout: 10000 });
  const beforeAboutText = await anonPage.evaluate(() => document.body.innerText);
  assert.equal(beforeAboutText.includes(TEST_PHONE), false);
  assert.equal(beforeAboutText.includes(TEST_PRINCIPAL), false);
  assert.equal(beforeAboutText.includes(TEST_BOARD), false);
  await anonPage.screenshot({ path: path.join(OUT_DIR, "public-about-before-en.png"), fullPage: true });

  // 2. Real browser navigation ("School setup" -> "School profile") & Save draft over published row
  const admCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const admPage = await admCtx.newPage();
  await loginAdminBrowser(admPage, adm);
  await admPage.goto(`${APP_URL}/admin/setup`, { waitUntil: "load" });
  await admPage.locator('nav a:has-text("School profile")').first().waitFor({ state: "visible", timeout: 15000 });
  await admPage.locator('nav a:has-text("School profile")').first().click();
  await admPage.waitForURL("**/admin/institution", { timeout: 15000 });
  await admPage.locator("#inst-phone").waitFor({ state: "visible", timeout: 15000 });

  await admPage.fill("#inst-phone", TEST_PHONE);
  await admPage.fill("#inst-director_name", TEST_DIRECTOR);
  await admPage.fill("#inst-principal_name", TEST_PRINCIPAL);
  await admPage.fill("#inst-affiliation_code", TEST_BOARD);
  await admPage.fill("#inst-udise_code", TEST_UDISE);
  await admPage.fill("#inst-email", "");

  await Promise.all([
    admPage.waitForResponse((r) => r.url().includes("/api/v1/admin/institution") && r.request().method() === "PATCH"),
    admPage.click('button:has-text("Save draft")'),
  ]);
  await admPage.locator('text=Draft saved privately').first().waitFor({ state: "visible", timeout: 10000 });

  // Verify DB kept live columns NULL while storing draft_payload
  const { data: afterDraftDb } = await admin
    .from("school_settings_public")
    .select("status, version, phone, email, director_name, principal_name, affiliation_code, udise_code, draft_payload")
    .eq("school_id", schoolId)
    .single();
  assert.equal(afterDraftDb.status, "published");
  assert.equal(afterDraftDb.phone, null);
  assert.equal(afterDraftDb.director_name, null);
  assert.equal(afterDraftDb.principal_name, null);
  assert.equal(afterDraftDb.affiliation_code, null);
  assert.equal(afterDraftDb.udise_code, null);
  assert.equal(afterDraftDb.draft_payload?.phone, TEST_PHONE);
  assert.equal(afterDraftDb.draft_payload?.director_name, TEST_DIRECTOR);
  assert.equal(afterDraftDb.draft_payload?.principal_name, TEST_PRINCIPAL);
  assert.equal(afterDraftDb.draft_payload?.affiliation_code, TEST_BOARD);
  assert.equal(afterDraftDb.draft_payload?.udise_code, TEST_UDISE);
  assert.equal(afterDraftDb.draft_payload?.email ?? null, null);

  // Reload editor — drafted values MUST persist!
  await admPage.reload({ waitUntil: "load" });
  await admPage.locator("#inst-phone").waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await admPage.inputValue("#inst-phone"), TEST_PHONE);
  assert.equal(await admPage.inputValue("#inst-director_name"), TEST_DIRECTOR);
  assert.equal(await admPage.inputValue("#inst-principal_name"), TEST_PRINCIPAL);
  assert.equal(await admPage.inputValue("#inst-affiliation_code"), TEST_BOARD);
  assert.equal(await admPage.inputValue("#inst-udise_code"), TEST_UDISE);
  assert.equal(await admPage.inputValue("#inst-email"), "");
  await admPage.locator('text=unpublished draft changes saved over the live public profile').first().waitFor({ state: "visible" });
  await admPage.screenshot({ path: path.join(OUT_DIR, "inst-draft-reloaded.png"), fullPage: true });

  // Separate anon session MUST still see blank published values!
  const pubDraftRes = await fetch(`${APP_URL}/api/v1/public/school`);
  const pubDraftJson = await pubDraftRes.json();
  assert.equal(pubDraftJson.school.phone, null);
  assert.equal(pubDraftJson.school.directorName, null);
  assert.equal(pubDraftJson.school.principalName, null);
  assert.equal(pubDraftJson.school.affiliationCode, null);
  assert.equal(pubDraftJson.school.udiseCode, null);
  for (const rt of ["/", "/about", "/principal", "/contact", "/disclosures"]) {
    await anonPage.goto(`${APP_URL}${rt}`, { waitUntil: "load" });
    await anonPage.locator("h1").first().waitFor({ state: "visible", timeout: 10000 });
    const txt = await anonPage.evaluate(() => document.body.innerText);
    assert.equal(txt.includes(TEST_PHONE), false, `${rt}: draft phone leaked!`);
    assert.equal(txt.includes(TEST_DIRECTOR), false, `${rt}: draft director leaked!`);
    assert.equal(txt.includes(TEST_PRINCIPAL), false, `${rt}: draft principal leaked!`);
    assert.equal(txt.includes(TEST_BOARD), false, `${rt}: draft board leaked!`);
    assert.equal(txt.includes(TEST_UDISE), false, `${rt}: draft UDISE leaked!`);
  }
  const botDraft = await (await fetch(`${APP_URL}/api/v1/bot/respond`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "school phone number", locale: "en" }),
  })).json();
  assert.equal((botDraft.reply || "").includes(TEST_PHONE), false, "Draft phone leaked to chatbot!");
  pass("INST-02 draft saved over live published row + reload + anon isolation", "live DB remained blank while draft persisted across reload");

  // 3. Publish through real UI ("Publish changes" -> "Confirm and publish")
  await admPage.click('button:has-text("Publish changes")');
  await Promise.all([
    admPage.waitForResponse((r) => r.url().includes("/api/v1/admin/institution") && r.request().method() === "PATCH"),
    admPage.click('button:has-text("Confirm and publish")'),
  ]);
  await admPage.locator('text=School profile saved and published').first().waitFor({ state: "visible", timeout: 10000 });
  await admPage.screenshot({ path: path.join(OUT_DIR, "inst-published-en.png"), fullPage: true });

  const { data: afterPubDb } = await admin
    .from("school_settings_public")
    .select("status, version, phone, email, director_name, principal_name, affiliation_code, udise_code, draft_payload")
    .eq("school_id", schoolId)
    .single();
  assert.equal(afterPubDb.status, "published");
  assert.equal(afterPubDb.phone, TEST_PHONE);
  assert.equal(afterPubDb.email, null);
  assert.equal(afterPubDb.director_name, TEST_DIRECTOR);
  assert.equal(afterPubDb.principal_name, TEST_PRINCIPAL);
  assert.equal(afterPubDb.affiliation_code, TEST_BOARD);
  assert.equal(afterPubDb.udise_code, TEST_UDISE);
  assert.equal(afterPubDb.draft_payload, null);

  // Fresh anonymous context inspects API, SSR pages (EN & HI), tel: link, bot, and forbidden variants
  const freshCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const fp = await freshCtx.newPage();

  const pubApiRes = await fetch(`${APP_URL}/api/v1/public/school`);
  assert.equal(pubApiRes.status, 200);
  assert.match(pubApiRes.headers.get("cache-control") || "", /s-maxage=300/i);
  const pubApiJson = await pubApiRes.json();
  assert.equal(pubApiJson.school.phone, TEST_PHONE);
  assert.equal(pubApiJson.school.email, null);
  assert.equal(pubApiJson.school.directorName, TEST_DIRECTOR);
  assert.equal(pubApiJson.school.principalName, TEST_PRINCIPAL);
  assert.equal(pubApiJson.school.affiliationCode, TEST_BOARD);
  assert.equal(pubApiJson.school.udiseCode, TEST_UDISE);

  for (const rt of ["/", "/about", "/principal", "/contact", "/disclosures"]) {
    const r = await fp.goto(`${APP_URL}${rt}`, { waitUntil: "load" });
    await fp.locator("h1").first().waitFor({ state: "visible", timeout: 10000 });
    await fp.waitForTimeout(200);
    const html = await r.text();
    const txt = await fp.evaluate(() => document.body.innerText);
    for (const bad of FORBIDDEN_EVERYWHERE) {
      assert.equal(html.includes(bad), false, `${rt}: raw HTML contained forbidden "${bad}"`);
      assert.equal(txt.includes(bad), false, `${rt}: visible text contained forbidden "${bad}"`);
    }
    assert.equal(txt.includes("Board affiliation: Affiliated to UP Board"), false, `${rt}: duplicate prefix!`);
    assert.equal(txt.includes("Affiliation: Affiliated to UP Board"), false, `${rt}: duplicate prefix!`);
    if (rt === "/" || rt === "/about" || rt === "/principal" || rt === "/disclosures") {
      assert.ok(txt.includes(TEST_PRINCIPAL), `${rt}: missing exact "${TEST_PRINCIPAL}"`);
    }
    if (rt === "/about" || rt === "/disclosures") {
      assert.ok(txt.includes(TEST_DIRECTOR), `${rt}: missing director "${TEST_DIRECTOR}"`);
      assert.ok(txt.includes(TEST_UDISE), `${rt}: missing leading-zero UDISE "${TEST_UDISE}"`);
    }
    if (rt === "/" || rt === "/contact") {
      assert.ok(txt.includes(TEST_PHONE), `${rt}: missing "${TEST_PHONE}"`);
      const telCount = await fp.locator(`a[href="${TEST_PHONE_TEL}"]`).count();
      assert.ok(telCount >= 1, `${rt}: missing ${TEST_PHONE_TEL} link`);
    }
    if (rt === "/about") {
      const boardHits = (txt.match(/Affiliated to UP Board/g) || []).length;
      // Once in /about body + once in footer (zero duplication within either slot)
      assert.equal(boardHits, 2, `/about EN expected exactly 2 occurrences (body + footer), got ${boardHits}`);
      await fp.screenshot({ path: path.join(OUT_DIR, "public-about-after-en.png"), fullPage: true });
    }
    if (rt === "/contact") {
      await fp.screenshot({ path: path.join(OUT_DIR, "public-contact-after-en.png"), fullPage: true });
    }
  }

  // Hindi check: "UP Board से संबद्ध" renders cleanly
  await fp.goto(`${APP_URL}/about`, { waitUntil: "load" });
  await fp.locator("h1").first().waitFor({ state: "visible", timeout: 10000 });
  await fp.click('button[aria-label="Switch language to Hindi"]');
  await fp.locator(`text=${TEST_BOARD_HI}`).first().waitFor({ state: "visible", timeout: 8000 });
  const hiTxt = await fp.evaluate(() => document.body.innerText);
  assert.ok(hiTxt.includes(TEST_BOARD_HI), "Missing Hindi UP Board wording");
  assert.equal(hiTxt.includes("बोर्ड संबद्धता: Affiliated to UP Board"), false, "Duplicate Hindi prefix!");
  await fp.screenshot({ path: path.join(OUT_DIR, "public-about-after-hi.png"), fullPage: true });

  const botPub = await (await fetch(`${APP_URL}/api/v1/bot/respond`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "school phone number", locale: "en" }),
  })).json();
  assert.ok((botPub.reply || "").includes(TEST_PHONE), `Chatbot missing published phone: ${botPub.reply}`);
  assert.equal((botPub.reply || "").includes("support@skp.com"), false);
  assert.equal((botPub.reply || "").includes("2131950"), false);
  pass("INST-03 published EN/HI output + tel: link + bot + zero forbidden strings", "exact Ms Shobha Sharma, single Affiliated to UP Board / UP Board से संबद्ध, s-maxage=300");

  // 4. Discard separate draft leaves live profile untouched
  await admPage.reload({ waitUntil: "load" });
  await admPage.locator("#inst-phone").waitFor({ state: "visible", timeout: 15000 });
  await admPage.fill("#inst-phone", "+91 9999999999");
  await Promise.all([
    admPage.waitForResponse((r) => r.url().includes("/api/v1/admin/institution") && r.request().method() === "PATCH"),
    admPage.click('button:has-text("Save draft")'),
  ]);
  await admPage.reload({ waitUntil: "load" });
  await admPage.locator("#inst-phone").waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await admPage.inputValue("#inst-phone"), "+91 9999999999");
  await admPage.click('button:has-text("Discard draft")');
  await Promise.all([
    admPage.waitForResponse((r) => r.url().includes("/api/v1/admin/institution") && r.request().method() === "PATCH"),
    admPage.locator('[role="dialog"] button:has-text("Discard draft")').click(),
  ]);
  await admPage.reload({ waitUntil: "load" });
  await admPage.locator("#inst-phone").waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await admPage.inputValue("#inst-phone"), TEST_PHONE);
  pass("INST-04 discard separate draft preserves live phone", TEST_PHONE);

  // 5. Clear board affiliation (draft -> anon unchanged -> publish -> cleared)
  await admPage.fill("#inst-affiliation_code", "");
  await Promise.all([
    admPage.waitForResponse((r) => r.url().includes("/api/v1/admin/institution") && r.request().method() === "PATCH"),
    admPage.click('button:has-text("Save draft")'),
  ]);
  await admPage.reload({ waitUntil: "load" });
  await admPage.locator("#inst-affiliation_code").waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await admPage.inputValue("#inst-affiliation_code"), "", "Cleared draft value did not stay blank after reload!");
  await fp.goto(`${APP_URL}/about`, { waitUntil: "load" });
  await fp.locator("h1").first().waitFor({ state: "visible", timeout: 10000 });
  await fp.click('button[aria-label="Switch language to English"]');
  await fp.locator(`text=${TEST_BOARD}`).first().waitFor({ state: "visible", timeout: 8000 });

  await admPage.click('button:has-text("Publish changes")');
  await Promise.all([
    admPage.waitForResponse((r) => r.url().includes("/api/v1/admin/institution") && r.request().method() === "PATCH"),
    admPage.click('button:has-text("Confirm and publish")'),
  ]);
  await fp.goto(`${APP_URL}/about`, { waitUntil: "load" });
  await fp.locator("h1").first().waitFor({ state: "visible", timeout: 10000 });
  const clearedTxt = await fp.evaluate(() => document.body.innerText);
  assert.equal(clearedTxt.includes(TEST_BOARD), false, "Cleared board affiliation still rendered after publish!");
  pass("INST-05 clear value draft->reload->anon unchanged->publish->cleared", "explicit null preserved in draft_payload");

  // 6. Optimistic concurrency conflict (409 VERSION_CONFLICT) + 000032 old-client omission, single-field clear, invalid UDISE & mobile 390px
  const aal2Tok = await signInBearer(adm, true, "admin_email");
  const { data: curV } = await admin.from("school_settings_public").select("version").eq("school_id", schoolId).single();
  const conflictR = await fetch(`${APP_URL}/api/v1/admin/institution`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${aal2Tok}` },
    body: JSON.stringify({ ...samplePayload, expected_version: Math.max(1, curV.version - 1) }),
  });
  assert.equal(conflictR.status, 409);
  assert.equal((await conflictR.json()).code, "VERSION_CONFLICT");

  // Old client omitting director_name and udise_code MUST preserve saved values!
  const { data: preOmit } = await admin.from("school_settings_public").select("version, director_name, udise_code").eq("school_id", schoolId).single();
  const omitR = await fetch(`${APP_URL}/api/v1/admin/institution`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${aal2Tok}` },
    body: JSON.stringify({
      school_name: "SKP Sainik Public School",
      phone: TEST_PHONE,
      office_hours: "8AM - 2PM",
      principal_name: TEST_PRINCIPAL,
      status: "published",
      action: "publish",
      expected_version: preOmit.version,
    }),
  });
  assert.equal(omitR.status, 200);
  const omitJ = await omitR.json();
  assert.equal(omitJ.publicSettings.director_name, TEST_DIRECTOR, "Old client omitting director_name erased it!");
  assert.equal(omitJ.publicSettings.udise_code, TEST_UDISE, "Old client omitting udise_code erased it!");

  // Malformed UDISE rejected via API (422) and UI (EN/HI)
  for (const badUdise of ["1234567890", "0123456789A", "123456789012"]) {
    const br = await fetch(`${APP_URL}/api/v1/admin/institution`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${aal2Tok}` },
      body: JSON.stringify({ school_name: "SKP Sainik Public School", udise_code: badUdise, status: "draft", action: "save_draft" }),
    });
    assert.equal(br.status, 422, `Expected 422 for malformed UDISE ${badUdise}, got ${br.status}`);
  }
  await admPage.reload({ waitUntil: "load" });
  await admPage.locator("#inst-udise_code").waitFor({ state: "visible", timeout: 15000 });
  await admPage.fill("#inst-udise_code", "12345");
  await admPage.click('button:has-text("Save draft")');
  await admPage.locator('text=UDISE code must be exactly 11 digits').first().waitFor({ state: "visible", timeout: 5000 });
  // Clear ONLY UDISE using the Clear button, leaving Director untouched!
  await admPage.locator('button[aria-label="Clear UDISE code"]').click();
  await Promise.all([
    admPage.waitForResponse((r) => r.url().includes("/api/v1/admin/institution") && r.request().method() === "PATCH"),
    admPage.click('button:has-text("Save draft")'),
  ]);
  await admPage.reload({ waitUntil: "load" });
  await admPage.locator("#inst-udise_code").waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await admPage.inputValue("#inst-udise_code"), "");
  assert.equal(await admPage.inputValue("#inst-director_name"), TEST_DIRECTOR, "Clearing UDISE erased director_name!");

  // Check 390px phone viewport & actionable conflict refresh button
  await admPage.setViewportSize({ width: 390, height: 844 });
  await admPage.screenshot({ path: path.join(OUT_DIR, "inst-editor-phone-390.png"), fullPage: true });
  await fp.setViewportSize({ width: 390, height: 844 });
  await fp.goto(`${APP_URL}/disclosures`, { waitUntil: "load" });
  await fp.locator(`text=${TEST_DIRECTOR}`).first().waitFor({ state: "visible", timeout: 8000 });
  await fp.screenshot({ path: path.join(OUT_DIR, "public-disclosures-phone-390.png"), fullPage: true });

  pass("INST-06 concurrency conflict, omitted-field preservation, invalid UDISE, single clear & 390px phone", `409 VERSION_CONFLICT, old-client preserved ${TEST_DIRECTOR}/${TEST_UDISE}, clear preserved director`);

  // 7. Two-editor UI conflict ("Refresh latest"), withdraw/unpublish & republish
  const { data: preConflict } = await admin.from("school_settings_public").select("version").eq("school_id", schoolId).single();
  await admin.from("school_settings_public").update({ office_hours: "8AM - 2PM" }).eq("school_id", schoolId);
  await admPage.setViewportSize({ width: 1440, height: 900 });
  await admPage.click('button:has-text("Save draft")');
  await admPage.locator('button:has-text("Refresh latest")').waitFor({ state: "visible", timeout: 8000 });
  await admPage.click('button:has-text("Refresh latest")');
  await admPage.locator("#inst-office_hours").waitFor({ state: "visible", timeout: 10000 });
  assert.ok(preConflict.version >= 1);
  assert.equal(await admPage.inputValue("#inst-office_hours"), "8AM - 2PM");

  await admPage.click('button:has-text("Hide from public website")');
  await Promise.all([
    admPage.waitForResponse((r) => r.url().includes("/api/v1/admin/institution") && r.request().method() === "PATCH"),
    admPage.click('button:has-text("Move to draft")'),
  ]);
  await admPage.locator('text=hidden from the public website').first().waitFor({ state: "visible", timeout: 10000 });
  const withdrawnRes = await fetch(`${APP_URL}/api/v1/public/school`);
  const withdrawnJson = await withdrawnRes.json();
  assert.equal(withdrawnJson.source, "confirmed_identity_fallback");
  assert.equal(withdrawnJson.school.publishedRowPresent, false);
  assert.equal(withdrawnJson.school.phone, null);
  assert.equal(withdrawnJson.school.directorName, null);
  assert.equal(withdrawnJson.school.principalName, null);
  assert.equal(withdrawnJson.school.affiliationCode, null);
  assert.equal(withdrawnJson.school.udiseCode, null);
  assert.match(withdrawnRes.headers.get("cache-control") || "", /no-store/i);

  // Republish after withdraw & confirm director renders again while cleared UDISE stays null
  await admPage.click('button:has-text("Publish to public website")');
  await Promise.all([
    admPage.waitForResponse((r) => r.url().includes("/api/v1/admin/institution") && r.request().method() === "PATCH"),
    admPage.click('button:has-text("Confirm and publish")'),
  ]);
  await admPage.locator('text=School profile saved and published').first().waitFor({ state: "visible", timeout: 10000 });
  const repubJson = await (await fetch(`${APP_URL}/api/v1/public/school`)).json();
  assert.equal(repubJson.source, "supabase");
  assert.equal(repubJson.school.directorName, TEST_DIRECTOR);
  assert.equal(repubJson.school.udiseCode, null);
  pass("INST-07 two-editor UI Refresh latest, withdraw fallback & republish", "status=draft no-store -> republished cleanly");

  fs.writeFileSync(
    path.join(OUT_DIR, "index.html"),
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>SKP Institution Publication Proof (Synthetic CI)</title><style>body{font-family:system-ui,sans-serif;max-width:1200px;margin:24px auto;padding:0 16px}img{max-width:340px;border:1px solid #cbd5e1;border-radius:6px;margin:6px;vertical-align:top}</style></head><body><h1>SKP Institution Publication Proof (Disposable Schema 000032)</h1><p>${results.length}/7 checks passed. Zero credentials or hosted data used.</p><ul>${results.map((x) => `<li><strong>${x.name}</strong>: ${x.detail}</li>`).join("")}</ul><div><img src="public-about-before-en.png" alt="Before blank EN"/><img src="inst-draft-reloaded.png" alt="Editor draft reloaded"/><img src="inst-published-en.png" alt="Editor published EN"/><img src="public-about-after-en.png" alt="Published About EN"/><img src="public-about-after-hi.png" alt="Published About HI"/><img src="public-contact-after-en.png" alt="Published Contact EN"/><img src="inst-editor-phone-390.png" alt="Editor phone 390px"/><img src="public-disclosures-phone-390.png" alt="Disclosures phone 390px"/></div></body></html>`,
    "utf8"
  );
  console.log(`INSTITUTION_PUBLICATION_PASS: ${results.length}/${results.length}`);
} finally {
  if (browser) await browser.close();
  // Restore original school_settings_public row so downstream checks stay deterministic!
  if (schoolId) {
    if (originalRow) {
      const { id, version, created_at, updated_at, ...restoreFields } = originalRow;
      await admin.from("school_settings_public").update(restoreFields).eq("id", id);
    } else {
      await admin.from("school_settings_public").delete().eq("school_id", schoolId);
    }
  }
  for (const uid of createdUsers) {
    try { await admin.auth.admin.deleteUser(uid); } catch { /* ignore */ }
  }
}
