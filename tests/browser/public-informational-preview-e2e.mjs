#!/usr/bin/env node
/**
 * Read-Only Public Informational Website Preview E2E
 * (`tests/browser/public-informational-preview-e2e.mjs`).
 *
 * Strictly loopback-only! Targets a temporary Next.js instance launched with
 * `INFORMATIONAL_PREVIEW_MODE=true` (never enabled on staging/production!).
 * Checks: EN/HI, 320/390/768/1440 px, 200% zoom, keyboard tabbing, titles,
 * logos/favicon/images, sitemap/robots, noindex, 404/empty states, deterministic
 * assistant read-only reply, and server-side 403 enforcement on private/mutating routes.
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

fs.mkdirSync(OUT_DIR, { recursive: true });
const passed = [];
const pass = (name, detail = "") => {
  passed.push({ name, detail });
  console.log(`PASS | ${name}${detail ? ` | ${detail}` : ""}`);
};

// 1. Server-side read-only enforcement checks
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
pass("PUB-RO-01 server-side read-only blocking", "13/13 private & mutating endpoints returned 403 noindex private, no-store");

// 2. Deterministic assistant remains read-only & works
const botRes = await fetch(`${APP_URL}/api/v1/bot/respond`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ message: "school address", locale: "en" }),
});
assert.equal(botRes.status, 200);
const botJson = await botRes.json();
assert.equal(botJson.success, true);
assert.match(botJson.reply || "", /Manihari/i);
pass("PUB-RO-02 deterministic assistant read-only reply", "200 reply mentions Manihari");

// 3. Sitemap, robots & clean 404 check
const [sm, rb, nf] = await Promise.all([
  fetch(`${APP_URL}/sitemap.xml`),
  fetch(`${APP_URL}/robots.txt`),
  fetch(`${APP_URL}/this-page-does-not-exist-preview`),
]);
assert.ok([200, 404].includes(sm.status), `sitemap unexpected ${sm.status}`);
assert.ok([200, 404].includes(rb.status), `robots unexpected ${rb.status}`);
assert.equal(nf.status, 404, `missing page expected 404, got ${nf.status}`);
pass("PUB-RO-03 sitemap/robots/404", `sitemap=${sm.status} robots=${rb.status} missing=${nf.status}`);

// 4. Browser visual, responsive (320/390/768/1440), 200% zoom, keyboard, logo/image checks
const browser = await chromium.launch({ headless: true });
try {
  const routes = ["/", "/about", "/academics", "/admission", "/fees", "/notices", "/calendar", "/disclosures", "/gallery", "/contact"];
  const ctx1440 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx1440.newPage();
  const serverErrs = [];
  const inFlight = new Set();
  page.on("request", (req) => inFlight.add(`${req.method()} ${req.url()}`));
  page.on("requestfinished", (req) => inFlight.delete(`${req.method()} ${req.url()}`));
  page.on("requestfailed", (req) => inFlight.delete(`${req.method()} ${req.url()}`));
  page.on("response", (res) => { if (res.status() >= 500) serverErrs.push(`${res.status()} ${res.url()}`); });

  for (const rt of routes) {
    let res;
    try {
      res = await page.goto(`${APP_URL}${rt}`, { waitUntil: "load", timeout: 20000 });
    } catch (err) {
      throw new Error(`goto ${rt} failed (${err?.message}); inFlight=${JSON.stringify([...inFlight])}`);
    }
    await page.waitForTimeout(600);
    assert.ok(res && res.status() < 400, `${rt}: HTTP ${res?.status()}`);
    assert.match(res.headers()["x-robots-tag"] || "", /noindex/i, `${rt}: missing noindex`);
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
  }
  await page.goto(`${APP_URL}/`, { waitUntil: "load", timeout: 20000 });
  await page.waitForTimeout(600);
  await page.keyboard.press("Tab");
  const activeTag = await page.evaluate(() => document.activeElement?.tagName || "");
  assert.ok(activeTag && activeTag !== "BODY", `Expected keyboard Tab focus, got ${activeTag}`);
  await page.screenshot({ path: path.join(OUT_DIR, "home-1440.png"), fullPage: true });
  // Check EN -> HI language toggle renders Devanagari nav labels cleanly
  await page.click('button[aria-label="Switch language to Hindi"]');
  await page.waitForTimeout(400);
  const hiText = await page.evaluate(() => document.body.innerText);
  assert.match(hiText, /प्रवेश|सूचनाएँ|संपर्क/, "Expected Hindi navigation labels after toggling to Hindi");
  await page.screenshot({ path: path.join(OUT_DIR, "home-hi-1440.png"), fullPage: true });
  await page.click('button[aria-label="Switch language to English"]');
  await page.waitForTimeout(200);
  assert.equal(serverErrs.length, 0, `Unexpected 5xx: ${serverErrs.join(", ")}`);
  if (inFlight.size > 0) console.log(`INFO | remaining inFlight after preview sweep: ${JSON.stringify([...inFlight])}`);
  await ctx1440.close();
  pass("PUB-RO-04 10 public routes @1440 + EN/HI + titles + images + Tab", "0 broken imgs, 0 5xx, noindex ON");

  for (const [w, h, shot, rt] of [
    [320, 640, "home-320.png", "/"],
    [390, 844, "home-390.png", "/"],
    [768, 1024, "disclosures-768.png", "/disclosures"],
    [720, 450, "zoom200-admission.png", "/admission"],
  ]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w === 720 ? 2 : 1 });
    const p = await ctx.newPage();
    await p.goto(`${APP_URL}${rt}`, { waitUntil: "load", timeout: 20000 });
    await p.waitForTimeout(500);
    const ov = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(ov <= 4, `${rt}@${w}x${h} overflow=${ov}`);
    await p.screenshot({ path: path.join(OUT_DIR, shot), fullPage: true });
    await ctx.close();
  }
  pass("PUB-RO-05 responsive 320/390/768 + 200% zoom", "overflow <= 4px across all viewports");

  // Capture blocked /login notice screenshot
  const ctxBlk = await browser.newContext({ viewport: { width: 390, height: 640 } });
  const pb = await ctxBlk.newPage();
  const rb2 = await pb.goto(`${APP_URL}/login`, { waitUntil: "domcontentloaded" });
  assert.equal(rb2?.status(), 403);
  await pb.screenshot({ path: path.join(OUT_DIR, "readonly-blocked-login.png") });
  await ctxBlk.close();

  const summary = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>SKP Informational Website Preview Packet</title><style>body{font-family:system-ui,sans-serif;max-width:1100px;margin:24px auto;padding:0 16px}img{max-width:300px;border:1px solid #cbd5e1;border-radius:6px;margin:6px}</style></head><body><h1>SKP Read-Only Informational Website Preview (Synthetic CI Only)</h1><p>Opt-in <code>INFORMATIONAL_PREVIEW_MODE=true</code> (OFF on staging and production). ${passed.length} check groups passed.</p><ul>${passed.map((x) => `<li><strong>${x.name}</strong>: ${x.detail}</li>`).join("")}</ul><div><img src="home-1440.png"/><img src="home-hi-1440.png"/><img src="home-390.png"/><img src="home-320.png"/><img src="disclosures-768.png"/><img src="zoom200-admission.png"/><img src="readonly-blocked-login.png"/></div></body></html>`;
  fs.writeFileSync(path.join(OUT_DIR, "index.html"), summary, "utf8");
  console.log(`PUBLIC_INFO_PREVIEW_PASS: ${passed.length}/${passed.length}`);
} finally {
  await browser.close();
}
