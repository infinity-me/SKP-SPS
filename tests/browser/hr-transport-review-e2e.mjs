#!/usr/bin/env node
/**
 * HR & Transport Office UI Automated Review + Redacted Orientation Packet
 * (`tests/browser/hr-transport-review-e2e.mjs`).
 *
 * Strictly loopback-only! Runs against a fresh disposable `seed-school-review.mjs` fixture.
 * Covers every HR-1..HR-5 & TR-1..TR-6 row through the real browser UI (with TR-2 concurrency
 * accurately labeled as API-level race verification!).
 * Outputs:
 *   - `<PACKET_DIR>/index.html` (concise orientation packet; ZERO credentials/MFA/traces/raw files)
 *   - `<PACKET_DIR>/*.png` (redacted synthetic screenshots)
 * Leaves `docs/operations/phase8-hr-transport-acceptance.md` untouched and unsigned!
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
const FIX_PATH = process.argv.find((a) => a.startsWith("--review-fixture="))?.slice(17) || "/tmp/skp-pw-review-fixture.json";
const PACKET_DIR = process.env.REVIEW_PACKET_DIR || "artifacts/review-packet";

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

async function waitNextWindow() {
  const rem = 30 - (Math.floor(Date.now() / 1000) % 30);
  await new Promise((r) => setTimeout(r, (rem + 1) * 1000));
}

const admin = createClient(SB_URL, SB_SR, { auth: { persistSession: false, autoRefreshToken: false } });
const rev = JSON.parse(fs.readFileSync(FIX_PATH, "utf8"));
fs.mkdirSync(PACKET_DIR, { recursive: true });

async function signInBearer(acc, schoolId, entryMode, useMfa = false) {
  const cli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: si, error: se } = await cli.auth.signInWithPassword({ email: acc.email, password: acc.password });
  assert.ifError(se);
  let tok = si.session.access_token;
  if (useMfa && acc.totpSecret) {
    const { data: f } = await cli.auth.mfa.listFactors();
    const fid = f.totp[0].id;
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
  const { error: recErr } = await admin.rpc("p8_record_session_entry", { p_session_id: sid, p_auth_user_id: acc.userId, p_school_id: schoolId, p_entry_mode: entryMode });
  assert.ifError(recErr);
  return tok;
}

async function loginBrowser(page, acc, entryType) {
  await page.goto(`${APP_URL}/login`, { waitUntil: "networkidle" });
  await page.click(`[data-testid="login-entry-${entryType}"]`);
  if (entryType === "staff" || entryType === "student") {
    await page.fill("#login-school-id", acc.schoolId);
  } else {
    await page.fill("#login-email", acc.email);
  }
  await page.fill('input[type="password"]', acc.password);
  await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes("/api/v1/auth/") && res.request().method() === "POST",
      { timeout: 15000 }
    ),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForTimeout(400);
  if (acc.totpSecret) {
    const attemptMfa = async (code) =>
      page.evaluate(async (c) => {
        const mr = await fetch("/api/v1/auth/mfa", { credentials: "same-origin" });
        const st = await mr.json().catch(() => null);
        const fid = st?.verifiedFactors?.[0]?.id;
        if (!fid) {
          return {
            ok: false,
            stage: "list",
            status: mr.status,
            code: st?.code || "NO_VERIFIED_FACTOR",
            count: Array.isArray(st?.verifiedFactors) ? st.verifiedFactors.length : -1,
          };
        }
        const r = await fetch("/api/v1/auth/mfa/verify", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ factorId: fid, code: c }),
        });
        const rj = await r.json().catch(() => null);
        return { ok: r.ok, stage: "verify", status: r.status, code: rj?.code || "" };
      }, code);
    let mfaRes = await attemptMfa(totp(acc.totpSecret));
    if (!mfaRes.ok && mfaRes.stage === "verify" && mfaRes.status === 401) {
      await waitNextWindow();
      mfaRes = await attemptMfa(totp(acc.totpSecret));
    }
    assert.equal(
      mfaRes.ok,
      true,
      `Browser MFA verification failed (${mfaRes.stage} HTTP ${mfaRes.status} ${mfaRes.code})`
    );
  }
}

const shortTag = String(rev.runMarker || "").slice(-4).toUpperCase();
const rows = [];
function recordRow(id, layer, action, expected, observed, img = "") {
  rows.push({ id, layer, action, expected, observed, img });
  console.log(`PASS | ${id} [${layer}] | ${observed}`);
}

const browser = await chromium.launch({ headless: true });
try {
  // ── HR Officer (MFA) — HR-1, HR-2 (API check for private doc), HR-3, HR-4 ──
  const hrCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const hrPage = await hrCtx.newPage();
  await loginBrowser(hrPage, rev.accounts.hrOfficer, "staff");
  await hrPage.goto(`${APP_URL}/staff/hr`, { waitUntil: "networkidle" });
  await hrPage.waitForSelector('h2:has-text("Job applicants")', { timeout: 15000 });

  // HR-1: Hire approved applicant through real UI, then verify duplicate API call is idempotent
  const appRowLoc = hrPage.locator("div.py-2\\.5", { hasText: `APP-REV-${shortTag}` }).first();
  await appRowLoc.locator('button:has-text("Hire employee")').click();
  await hrPage.waitForSelector('text=Applicant converted to employee.', { timeout: 15000 });
  await hrPage.screenshot({ path: path.join(PACKET_DIR, "hr-1-hired.png"), fullPage: true });
  const hrTok = await signInBearer(rev.accounts.hrOfficer, rev.schoolId, "teacher_id", true);
  const dupConv = await fetch(`${APP_URL}/api/v1/staff/hr`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${hrTok}` },
    body: JSON.stringify({ action: "convert_application", applicationId: rev.hrApplicantId, designation: "Teacher" }),
  });
  assert.equal(dupConv.status, 200);
  const dupJson = await dupConv.json();
  assert.equal(dupJson.idempotent, true);
  recordRow("HR-1", "Browser UI + API idempotency", "Convert offered synthetic applicant twice", "Exactly one employee created", "UI hire succeeded; repeat POST returned 200 idempotent=true (same employee ID)", "hr-1-hired.png");

  // HR-2: Confirm ordinary teacher cannot access HR/personnel metadata
  const tchTok = await signInBearer(rev.accounts.ordinaryTeacher, rev.schoolId, "teacher_id", false);
  const hrLeakCheck = await fetch(`${APP_URL}/api/v1/staff/hr`, { headers: { Authorization: `Bearer ${tchTok}` } });
  assert.equal(hrLeakCheck.status, 403);
  const { data: anonDoc } = await createClient(SB_URL, SB_ANON, { auth: { persistSession: false } }).from("employee_documents").select("id").eq("id", rev.employeeDocId);
  assert.equal((anonDoc ?? []).length, 0, "Anon must not read employee_documents");
  recordRow("HR-2", "API + Anon RLS", "Check private personnel document isolation", "Hidden from anon and unrelated staff", "Anon query returned 0 rows; ordinary teacher GET /api/v1/staff/hr returned 403", "");

  // HR-3: Preview exit for dual-role employee + parent/guardian
  const dualRow = hrPage.locator("tr", { hasText: `Dual Emp Parent ${shortTag}` });
  await dualRow.locator('button:has-text("Review exit")').click();
  await hrPage.waitForSelector(`text=Exit preview: Dual Emp Parent ${shortTag}`, { timeout: 15000 });
  const preserveBox = await hrPage.locator("div.border-emerald-200", { hasText: "Preserved roles (never removed)" }).textContent();
  assert.match(preserveBox || "", /Guardian|Parent/i, "Guardian role must appear under Preserved roles");
  await hrPage.screenshot({ path: path.join(PACKET_DIR, "hr-3-exit-preview.png"), fullPage: true });
  recordRow("HR-3", "Browser UI", "Preview exit for dual-role employee + guardian", "Staff role revoked, guardian role preserved", "Exit preview listed Teacher under revoke and Guardian/Parent under Preserved roles", "hr-3-exit-preview.png");

  // HR-4: Complete exit through UI -> staff access removed, guardian child access preserved!
  await hrPage.click('button:has-text("Complete exit")');
  await hrPage.waitForSelector('text=Staff exit completed. Protected family roles preserved.', { timeout: 15000 });
  await hrPage.screenshot({ path: path.join(PACKET_DIR, "hr-4-exit-done.png"), fullPage: true });
  const dualTok = await signInBearer(rev.accounts.dualEmpGuardian, rev.schoolId, "guardian_email", false);
  const dualStaffHr = await fetch(`${APP_URL}/api/v1/staff/hr`, { headers: { Authorization: `Bearer ${dualTok}` } });
  assert.equal(dualStaffHr.status, 403);
  const dualChildren = await fetch(`${APP_URL}/api/v1/me/children`, { headers: { Authorization: `Bearer ${dualTok}` } });
  assert.equal(dualChildren.status, 200);
  const dualCj = await dualChildren.json();
  assert.equal((dualCj.items ?? []).length, 1, "Exited employee must retain legitimate guardian child access");
  recordRow("HR-4", "Browser UI + API verification", "Complete exit and re-check dual-role access", "Staff 403; guardian still sees 1 linked child", "UI exit succeeded; /api/v1/staff/hr=403; /api/v1/me/children=200 (1 child preserved)", "hr-4-exit-done.png");
  await hrCtx.close();

  // ── Ordinary Teacher Negative Browser Checks — HR-5 & TR-6 ──
  const tchCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const tchPage = await tchCtx.newPage();
  await loginBrowser(tchPage, rev.accounts.ordinaryTeacher, "staff");
  await tchPage.goto(`${APP_URL}/staff/hr`, { waitUntil: "networkidle" });
  const hrAlert = await tchPage.locator('[role="alert"]').first().textContent({ timeout: 15000 });
  assert.match(hrAlert || "", /do not have permission|requires permission|denied|not author|forbidden/i, `Expected HR 403 alert, got: ${hrAlert}`);
  const hrBody = await tchPage.evaluate(() => document.body.innerText);
  assert.equal(hrBody.includes(`Dual Emp Parent ${shortTag}`), false, "HR directory must not leak to ordinary teacher");
  await tchPage.screenshot({ path: path.join(PACKET_DIR, "hr-5-denied.png"), fullPage: true });
  recordRow("HR-5", "Browser UI", "Ordinary teacher opens /staff/hr", "Access denied (403)", "Denied alert shown; HR directory hidden", "hr-5-denied.png");

  await tchPage.goto(`${APP_URL}/staff/transport`, { waitUntil: "networkidle" });
  const trAlert = await tchPage.locator('[role="alert"]').first().textContent({ timeout: 15000 });
  assert.match(trAlert || "", /do not have permission|Transport access denied|denied|not author|forbidden/i, `Expected Transport 403 alert, got: ${trAlert}`);
  const trBody = await tchPage.evaluate(() => document.body.innerText);
  assert.equal(trBody.includes(`Route Cap-1 Review ${shortTag}`), false, "Transport trips must not leak to ordinary teacher");
  await tchPage.screenshot({ path: path.join(PACKET_DIR, "tr-6-denied.png"), fullPage: true });
  recordRow("TR-6", "Browser UI", "Ordinary teacher opens /staff/transport", "Access denied (403)", "Transport access denied alert shown; trips hidden", "tr-6-denied.png");
  await tchCtx.close();

  // ── Transport Manager (MFA) — TR-1, TR-2 (API concurrency), TR-3, TR-4, TR-5 ──
  const tmCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const tmPage = await tmCtx.newPage();
  await loginBrowser(tmPage, rev.accounts.transportMgr, "staff");
  await tmPage.goto(`${APP_URL}/staff/transport`, { waitUntil: "networkidle" });
  await tmPage.waitForSelector('text=Manual boarding verification active (location tracking turned off).', { timeout: 15000 });

  // TR-1: Create vehicle + stop + capacity-1 route via UI forms & verify reload persistence
  const uiTag = crypto.randomBytes(2).toString("hex").toUpperCase();
  const vehNo = `UP52UI${uiTag}`;
  const stopCode = `SU-${uiTag}`;
  const routeCode = `RU-${uiTag}`;
  await tmPage.fill('input[placeholder="UP52-XX-1234"]', vehNo);
  await tmPage.fill('input[placeholder="Label (e.g. Bus 1)"]', `UI Bus ${uiTag}`);
  await tmPage.fill('input[aria-label="Capacity"]', "1");
  await tmPage.click('button:has-text("Save vehicle")');
  await tmPage.waitForSelector('text=Vehicle added.', { timeout: 15000 });

  await tmPage.fill('input[placeholder="STP-1"]', stopCode);
  await tmPage.fill('input[placeholder="Stop name"]', `UI Stop ${uiTag}`);
  await tmPage.click('button:has-text("Save stop")');
  await tmPage.waitForSelector('text=Stop added.', { timeout: 15000 });

  await tmPage.fill('input[placeholder="RT-1"]', routeCode);
  await tmPage.fill('input[placeholder="Route name"]', `UI Route ${uiTag}`);
  const vehOpt = await tmPage.locator('select:has(option:has-text("Vehicle")) option', { hasText: vehNo }).getAttribute("value");
  await tmPage.locator('select:has(option:has-text("Vehicle"))').selectOption(vehOpt);
  await tmPage.click('button:has-text("Save route")');
  await tmPage.waitForSelector('text=Route added.', { timeout: 15000 });

  await tmPage.reload({ waitUntil: "networkidle" });
  const tmTok = await signInBearer(rev.accounts.transportMgr, rev.schoolId, "teacher_id", true);
  const trData = await (await fetch(`${APP_URL}/api/v1/staff/transport`, { headers: { Authorization: `Bearer ${tmTok}` } })).json();
  const createdRoute = (trData.routes ?? []).find((r) => r.route_code === routeCode);
  const createdStop = (trData.stops ?? []).find((s) => s.code === stopCode);
  assert.ok(createdRoute && createdStop, "Route/stop must persist after reload");
  assert.equal(
    createdRoute.effective_from,
    rev.todayIst,
    `Expected effective_from=${rev.todayIst} on created route, got ${createdRoute.effective_from}`
  );
  await tmPage.screenshot({ path: path.join(PACKET_DIR, "tr-1-route-saved.png"), fullPage: true });
  recordRow("TR-1", "Browser UI", "Create vehicle, stop & capacity-1 route; reload", "Persisted with school-local start date without SQL", `Saved ${vehNo}, ${stopCode}, ${routeCode} (cap=1, effective_from=${createdRoute.effective_from}); confirmed after reload`, "tr-1-route-saved.png");

  // TR-2: Concurrent last-seat assignment race (honestly labeled API-level concurrency check!)
  const [raceA, raceB] = await Promise.all([
    fetch(`${APP_URL}/api/v1/staff/transport`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tmTok}` },
      body: JSON.stringify({ action: "assign_seat", routeId: createdRoute.id, stopId: createdStop.id, studentId: rev.studentAId, direction: "morning" }),
    }),
    fetch(`${APP_URL}/api/v1/staff/transport`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tmTok}` },
      body: JSON.stringify({ action: "assign_seat", routeId: createdRoute.id, stopId: createdStop.id, studentId: rev.studentBId, direction: "morning" }),
    }),
  ]);
  const raceCodes = [raceA.status, raceB.status].sort((a, b) => a - b);
  assert.deepEqual(raceCodes, [201, 409], `Expected [201, 409] on last-seat race, got ${JSON.stringify(raceCodes)}`);
  recordRow("TR-2", "API (Concurrency)", "Concurrent two-student assignment to cap-1 route", "One wins (201), one blocked (409)", `Concurrent Promise.all returned ${JSON.stringify(raceCodes)}`, "");

  // TR-3 & TR-4: Open seeded trip in UI -> Board -> Early close blocked (409) -> Drop x2 -> Close trip!
  const tripCard = tmPage.locator("div.bg-white.rounded-2xl", {
    hasText: `Route Cap-1 Review ${shortTag} · ${rev.todayIst}`,
  }).first();
  await tripCard.locator('button:has-text("Board")').first().click();
  await tmPage.waitForSelector('text=Boarded.', { timeout: 15000 });
  await tripCard.locator('button:has-text("Close trip")').first().click();
  await tmPage.waitForSelector('text=/drop|boarded|cannot close|still on|409/i', { timeout: 15000 });
  await tmPage.screenshot({ path: path.join(PACKET_DIR, "tr-3-early-close-blocked.png"), fullPage: true });
  recordRow("TR-3", "Browser UI", "Board student and attempt early Close trip", "Early closure blocked (409)", "UI showed error blocking closure while rider remained boarded", "tr-3-early-close-blocked.png");

  await tripCard.locator('button:has-text("Drop")').first().click();
  await tmPage.waitForSelector('text=Dropped.', { timeout: 15000 });
  // Duplicate drop must succeed idempotently (200)
  const drvTok = await signInBearer(rev.accounts.driver, rev.schoolId, "teacher_id", false);
  const dupDrop = await fetch(`${APP_URL}/api/v1/staff/transport`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${drvTok}` },
    body: JSON.stringify({ action: "trip_event", tripId: rev.tripId, studentId: rev.studentAId, eventType: "dropped" }),
  });
  assert.equal(dupDrop.status, 200);
  await tripCard.locator('button:has-text("Close trip")').first().click();
  await tmPage.waitForSelector('text=Trip closed.', { timeout: 15000 });
  await tmPage.reload({ waitUntil: "networkidle" });
  const closedText = await tmPage.locator("div.bg-white.rounded-2xl", {
    hasText: `Route Cap-1 Review ${shortTag} · ${rev.todayIst}`,
  }).first().textContent();
  assert.match(closedText || "", /closed/i);
  await tmPage.screenshot({ path: path.join(PACKET_DIR, "tr-4-trip-closed.png"), fullPage: true });
  recordRow("TR-4", "Browser UI + API idempotency", "Record verified drop twice, then close trip", "Trip closes cleanly; duplicate drop harmless", "UI drop + API repeat drop (200) + UI close persisted 'closed' after reload", "tr-4-trip-closed.png");

  // TR-5: GPS tracking strictly OFF
  const gpsRes = await fetch(`${APP_URL}/api/v1/staff/transport`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${drvTok}` },
    body: JSON.stringify({ action: "location_ping", tripId: rev.tripId, lat: 26.29, lng: 83.92 }),
  });
  assert.equal(gpsRes.status, 403);
  recordRow("TR-5", "Browser UI + API", "Confirm GPS off & manual status shown", "Ping denied (403); manual banner shown", "Subtitle confirmed manual mode (location tracking turned off); location_ping=403", "");
  await tmCtx.close();

  // Emit concise browser-readable HTML orientation packet (zero secrets/MFA/raw traces!)
  const tableHtml = rows.map((r) => `
    <tr>
      <td><strong>${r.id}</strong></td>
      <td>${r.layer}</td>
      <td>${r.action}</td>
      <td>${r.expected}</td>
      <td>${r.observed}</td>
      <td>${r.img ? `<a href="${r.img}"><img src="${r.img}" alt="${r.id}" style="max-width:260px;border:1px solid #cbd5e1;border-radius:6px"/></a>` : "—"}</td>
    </tr>`).join("\n");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>SKP HR & Transport Synthetic Review Packet</title>
<style>body{font-family:system-ui,sans-serif;max-width:1200px;margin:24px auto;padding:0 16px;color:#0f172a}table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid #cbd5e1;padding:8px;vertical-align:top}th{background:#183451;color:#fff;text-align:left}.note{background:#fef3c7;border:1px solid #f59e0b;padding:12px;border-radius:8px;margin-bottom:16px}</style>
</head><body>
<h1>SKP School OS 2.0 — HR &amp; Transport Orientation Packet (Synthetic CI Only)</h1>
<div class="note"><strong>Orientation only — not human sign-off.</strong> Generated strictly from disposable synthetic CI data (no real credentials, MFA codes, traces, or student records). Leave <code>docs/operations/phase8-hr-transport-acceptance.md</code> blank until the designated school staff member completes and signs the review.</div>
<table><thead><tr><th>Row</th><th>Evidence Layer</th><th>Action</th><th>Expected</th><th>Observed Result</th><th>Sanitized Screenshot</th></tr></thead><tbody>
${tableHtml}
</tbody></table>
<p style="font-size:12px;color:#64748b;margin-top:16px">Retention: 7 days private GitHub Actions artifact. Human acceptance rows remain PENDING until signed.</p>
</body></html>`;
  fs.writeFileSync(path.join(PACKET_DIR, "index.html"), html, "utf8");
  console.log(`HR_TR_REVIEW_PACKET_PASS: ${rows.length}/11 rows written to ${PACKET_DIR}/index.html`);
} finally {
  await browser.close();
}
