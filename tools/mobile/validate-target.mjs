#!/usr/bin/env node
/**
 * Phase 8.1 Build Target Validator (`tools/mobile/validate-target.mjs`).
 * Fails closed before any native build or JS export if:
 *  - EXPO_PUBLIC_APP_ENV is production (disabled in Phase 8.1) or unknown
 *  - Required public client settings are missing/empty
 *  - An isolated build points at hosted staging, or a staging build points at loopback
 *  - Any server-only secret pattern appears in EXPO_PUBLIC_* values
 * NEVER prints secret or key values — reports presence and target hostnames only.
 */
const envName = String(process.env.EXPO_PUBLIC_APP_ENV || "").trim();
const apiBase = String(process.env.EXPO_PUBLIC_API_BASE_URL || "").trim();
const sbUrl = String(process.env.EXPO_PUBLIC_SUPABASE_URL || "").trim();
const sbKey = String(process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "").trim();
const allowMissingAuth = process.env.ALLOW_SMOKE_ONLY_NO_AUTH === "true";

function fail(msg) {
  console.error(`TARGET_VALIDATION_FAILED: ${msg}`);
  process.exit(1);
}

if (!["isolated", "staging"].includes(envName)) {
  fail(`EXPO_PUBLIC_APP_ENV must be 'isolated' or 'staging' (got '${envName || "<empty>"}'). Production is disabled.`);
}
if (!apiBase) fail("EXPO_PUBLIC_API_BASE_URL is required.");
let apiHost = "";
try {
  apiHost = new URL(apiBase).hostname;
} catch {
  fail("EXPO_PUBLIC_API_BASE_URL is not a valid URL.");
}

if (allowMissingAuth) {
  console.log(`TARGET_VALIDATED (SMOKE_ONLY_NO_AUTH): env=${envName} apiHost=${apiHost} supabaseConfigured=false`);
  process.exit(0);
}

if (!sbUrl) fail("EXPO_PUBLIC_SUPABASE_URL is required.");
if (!sbKey) fail("EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY is required.");

let sbHost = "";
try {
  sbHost = new URL(sbUrl).hostname;
} catch {
  fail("EXPO_PUBLIC_SUPABASE_URL is not a valid URL.");
}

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
} else if (envName === "staging") {
  if (apiHost !== "skp-school-os-staging.mauryaman2005.workers.dev") {
    fail(`Staging API host must be skp-school-os-staging.mauryaman2005.workers.dev (got ${apiHost}).`);
  }
  if (sbHost !== "pbabwsihoffmlujgykdp.supabase.co") {
    fail(`Staging Supabase host must be pbabwsihoffmlujgykdp.supabase.co (got ${sbHost}).`);
  }
  if (isLoopback(apiHost) || isLoopback(sbHost)) fail("Staging build must NOT target loopback.");
}

console.log(`TARGET_VALIDATED: env=${envName} apiHost=${apiHost} supabaseHost=${sbHost} publishableKeyPresent=true keyKind=${sbKey.startsWith("sb_publishable_") ? "sb_publishable" : "legacy_anon"}`);
