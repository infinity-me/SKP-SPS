import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");

test("C1: legacy hardcoded-password admin script backend/create-admin.js is removed", () => {
  const target = path.join(ROOT, "backend", "create-admin.js");
  assert.equal(fs.existsSync(target), false, "backend/create-admin.js must not exist in the active repository");
});

test("C1: logo SVGs preserved untouched", () => {
  assert.equal(fs.existsSync(path.join(ROOT, "logo.svg")), true, "logo.svg must remain preserved");
  assert.equal(fs.existsSync(path.join(ROOT, "transparent logo.svg")), true, "transparent logo.svg must remain preserved");
});

test("C1: active bootstrap scripts contain no hardcoded passwords and do not print credentials", () => {
  const activeScripts = [
    "tools/bootstrap/provision-first-admin.mjs",
    "tools/bootstrap/institution-bootstrap.mjs",
  ];
  const forbiddenPatterns = [
    /password\s*[:=]\s*["'`](?!\s*["'`])[^"'`]{4,}["'`]/i,
    /console\.(log|info|warn|error)\([^)]*(,\s*(password|secret|serviceRole|service_role|totpSecret)|\$\{[^}]*(password|secret|serviceRole|totp))/i,
  ];
  for (const rel of activeScripts) {
    const full = path.join(ROOT, rel);
    assert.equal(fs.existsSync(full), true, `Expected active script: ${rel}`);
    const src = fs.readFileSync(full, "utf8");
    for (const pat of forbiddenPatterns) {
      assert.equal(
        pat.test(src),
        false,
        `Forbidden credential literal or logging pattern ${pat} detected in ${rel}`
      );
    }
  }
});

test("C1: active docs and package scripts do not instruct running backend/create-admin.js", () => {
  const targets = [
    "package.json",
    "backend/package.json",
    "frontend/package.json",
    "docs/README.md",
    "docs/architecture.md",
    "docs/database.md",
    "docs/setup-and-deployment.md",
    "docs/student-fee-app.md",
    ".github/workflows/ci.yml",
    ".github/workflows/supabase-integration.yml",
  ];
  for (const rel of targets) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const src = fs.readFileSync(full, "utf8");
    assert.equal(
      /node\s+backend\/create-admin\.js/i.test(src),
      false,
      `Obsolete command 'node backend/create-admin.js' still referenced in ${rel}`
    );
  }
});

test("C1: Phase 7 repo hygiene — no vercel.json or external AI SDK imports in comms/server", () => {
  for (const v of ["vercel.json", "frontend/vercel.json", "student-fee-app/vercel.json"]) {
    assert.equal(fs.existsSync(path.join(ROOT, v)), false, `${v} is prohibited`);
  }
  const smtp = fs.readFileSync(path.join(ROOT, "frontend/src/server/comms/smtp-adapter.ts"), "utf8");
  assert.equal(/openai|groq|@google\/generative-ai/i.test(smtp), false);
});
