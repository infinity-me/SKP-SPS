import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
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
  assert.match(src, /function Invoke-JsonArray/);
  assert.doesNotMatch(src, /Invoke-RestMethod/);
});

test("Invoke-JsonArray and Get-AllBucketObjectsPaginated flatten buckets, empty lists, folders, and multi-page responses", async () => {
  const src = fs.readFileSync(SCRIPT, "utf8");
  const start = src.indexOf("function Invoke-JsonArray");
  const end = src.indexOf("function Build-PgArgs");
  assert.ok(start > 0 && end > start, "Expected Storage helpers block in script");
  const helperCode = src.slice(start, end);

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      if (req.url === "/storage/v1/bucket") {
        res.end(JSON.stringify([{ name: "t15-empty", public: false }, { name: "t15-private", public: false }]));
        return;
      }
      if (req.url === "/storage/v1/object/list/t15-empty") {
        res.end(JSON.stringify([]));
        return;
      }
      if (req.url === "/storage/v1/object/list/t15-private") {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (body.prefix === "nested") {
          res.end(JSON.stringify([{ id: "n1", name: "deep.txt", metadata: { size: 7 } }]));
        } else if (body.offset === 0) {
          res.end(JSON.stringify([{ id: "1", name: "page-1.txt", metadata: { size: 5 } }, { id: "2", name: "page-2.txt", metadata: { size: 5 } }]));
        } else if (body.offset === 2) {
          res.end(JSON.stringify([{ id: "3", name: "page-3.txt", metadata: { size: 5 } }, { id: null, name: "nested" }]));
        } else {
          res.end(JSON.stringify([]));
        }
        return;
      }
      res.writeHead(404);
      res.end(JSON.stringify({ message: "not found" }));
    });
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const port = server.address().port;
    const tmpFile = path.join(os.tmpdir(), `skp-storage-helper-${Date.now()}.ps1`);
    fs.writeFileSync(
      tmpFile,
      `Set-StrictMode -Version Latest\n$ErrorActionPreference = 'Stop'\n${helperCode}\n` +
        `$hdr = @{ Authorization='Bearer test'; apikey='test' }\n` +
        `$bks = @(Invoke-JsonArray -Method Get -Uri 'http://127.0.0.1:${port}/storage/v1/bucket' -Headers $hdr)\n` +
        `$summary = foreach ($b in $bks) { $l = Get-AllBucketObjectsPaginated -BaseUrl 'http://127.0.0.1:${port}' -ApiKey 'test' -BucketName ([string]$b.name) -PageSize 2; @{ name=[string]$b.name; pages=$l.Pages; objects=@($l.Objects | ForEach-Object { $_.Name }) } }\n` +
        `$summary | ConvertTo-Json -Depth 5 -Compress\n`,
      "utf8",
    );
    const out = await new Promise((resolve, reject) => {
      const child = spawn("pwsh", ["-NoProfile", "-File", tmpFile], { encoding: "utf8" });
      let stdout = "", stderr = "";
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      child.on("error", reject);
      child.on("exit", (code) => resolve({ code, stdout, stderr }));
    });
    fs.rmSync(tmpFile, { force: true });
    assert.equal(out.code, 0, `${out.stdout}\n${out.stderr}`);
    const parsed = JSON.parse(out.stdout.trim());
    assert.deepEqual(parsed, [
      { name: "t15-empty", pages: 1, objects: [] },
      { name: "t15-private", pages: 4, objects: ["page-1.txt", "page-2.txt", "page-3.txt", "nested/deep.txt"] },
    ]);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
