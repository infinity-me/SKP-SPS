import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  isInformationalPreviewMode,
  isPreviewAllowedApi,
  isPreviewAllowedHref,
  isPreviewBlockedHtml,
  PREVIEW_BLOCKED_HTML_PREFIXES,
} from "../src/lib/preview-policy.ts";
import {
  CONFIRMED_SCHOOL_INFO,
  formatBoardAffiliationLabel,
  sanitizePublishedAffiliationCode,
  sanitizePublishedDirectorName,
  sanitizePublishedEmail,
  sanitizePublishedPhone,
  sanitizePublishedUdiseCode,
} from "../src/lib/school.ts";

test("informational preview policy is strictly opt-in, defaults OFF, and shares one source of truth", () => {
  const prev = process.env.INFORMATIONAL_PREVIEW_MODE;
  try {
    delete process.env.INFORMATIONAL_PREVIEW_MODE;
    assert.equal(isInformationalPreviewMode(), false);
    process.env.INFORMATIONAL_PREVIEW_MODE = "false";
    assert.equal(isInformationalPreviewMode(), false);
    process.env.INFORMATIONAL_PREVIEW_MODE = "true";
    assert.equal(isInformationalPreviewMode(), true);
  } finally {
    if (prev === undefined) delete process.env.INFORMATIONAL_PREVIEW_MODE;
    else process.env.INFORMATIONAL_PREVIEW_MODE = prev;
  }

  for (const p of ["/login", "/signup", "/auth", "/admin", "/staff", "/pay-fees", "/store", "/careers", "/verify-certificate", "/profile"]) {
    assert.ok(PREVIEW_BLOCKED_HTML_PREFIXES.includes(p), `Expected ${p} in PREVIEW_BLOCKED_HTML_PREFIXES`);
    assert.equal(isPreviewBlockedHtml(p), true);
    assert.equal(isPreviewAllowedHref(p), false);
    assert.equal(isPreviewAllowedHref(`${p}?next=/dashboard`), false);
  }
  assert.equal(isPreviewAllowedHref("/apply-teacher"), false);
  assert.equal(isPreviewAllowedHref("//evil.example/login"), false);
  assert.equal(isPreviewAllowedHref("https://evil.example"), false);
  assert.equal(isPreviewAllowedHref("/admission"), true);
  assert.equal(isPreviewAllowedHref("/fees"), true);
  assert.equal(isPreviewAllowedHref("/contact"), true);

  assert.equal(isPreviewAllowedApi("POST", "/api/v1/bot/respond"), true);
  assert.equal(isPreviewAllowedApi("POST", "/api/v1/bot/handoffs"), false);
  assert.equal(isPreviewAllowedApi("POST", "/api/v1/admissions/applications"), false);
  assert.equal(isPreviewAllowedApi("POST", "/api/v1/public/submissions"), false);

  const mw = fs.readFileSync(path.resolve("frontend/src/lib/supabase/middleware.ts"), "utf8");
  assert.match(mw, /from "@\/lib\/preview-policy"/);
  assert.doesNotMatch(mw, /const PREVIEW_BLOCKED_HTML_PREFIXES/);
  assert.match(mw, /INFORMATIONAL_PREVIEW_READ_ONLY/);
  assert.match(mw, /X-Robots-Tag.*noindex, nofollow/);
  assert.match(mw, /Cache-Control.*private, no-store/);
});

test("bot/respond, sitemap, robots, and layout honor single preview policy without writes", () => {
  const bot = fs.readFileSync(path.resolve("frontend/src/app/api/v1/bot/respond/route.ts"), "utf8");
  assert.match(bot, /isInformationalPreviewMode/);
  assert.match(bot, /!previewMode &&/);
  assert.match(bot, /handoffSuggested:\s*previewMode \? false : result\.handoffSuggested/);
  assert.match(bot, /isPreviewAllowedHref\(result\.actionLink\)/);

  const sm = fs.readFileSync(path.resolve("frontend/src/app/sitemap.ts"), "utf8");
  assert.match(sm, /isInformationalPreviewMode/);
  assert.match(sm, /isPreviewBlockedHtml/);

  const rb = fs.readFileSync(path.resolve("frontend/src/app/robots.ts"), "utf8");
  assert.match(rb, /isInformationalPreviewMode/);

  const lay = fs.readFileSync(path.resolve("frontend/src/app/layout.tsx"), "utf8");
  assert.match(lay, /!isInformationalPreviewMode\(\)/);
});

test("school identity sanitizers suppress disproven/unverified affiliation numbers and dummy contacts", () => {
  assert.equal(CONFIRMED_SCHOOL_INFO.pinCode, "274509");
  assert.equal(sanitizePublishedAffiliationCode("2131950"), null);
  assert.equal(sanitizePublishedAffiliationCode("1031234"), null);
  assert.equal(sanitizePublishedAffiliationCode("2260123"), null);
  assert.equal(sanitizePublishedAffiliationCode("   "), null);
  assert.equal(sanitizePublishedAffiliationCode("VERIFIED-TEST-CODE"), "VERIFIED-TEST-CODE");
  assert.equal(sanitizePublishedAffiliationCode("Affiliated to UP Board"), "Affiliated to UP Board");
  assert.equal(formatBoardAffiliationLabel("Affiliated to UP Board", "en"), "Affiliated to UP Board");
  assert.equal(formatBoardAffiliationLabel("Affiliated to UP Board", "hi"), "UP Board से संबद्ध");
  assert.equal(formatBoardAffiliationLabel("2131950", "en"), null);
  assert.equal(formatBoardAffiliationLabel("1031234", "hi"), null);
  assert.equal(formatBoardAffiliationLabel("2260123", "en"), null);
  assert.equal(formatBoardAffiliationLabel("VERIFIED-CODE", "en"), "Board affiliation: VERIFIED-CODE");
  assert.equal(formatBoardAffiliationLabel("VERIFIED-CODE", "hi"), "बोर्ड संबद्धता: VERIFIED-CODE");

  assert.equal(sanitizePublishedPhone("+910000000000"), null);
  assert.equal(sanitizePublishedPhone("0000000000"), null);
  assert.equal(sanitizePublishedPhone(""), null);
  assert.equal(sanitizePublishedPhone("+91 98765 43210"), "+91 98765 43210");
  assert.equal(sanitizePublishedPhone("+91 9454331861"), "+91 9454331861");

  assert.equal(sanitizePublishedEmail("support@skp.com"), null);
  assert.equal(sanitizePublishedEmail("test@example.com"), null);
  assert.equal(sanitizePublishedEmail("a@skp.local"), null);
  assert.equal(sanitizePublishedEmail("office@skpsps.in"), "office@skpsps.in");

  // Director & UDISE sanitizers (Unicode/Devanagari/honorifics + leading-zero 11-digit string)
  assert.equal(sanitizePublishedDirectorName("  Shri. Satyadev Kushwaha  "), "Shri. Satyadev Kushwaha");
  assert.equal(sanitizePublishedDirectorName("श्री सत्यदेव कुशवाहा"), "श्री सत्यदेव कुशवाहा");
  assert.equal(sanitizePublishedDirectorName("   "), null);
  assert.equal(sanitizePublishedDirectorName("Bad\nName"), null);
  assert.equal(sanitizePublishedDirectorName("x".repeat(121)), null);

  assert.equal(sanitizePublishedUdiseCode("01234567890"), "01234567890");
  assert.equal(sanitizePublishedUdiseCode("  00000000001 "), "00000000001");
  assert.equal(sanitizePublishedUdiseCode("1234567890"), null);
  assert.equal(sanitizePublishedUdiseCode("123456789012"), null);
  assert.equal(sanitizePublishedUdiseCode("0123456789A"), null);
  assert.equal(sanitizePublishedUdiseCode(""), null);

  const prof = fs.readFileSync(path.resolve("frontend/src/app/(public)/profile/page.tsx"), "utf8");
  assert.doesNotMatch(prof, /910000000000/);
  assert.doesNotMatch(prof, /support@skp\.com/);
});
