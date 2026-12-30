#!/usr/bin/env node
/**
 * Phase 8 / v0.1.2 Build Target Validator (`tools/mobile/validate-target.mjs`).
 * Fails closed before any native build or JS export if:
 *  - EXPO_PUBLIC_APP_ENV is production (disabled in Phase 8) or unknown
 *  - Required public client settings are missing/empty/mixed
 *  - An isolated build points at hosted staging/prod (or uses https non-loopback)
 *  - A staging build points at loopback or wrong hosted origin
 *  - Any server-only secret pattern appears in EXPO_PUBLIC_* values
 * NEVER prints secret or key values — reports presence and target hostnames only.
 */
const envName = String(process.env.EXPO_PUBLIC_APP_ENV || "").trim();
const apiBase = String(process.env.EXPO_PUBLIC_API_BASE_URL || "").trim();
const sbUrl = String(process.env.EXPO_PUBLIC_SUPABASE_URL || "").trim();
const sbKey = String(process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "").trim();
const runMarker = String(process.env.EXPO_PUBLIC_RUN_MARKER || "").trim();
const requireRunMarker = process.env.REQUIRE_RUN_MARKER === "true";
const allowMissingAuth = process.env.ALLOW_SMOKE_ONLY_NO_AUTH === "true";

function fail(msg) {
  console.error(`TARGET_VALIDATION_FAILED: ${msg}`);
  process.exit(1);
}

if (!["isolated", "staging"].includes(envName)) {
  fail(`EXPO_PUBLIC_APP_ENV must be 'isolated' or 'staging' (got '${envName || "<empty>"}'). Production is disabled.`);
}
if (!apiBase) fail("EXPO_PUBLIC_API_BASE_URL is required.");
let apiParsed;
try {
  apiParsed = new URL(apiBase);
} catch {
  fail("EXPO_PUBLIC_API_BASE_URL is not a valid URL.");
}
const apiHost = apiParsed.hostname;

if (allowMissingAuth) {
  if (envName === "isolated" && /workers\.dev|skpsps\.in/i.test(apiHost)) {
    fail(`Isolated build must NOT target hosted API (${apiHost}).`);
  }
  console.log(`TARGET_VALIDATED (SMOKE_ONLY_NO_AUTH): env=${envName} apiHost=${apiHost} supabaseConfigured=false`);
  process.exit(0);
}

if (!sbUrl) fail("EXPO_PUBLIC_SUPABASE_URL is required.");
if (!sbKey) fail("EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY is required.");

let sbParsed;
try {
  sbParsed = new URL(sbUrl);
} catch {
  fail("EXPO_PUBLIC_SUPABASE_URL is not a valid URL.");
}
const sbHost = sbParsed.hostname;

// Block server-only secret patterns inside any client-exposed key
if (/^(sb_secret_|sk_|service_role)/i.test(sbKey) || /"role"\s*:\s*"service_role"/.test(sbKey)) {
  fail("EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY resembles a server secret — refusing build!");
}
if (sbKey.startsWith("eyJ")) {
  try {
    const payload = JSON.parse(Buffer.from(sbKey.split(".")[1], "base64url").toString("utf8"));
    if (payload.role && payload.role !== "anon") {
      fail(`EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY JWT role must be 'anon', got '${payload.role}'.`);
    }
  } catch {
    fail("EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY JWT payload could not be verified.");
  }
}

const isLoopback = (h) => ["127.0.0.1", "localhost", "10.0.2.2"].includes(h);
if (envName === "isolated") {
  if (/workers\.dev|skpsps\.in/i.test(apiHost)) fail(`Isolated build must NOT target hosted API (${apiHost}).`);
  if (/pbabwsihoffmlujgykdp\.supabase\.co/i.test(sbHost)) fail("Isolated build must NOT target hosted Supabase.");
  if (!isLoopback(apiHost)) fail(`Isolated API host must be loopback (127.0.0.1, localhost, or 10.0.2.2), got '${apiHost}'.`);
  if (!isLoopback(sbHost)) fail(`Isolated Supabase host must be loopback (127.0.0.1, localhost, or 10.0.2.2), got '${sbHost}'.`);
  if (sbKey.startsWith("sb_publishable_")) {
    fail("Isolated build must NOT use a hosted sb_publishable_* key.");
  }
  if (requireRunMarker && !/^[a-z0-9][a-z0-9_-]{5,63}$/i.test(runMarker)) {
    fail("EXPO_PUBLIC_RUN_MARKER is required and must be 6-64 safe chars for isolated test builds.");
  }
} else if (envName === "staging") {
  if (apiParsed.protocol !== "https:") fail("Staging API URL must use https.");
  if (sbParsed.protocol !== "https:") fail("Staging Supabase URL must use https.");
  if (apiHost !== "skp-school-os-staging.mauryaman2005.workers.dev") {
    fail(`Staging API host must be skp-school-os-staging.mauryaman2005.workers.dev (got ${apiHost}).`);
  }
  if (sbHost !== "pbabwsihoffmlujgykdp.supabase.co") {
    fail(`Staging Supabase host must be pbabwsihoffmlujgykdp.supabase.co (got ${sbHost}).`);
  }
  if (isLoopback(apiHost) || isLoopback(sbHost)) fail("Staging build must NOT target loopback.");
}

console.log(
  `TARGET_VALIDATED: env=${envName} apiHost=${apiHost} supabaseHost=${sbHost} publishableKeyPresent=true keyKind=${sbKey.startsWith("sb_publishable_") ? "sb_publishable" : "legacy_anon"} runMarkerPresent=${Boolean(runMarker)}`
);
