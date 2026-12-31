import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCRIPT = path.resolve("tools/backup/skp-backup-operator.ps1");

function runPs(args, envOverrides = {}) {
  return spawnSync("pwsh", ["-NoProfile", "-File", SCRIPT, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...envOverrides },
    timeout: 120_000,
  });
}

test("default SyntheticCapture succeeds with AES-256 FD0, checksums, ACL check & negative tests", () => {
  const r = runPs([]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  const receipt = JSON.parse(r.stdout.trim());
  assert.equal(receipt.mode, "SyntheticCapture");
  assert.equal(receipt.status, "PASS");
  assert.equal(receipt.listedComplete, true);
  assert.equal(receipt.objectAclKept >= 1, true);
  assert.equal(receipt.corruptRejected, true);
  assert.equal(receipt.wrongKeyRejected, true);
  assert.equal(receipt.hostedBackupCreated, false);
});

test("refuses failed Storage listing (never treats failed list as empty bucket)", () => {
  const r = runPs(["-Mode", "SyntheticCapture", "-SimulateFailedStorageListing"]);
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /listedComplete=false/);
});

test("refuses missing Storage object referenced by manifest/storage-SHA256SUMS.txt", () => {
  const r = runPs(["-Mode", "SyntheticCapture", "-SimulateMissingStorageObject"]);
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /Missing (file|Storage object).*synthetic-0001\.pdf/);
});

test("refuses HostedRead without explicit -ConfirmHostedRead", () => {
  const safeOut = path.join(os.tmpdir(), "skp-bak-safe-check");
  const r = runPs(["-Mode", "HostedRead", "-ExpectedProjectRef", "pbabwsihoffmlujgykdp", "-OutputDir", safeOut]);
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /ConfirmHostedRead/);
});

test("refuses CaptureBundle HostedReadOnly without -ConfirmHostedRead and rejects non-skp_restore_ target", () => {
  const safeOut = path.join(os.tmpdir(), "skp-bak-safe-check2");
  const r1 = runPs(["-Mode", "CaptureBundle", "-SourceMode", "HostedReadOnly", "-ExpectedProjectRef", "pbabwsihoffmlujgykdp", "-OutputDir", safeOut]);
  assert.notEqual(r1.status, 0);
  assert.match(r1.stdout + r1.stderr, /ConfirmHostedRead|PG17|PostgreSQL 17/);

  const r2 = runPs(["-Mode", "IsolatedRestore", "-TargetDbHost", "127.0.0.1", "-TargetDbName", "postgres", "-ArchivePath", "x.gpg"]);
  assert.notEqual(r2.status, 0);
  assert.match(r2.stdout + r2.stderr, /WRONG_TARGET_REFUSED/);
});

test("refuses IsolatedRestore targeting hosted Supabase host or project ref", () => {
  const r1 = runPs(["-Mode", "IsolatedRestore", "-TargetDbHost", "db.pbabwsihoffmlujgykdp.supabase.co", "-TargetDbName", "postgres", "-ArchivePath", "x.gpg"]);
  assert.notEqual(r1.status, 0);
  assert.match(r1.stdout + r1.stderr, /HOSTED_RESTORE_REFUSED/);
});

test("refuses OutputDir inside Git repository or OneDrive", () => {
  const r1 = runPs(["-Mode", "Preflight", "-OutputDir", path.resolve("artifacts/bak-bad")]);
  assert.notEqual(r1.status, 0);
  assert.match(r1.stdout + r1.stderr, /OUTSIDE the Git repository/);

  const fakeOd = path.join(os.tmpdir(), "OneDrive", "bak-bad");
  const r2 = runPs(["-Mode", "Preflight", "-OutputDir", fakeOd]);
  assert.notEqual(r2.status, 0);
  assert.match(r2.stdout + r2.stderr, /OneDrive/);
});

test("cross-platform safety: pgCommon array typing and no literal-backslash Join-Path literals", () => {
  const src = fs.readFileSync(SCRIPT, "utf8");
  assert.match(src, /\[string\[\]\]\$pgCommon\s*=\s*@\(Build-PgArgs/);
  assert.doesNotMatch(src, /Join-Path[^\r\n]*"[^"\r\n]*\\[^"\r\n]*"/);
  assert.doesNotMatch(src, /@pgCommon\b/);
});
