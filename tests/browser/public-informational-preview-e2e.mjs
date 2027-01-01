#!/usr/bin/env node
/**
 * Read-Only Public Informational Website Preview E2E
 * (`tests/browser/public-informational-preview-e2e.mjs`).
 *
 * Strictly loopback-only! Targets a temporary Next.js instance launched with
 * `INFORMATIONAL_PREVIEW_MODE=true` (never enabled on staging/production!).
 *
 * Separates:
 *  - Ordinary visitor browsing (MUST trigger ZERO requests to blocked routes incl. `?_rsc=`,
 *    ZERO 403/5xx, ZERO blocked links, ZERO submission forms, ZERO intakes fetch, ZERO dummy/disproven data)
 *  - Deliberate direct-URL guard probes (all 13 restricted endpoints MUST return 403 noindex private, no-store)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const APP_URL = (process.env.PREVIEW_READONLY_URL || "http://127.0.0.1:3006").replace(/\/$/, "");
const OUT_DIR = process.env.PUBLIC_PREVIEW_DIR || "artifacts/public-preview";

try {
  const h = new URL(APP_URL).hostname;
  if (h !== "127.0.0.1" && h !== "localhost" && h !== "::1") throw new Error("non-loopback");
} catch {
  console.error("SAFETY_ABORT: PREVIEW_READONLY_URL must be loopback.");
  process.exit(1);
}

let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require("/tmp/pw/node_modules/playwright"));
}

const BLOCKED_PREFIXES = [
  "/login", "/signup", "/auth", "/dashboard", "/admin", "/teacher", "/student",
  "/parent", "/staff", "/management", "/cms", "/settings", "/profile",
  "/pay-fees", "/verify-certificate", "/store", "/careers", "/apply-teacher",
];
const FORBIDDEN_STRINGS = [
  "910000000000",
  "support@skp.com",
  "2131950",
  "1031234",
  "2260123",
  "Mrs. Shobha Sharma",
  "Dr. Rajendra Prasad Maurya",
  "Dr. Ravi Kumar",
];

function isBlockedPath(pathname) {
  const clean = pathname.split("?")[0].split("#")[0] || "/";
  return BLOCKED_PREFIXES.some((p) => clean === p || clean.startsWith(`${p}/`));
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const passed = [];
const pass = (name, detail = "") => {
  passed.push({ name, detail });
  console.log(`PASS | ${name}${detail ? ` | ${detail}` : ""}`);
};

const browser = await chromium.launch({ headless: true });
try {
  // ── 1. Ordinary Visitor Browsing (STRICT: request monitoring starts BEFORE first navigation!) ──
  const routes = ["/", "/about", "/academics", "/admission", "/fees", "/notices", "/calendar", "/disclosures", "/gallery", "/contact", "/visit", "/alumni", "/facilities"];
  const blockedTraffic = [];
  const unexpectedHttp = [];
  const blockedHrefsFound = [];
  const intakesFetchDuringPreview = [];

  const ctx1440 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx1440.newPage();

  const attachMonitors = (p, label) => {
    p.on("request", (req) => {
      try {
        const u = new URL(req.url());
        if (u.origin !== APP_URL) return;
        if (isBlockedPath(u.pathname)) {
          blockedTraffic.push(`${label}: ${req.method()} ${u.pathname}${u.search}`);
        }
        if (u.pathname === "/api/v1/admissions/intakes" || u.pathname.includes("visit-slots")) {
          intakesFetchDuringPreview.push(`${label}: ${req.method()} ${u.pathname}${u.search}`);
        }
        if (["/api/v1/me", "/api/v1/bot/handoffs", "/api/v1/public/submissions", "/api/v1/admissions/applications"].includes(u.pathname)) {
          blockedTraffic.push(`${label}: ${req.method()} ${u.pathname}${u.search}`);
        }
      } catch {
        // Ignore non-URL schemes
      }
    });
    p.on("response", (res) => {
      try {
        const u = new URL(res.url());
        if (u.origin !== APP_URL) return;
        if (res.status() === 403 || res.status() >= 500) {
          unexpectedHttp.push(`${label}: ${res.status()} ${u.pathname}${u.search}`);
        }
      } catch {
        // Ignore
      }
    });
  };
  attachMonitors(page, "1440");

  for (const rt of routes) {
    const res = await page.goto(`${APP_URL}${rt}`, { waitUntil: "networkidle", timeout: 25000 });
    assert.ok(res && res.status() < 400, `${rt}: HTTP ${res?.status()}`);
    assert.match(res.headers()["x-robots-tag"] || "", /noindex/i, `${rt}: missing noindex`);
    assert.match(res.headers()["cache-control"] || "", /private,\s*no-store/i, `${rt}: missing private, no-store`);
    await page.locator("main h1").first().waitFor({ state: "visible", timeout: 10000 });

    const rawHtml = await res.text();
    const visibleText = await page.evaluate(() => document.body.innerText);
    for (const bad of FORBIDDEN_STRINGS) {
      assert.equal(rawHtml.includes(bad), false, `${rt}: raw HTML leaked forbidden value ${bad}`);
      assert.equal(visibleText.includes(bad), false, `${rt}: rendered text leaked forbidden value ${bad}`);
    }

    const title = await page.title();
    assert.ok(title && title.trim().length > 0, `${rt}: missing <title>`);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 2, `${rt}@1440 horizontal overflow=${overflow}`);

    const brokenImgs = await page.evaluate(() =>
      Array.from(document.querySelectorAll("img"))
        .filter((img) => img.complete && img.naturalWidth === 0)
        .map((img) => img.getAttribute("src"))
    );
    assert.equal(brokenImgs.length, 0, `${rt}: broken images ${JSON.stringify(brokenImgs)}`);

    const badHrefs = await page.evaluate((prefixes) =>
      Array.from(document.querySelectorAll("a[href]"))
        .map((a) => a.getAttribute("href") || "")
        .filter((h) => h.startsWith("/"))
        .filter((h) => {
          const clean = h.split("?")[0].split("#")[0] || "/";
          return prefixes.some((p) => clean === p || clean.startsWith(`${p}/`));
        }),
      BLOCKED_PREFIXES
    );
    for (const h of badHrefs) blockedHrefsFound.push(`${rt}: ${h}`);

    if (["/admission", "/contact", "/visit", "/alumni"].includes(rt)) {
      const formCount = await page.locator("main form").count();
      assert.equal(formCount, 0, `${rt}: expected zero submission forms in preview mode, found ${formCount}`);
    }

    if (rt === "/admission") {
      assert.match(visibleText, /Online applications are currently unavailable/i);
      await page.screenshot({ path: path.join(OUT_DIR, "admission-ro-1440.png"), fullPage: true });
    }
  }

  // Exercise desktop Explore dropdown (hover/click), keyboard Tab, and EN -> HI transition
  await page.goto(`${APP_URL}/`, { waitUntil: "networkidle", timeout: 25000 });
  await page.locator("main h1").first().waitFor({ state: "visible" });
  const exploreBtn = page.locator('nav button:has-text("Explore")');
  await exploreBtn.hover();
  await exploreBtn.click();
  await page.waitForTimeout(150);
  const menuHrefs = await page.evaluate((prefixes) =>
    Array.from(document.querySelectorAll("nav a[href]"))
      .map((a) => a.getAttribute("href") || "")
      .filter((h) => h.startsWith("/"))
      .filter((h) => {
        const clean = h.split("?")[0].split("#")[0] || "/";
        return prefixes.some((p) => clean === p || clean.startsWith(`${p}/`));
      }),
    BLOCKED_PREFIXES
  );
  assert.equal(menuHrefs.length, 0, `Desktop Explore menu leaked blocked links: ${JSON.stringify(menuHrefs)}`);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  const activeTag = await page.evaluate(() => document.activeElement?.tagName || "");
  assert.ok(activeTag && activeTag !== "BODY", `Expected keyboard Tab focus, got ${activeTag}`);
  await page.screenshot({ path: path.join(OUT_DIR, "home-1440.png"), fullPage: true });

  // EN -> HI check on / and /admission
  await page.click('button[aria-label="Switch language to Hindi"]');
  await page.locator('nav a:has-text("प्रवेश")').first().waitFor({ state: "visible", timeout: 5000 });
  await page.screenshot({ path: path.join(OUT_DIR, "home-hi-1440.png"), fullPage: true });
  await page.goto(`${APP_URL}/admission`, { waitUntil: "networkidle", timeout: 25000 });
  const admHiText = await page.evaluate(() => document.body.innerText);
  assert.match(admHiText, /ऑनलाइन आवेदन फ़िलहाल उपलब्ध नहीं हैं।/, "Expected Hindi unavailable guidance on /admission");
  await page.click('button[aria-label="Switch language to English"]');
  await page.locator('nav a:has-text("Admissions")').first().waitFor({ state: "visible", timeout: 5000 });
  await ctx1440.close();

  assert.equal(blockedTraffic.length, 0, `Unexpected requests to blocked routes during normal browsing: ${JSON.stringify(blockedTraffic)}`);
  assert.equal(unexpectedHttp.length, 0, `Unexpected 403/5xx during normal browsing: ${JSON.stringify(unexpectedHttp)}`);
  assert.equal(blockedHrefsFound.length, 0, `Blocked hrefs rendered in preview DOM: ${JSON.stringify(blockedHrefsFound)}`);
  assert.equal(intakesFetchDuringPreview.length, 0, `Preview initialized disabled intake/slot fetch: ${JSON.stringify(intakesFetchDuringPreview)}`);
  pass("PUB-RO-01 13 public routes + zero blocked traffic/links/forms/fetches + EN/HI", "0 blocked RSC/prefetch reqs, 0 403/5xx, 0 dummy/disproven data");

  // ── 2. Responsive (320/390/768 + 200% zoom), mobile menu, and ChatWidget read-only ──
  for (const [w, h, shot, rt] of [
    [320, 640, "home-320.png", "/"],
    [390, 844, "home-390.png", "/"],
    [768, 1024, "disclosures-768.png", "/disclosures"],
    [720, 450, "zoom200-admission.png", "/admission"],
  ]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w === 720 ? 2 : 1 });
    const p = await ctx.newPage();
    attachMonitors(p, `${w}x${h}`);
    await p.goto(`${APP_URL}${rt}`, { waitUntil: "networkidle", timeout: 25000 });
    await p.locator("main h1").first().waitFor({ state: "visible" });
    const ov = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(ov <= 4, `${rt}@${w}x${h} overflow=${ov}`);
    if (w === 390) {
      // Open mobile menu and verify zero Sign In / Careers / Store links
      await p.click('button[aria-label="Open menu"]');
      await p.waitForTimeout(150);
      const mobBad = await p.evaluate((prefixes) =>
        Array.from(document.querySelectorAll("nav a[href]"))
          .map((a) => a.getAttribute("href") || "")
          .filter((hr) => hr.startsWith("/"))
          .filter((hr) => prefixes.some((pr) => hr.split("?")[0] === pr || hr.split("?")[0].startsWith(`${pr}/`))),
        BLOCKED_PREFIXES
      );
      assert.equal(mobBad.length, 0, `Mobile menu leaked blocked links: ${JSON.stringify(mobBad)}`);
      await p.click('button[aria-label="Close menu"]');

      // Exercise deterministic assistant UI (no handoff form, zero blocked action links)
      await p.click('button[aria-label="Open chat"]');
      await p.locator('div[role="dialog"][aria-label="SKP School Assistant"]').waitFor({ state: "visible" });
      await p.fill('input[aria-label="Type your question"]', "school address");
      await p.click('button[aria-label="Send message"]');
      await p.locator('text=/Manihari/i').first().waitFor({ state: "visible", timeout: 10000 });
      await p.fill('input[aria-label="Type your question"]', "talk to office");
      await p.click('button[aria-label="Send message"]');
      await p.waitForTimeout(500);
      const handoffCount = await p.locator('button:has-text("Request office follow-up")').count();
      assert.equal(handoffCount, 0, "Preview assistant must NOT render office handoff button");
      await p.screenshot({ path: path.join(OUT_DIR, "chat-ro-390.png") });
    }
    if (w !== 390 || rt === "/") {
      await p.screenshot({ path: path.join(OUT_DIR, shot), fullPage: true });
    }
    await ctx.close();
  }
  assert.equal(blockedTraffic.length, 0, `Mobile/responsive blocked traffic: ${JSON.stringify(blockedTraffic)}`);
  assert.equal(unexpectedHttp.length, 0, `Mobile/responsive unexpected HTTP: ${JSON.stringify(unexpectedHttp)}`);
  pass("PUB-RO-02 responsive 320/390/768 + 200% zoom + mobile menu + read-only assistant UI", "overflow <= 4px, 0 blocked links/requests, 0 handoff UI");

  // ── 3. Deliberate Direct-Access Guard Probes (strictly separated from normal browsing!) ──
  for (const [label, method, route, body] of [
    ["blocked login HTML", "GET", "/login"],
    ["blocked admin HTML", "GET", "/admin"],
    ["blocked hr HTML", "GET", "/staff/hr"],
    ["blocked pay-fees HTML", "GET", "/pay-fees"],
    ["blocked store HTML", "GET", "/store"],
    ["blocked careers HTML", "GET", "/careers"],
    ["blocked verify-cert HTML", "GET", "/verify-certificate"],
    ["blocked handoff POST", "POST", "/api/v1/bot/handoffs", { summary: "test" }],
    ["blocked admission POST", "POST", "/api/v1/admissions/applications", {}],
    ["blocked resume POST", "POST", "/api/v1/public/job-resume", {}],
    ["blocked auth login POST", "POST", "/api/v1/auth/login", {}],
    ["blocked me GET", "GET", "/api/v1/me"],
    ["blocked admin overview GET", "GET", "/api/v1/admin/overview"],
  ]) {
    const res = await fetch(`${APP_URL}${route}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      redirect: "manual",
    });
    assert.equal(res.status, 403, `${label}: expected 403, got ${res.status}`);
    assert.match(res.headers.get("x-robots-tag") || "", /noindex/i, `${label}: missing noindex`);
    assert.match(res.headers.get("cache-control") || "", /private,\s*no-store/i, `${label}: missing private, no-store`);
    if (route.startsWith("/api/")) {
      const j = await res.json();
      assert.equal(j.code, "INFORMATIONAL_PREVIEW_READ_ONLY");
    }
  }
  pass("PUB-RO-03 direct-access 403 guards", "13/13 private & mutating endpoints returned 403 noindex private, no-store");

  // ── 4. Bot API read-only check (no handoffSuggested, no blocked actionLink) ──
  const botAddr = await (await fetch(`${APP_URL}/api/v1/bot/respond`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "school address", locale: "en" }),
  })).json();
  assert.equal(botAddr.success, true);
  assert.match(botAddr.reply || "", /Manihari/i);
  assert.equal(botAddr.handoffSuggested, false);

  const botLogin = await (await fetch(`${APP_URL}/api/v1/bot/respond`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "login portal password", locale: "en" }),
  })).json();
  assert.equal(botLogin.success, true);
  assert.equal(botLogin.handoffSuggested, false);
  if (botLogin.actionLink) {
    assert.equal(isBlockedPath(new URL(botLogin.actionLink, APP_URL).pathname), false, `Bot returned blocked actionLink: ${botLogin.actionLink}`);
  }
  pass("PUB-RO-04 deterministic assistant API read-only", "Manihari reply ok, handoffSuggested=false, 0 blocked actionLinks");

  // ── 5. Sitemap, robots, manifest, and missing page 404 ──
  const [sm, rb, nf, mf] = await Promise.all([
    fetch(`${APP_URL}/sitemap.xml`),
    fetch(`${APP_URL}/robots.txt`),
    fetch(`${APP_URL}/this-page-does-not-exist-preview`),
    fetch(`${APP_URL}/manifest.webmanifest?v=3`),
  ]);
  assert.equal(sm.status, 200);
  const smTxt = await sm.text();
  assert.equal(smTxt.includes("/careers"), false, "Preview sitemap must omit /careers");
  assert.equal(smTxt.includes("/store"), false, "Preview sitemap must omit /store");
  assert.equal(rb.status, 200);
  const rbTxt = await rb.text();
  assert.match(rbTxt, /Disallow:\s*\//i, "Preview robots.txt must Disallow: /");
  assert.equal(nf.status, 404);
  assert.equal(mf.status, 200);
  pass("PUB-RO-05 sitemap/robots/manifest/404", "sitemap omits blocked routes, robots Disallow /, manifest=200, missing=404");

  // Capture blocked /login notice screenshot separately
  const ctxBlk = await browser.newContext({ viewport: { width: 390, height: 640 } });
  const pb = await ctxBlk.newPage();
  const rb2 = await pb.goto(`${APP_URL}/login`, { waitUntil: "domcontentloaded" });
  assert.equal(rb2?.status(), 403);
  await pb.screenshot({ path: path.join(OUT_DIR, "readonly-blocked-login.png") });
  await ctxBlk.close();

  const summary = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>SKP Read-Only Preview Packet (Updated)</title><style>body{font-family:system-ui,sans-serif;max-width:1200px;margin:24px auto;padding:0 16px}img{max-width:300px;border:1px solid #cbd5e1;border-radius:6px;margin:6px;vertical-align:top}</style></head><body><h1>SKP Read-Only Informational Website Preview (Synthetic CI Only)</h1><p>Opt-in <code>INFORMATIONAL_PREVIEW_MODE=true</code> (strictly OFF on staging &amp; production). Zero blocked RSC/prefetch requests during normal browsing. ${passed.length}/5 check groups passed.</p><ul>${passed.map((x) => `<li><strong>${x.name}</strong>: ${x.detail}</li>`).join("")}</ul><div><img src="home-1440.png" alt="Home 1440 EN"/><img src="home-hi-1440.png" alt="Home 1440 HI"/><img src="admission-ro-1440.png" alt="Admission read-only"/><img src="home-390.png" alt="Home 390"/><img src="home-320.png" alt="Home 320"/><img src="disclosures-768.png" alt="Disclosures 768"/><img src="zoom200-admission.png" alt="Zoom 200 admission"/><img src="chat-ro-390.png" alt="Read-only assistant 390"/><img src="readonly-blocked-login.png" alt="Blocked login 403"/></div></body></html>`;
  fs.writeFileSync(path.join(OUT_DIR, "index.html"), summary, "utf8");
  console.log(`PUBLIC_INFO_PREVIEW_PASS: ${passed.length}/${passed.length}`);
} finally {
  await browser.close();
}
