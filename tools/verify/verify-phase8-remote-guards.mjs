#!/usr/bin/env node
/**
 * Reusable Phase 8 Remote Non-Writing Guard Suite (`tools/verify/verify-phase8-remote-guards.mjs`).
 *
 * Strictly read-only / unauthenticated checks against `--base=<url>`.
 * Verifies the 7 Phase 8 endpoints with real HTTP verbs, valid RFC-4122 v4 UUIDs,
 * exact status codes, and `Cache-Control: private, no-store`.
 * Separate negative validation / disabled-service probes NEVER submit authenticated writes.
 */
const baseArg = process.argv.find((a) => a.startsWith("--base="))?.slice(7) || "";
const expectLiveFinanceOff = process.argv.includes("--expect-live-finance-off");
const base = baseArg.replace(/\/$/, "");
if (!/^https?:\/\/.+/.test(base)) {
  console.error("Usage: node tools/verify/verify-phase8-remote-guards.mjs --base=<origin> [--expect-live-finance-off]");
  process.exit(1);
}

const DUMMY_V4 = "11111111-1111-4111-8111-111111111111";
const results = [];

async function check(name, path, opts = {}, expectStatuses = [401], expectPrivateNoStore = true) {
  const t0 = Date.now();
  let res;
  try {
    res = await fetch(`${base}${path}`, { redirect: "manual", ...opts });
  } catch (err) {
    results.push({ name, pass: false, status: 0, ms: Date.now() - t0, detail: err?.message || "fetch error" });
    console.log(`FAIL | ${name} | 0 | ${Date.now() - t0}ms | ${err?.message}`);
    return;
  }
  const ms = Date.now() - t0;
  const cc = res.headers.get("cache-control") || "";
  const okStatus = expectStatuses.includes(res.status);
  const okCc = !expectPrivateNoStore || (cc.includes("private") && cc.includes("no-store"));
  const body = await res.text().catch(() => "");
  const pass = okStatus && okCc;
  results.push({ name, pass, status: res.status, ms, cc });
  console.log(`${pass ? "PASS" : "FAIL"} | ${name} | ${res.status} | ${ms}ms | CC='${cc}'${pass ? "" : ` | body=${body.slice(0, 120)}`}`);
}

const jsonHeaders = { "Content-Type": "application/json", Origin: base };

// 1. Seven core Phase 8 authenticated route guards (real verbs + valid RFC-4122 UUIDs)
await check("P8G1 GET /api/v1/mobile/capabilities (anon)", "/api/v1/mobile/capabilities", {}, [401], true);
await check("P8G2 GET /api/v1/me/devices (anon)", "/api/v1/me/devices", {}, [401], true);
await check("P8G3 POST /api/v1/me/devices (anon)", "/api/v1/me/devices", { method: "POST", headers: jsonHeaders, body: JSON.stringify({ appKind: "family", platform: "android", deviceLabel: "Probe", deviceKey: "probe-device-key-01", pushOptIn: false, appVersion: "0.1.5" }) }, [401], true);
await check("P8G4 GET /api/v1/attendance/sessions (anon)", "/api/v1/attendance/sessions", {}, [401], true);
await check("P8G5 GET /api/v1/me/invoices (anon)", "/api/v1/me/invoices", {}, [401], true);
await check("P8G6 POST /api/v1/learning (valid v4 UUID, anon)", "/api/v1/learning", { method: "POST", headers: jsonHeaders, body: JSON.stringify({ action: "submit_assignment", assignmentId: DUMMY_V4, textBody: "probe" }) }, [401], true);
await check("P8G7 POST /api/v1/staff/inventory (anon)", "/api/v1/staff/inventory", { method: "POST", headers: jsonHeaders, body: JSON.stringify({ action: "approve_po", poId: DUMMY_V4, decision: "open" }) }, [401], true);

// 2. Additional auth & method checks (non-writing)
await check("AUX GET /api/v1/learning (anon)", "/api/v1/learning", {}, [401], true);
await check("AUX GET /api/v1/staff/inventory (anon)", "/api/v1/staff/inventory", {}, [401], true);
await check("AUX POST /api/v1/attendance/sessions (anon)", "/api/v1/attendance/sessions", { method: "POST", headers: jsonHeaders, body: JSON.stringify({ action: "open_session", sectionId: DUMMY_V4, sessionDate: "2026-12-30" }) }, [401], true);
await check("AUX GET /api/v1/family (anon)", "/api/v1/family", {}, [401], true);
await check("AUX GET /api/v1/me/reports (anon)", "/api/v1/me/reports", {}, [401], true);
await check("AUX GET /api/v1/reports/:id/pdf (anon)", `/api/v1/reports/${DUMMY_V4}/pdf`, {}, [401], true);
await check("AUX GET /api/v1/staff/certificates/:id/pdf (anon)", `/api/v1/staff/certificates/${DUMMY_V4}/pdf`, {}, [401], true);
await check("AUX GET /api/v1/admin/server-status (anon)", "/api/v1/admin/server-status", {}, [401], true);
await check("AUX POST /api/v1/registry/imports (anon)", "/api/v1/registry/imports", { method: "POST", headers: jsonHeaders, body: JSON.stringify({}) }, [401], true);
await check("AUX GET /api/v1/payment-instructions (method 405)", "/api/v1/payment-instructions", {}, [405], false);
await check("AUX POST /api/v1/internal/outbox/process (disabled 503)", "/api/v1/internal/outbox/process", { method: "POST", headers: jsonHeaders, body: "{}" }, [503], false);
if (expectLiveFinanceOff) {
  await check("AUX POST /api/v1/payment-instructions (finance off 403)", "/api/v1/payment-instructions", { method: "POST", headers: jsonHeaders, body: JSON.stringify({}) }, [403], true);
}

// 3. Negative Bearer & mixed header guards
await check("NEG Malformed Bearer /api/v1/mobile/capabilities", "/api/v1/mobile/capabilities", { headers: { Authorization: "Bearer not-a-jwt" } }, [401], true);
await check("NEG Mixed Cookie+Bearer /api/v1/mobile/capabilities", "/api/v1/mobile/capabilities", { headers: { Authorization: "Bearer not-a-jwt", Cookie: "sb-test-auth-token=abc" } }, [400, 401], true);

const pass = results.filter((r) => r.pass).length;
console.log(`PHASE8_REMOTE_GUARDS_SUMMARY: pass=${pass} fail=${results.length - pass} total=${results.length}`);
process.exit(pass === results.length ? 0 : 1);
