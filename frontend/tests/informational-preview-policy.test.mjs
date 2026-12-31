import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("informational preview policy is strictly opt-in, defaults OFF, and blocks mutations/private routes", () => {
  const mw = fs.readFileSync(path.resolve("frontend/src/lib/supabase/middleware.ts"), "utf8");
  assert.match(mw, /process\.env\.INFORMATIONAL_PREVIEW_MODE === "true"/);
  assert.match(mw, /INFORMATIONAL_PREVIEW_READ_ONLY/);
  assert.match(mw, /X-Robots-Tag.*noindex, nofollow/);
  for (const p of ["/login", "/signup", "/auth", "/admin", "/staff", "/pay-fees", "/store", "/careers", "/verify-certificate"]) {
    assert.ok(mw.includes(`"${p}"`), `Expected ${p} blocked in informational preview mode`);
  }
  assert.match(mw, /pathname === "\/api\/v1\/bot\/respond"/);
  assert.doesNotMatch(mw, /\/api\/v1\/bot\/handoffs/);
  assert.doesNotMatch(mw, /\/api\/v1\/admissions\/applications/);
});
