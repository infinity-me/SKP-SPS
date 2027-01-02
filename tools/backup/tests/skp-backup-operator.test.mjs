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

  const rPartial = runPs(["-Mode", "SyntheticCapture", "-DbOnlyPartial"]);
  assert.notEqual(rPartial.status, 0);
  assert.match(rPartial.stdout + rPartial.stderr, /PARTIAL_ARCHIVE_REFUSED/);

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
  assert.doesNotMatch(src, /"x-upsert"\s*=/);
  assert.match(src, /SAME_STORAGE_ORIGIN_REFUSED/);
  assert.match(src, /SAME_DB_INSTANCE_REFUSED/);
  assert.match(src, /SOURCE_CHANGED_DURING_CAPTURE/);
  assert.match(src, /NON_EMPTY_STORAGE_REFUSED/);
  assert.match(src, /STORAGE_CONFIG_REQUIRED/);
  assert.match(src, /PARTIAL_ARCHIVE_REFUSED/);
  assert.match(src, /schemaname IN \('public', 'app_private'\)/);
});

test("canonical alias resolution treats 127.0.0.1, localhost, and [::1] as identical origins and DB hosts", () => {
  const src = fs.readFileSync(SCRIPT, "utf8");
  const start = src.indexOf("function Get-NormalizedOrigin");
  const end = src.indexOf("function Parse-PgServiceSection");
  assert.ok(start > 0 && end > start);
  const helpers = src.slice(start, end);
  const tmpFile = path.join(os.tmpdir(), `skp-alias-${Date.now()}.ps1`);
  try {
    fs.writeFileSync(
      tmpFile,
      `Set-StrictMode -Version Latest\n$ErrorActionPreference = 'Stop'\n${helpers}\n` +
        `$k1 = Get-CanonicalOriginKey 'http://127.0.0.1:54321'\n` +
        `$k2 = Get-CanonicalOriginKey 'http://localhost:54321'\n` +
        `$k3 = Get-CanonicalOriginKey 'http://[::1]:54321'\n` +
        `$k4 = Get-CanonicalOriginKey 'http://127.0.0.1:15421'\n` +
        `if ($k1 -ne $k2 -or $k2 -ne $k3) { throw "ALIAS_MISMATCH:$k1|$k2|$k3" }\n` +
        `if ($k1 -eq $k4) { throw "DIFFERENT_PORT_COLLIDED:$k1|$k4" }\n` +
        `$h1 = Get-CanonicalHostKey '127.0.0.1'; $h2 = Get-CanonicalHostKey 'localhost'; $h3 = Get-CanonicalHostKey '::1'\n` +
        `if ($h1 -ne $h2 -or $h2 -ne $h3) { throw "HOST_ALIAS_MISMATCH:$h1|$h2|$h3" }\n` +
        `Write-Output 'ALIAS_KEYS_OK'\n`,
      "utf8",
    );
    const r = spawnSync("pwsh", ["-NoProfile", "-File", tmpFile], { encoding: "utf8", timeout: 30_000 });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /ALIAS_KEYS_OK/);
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});

test("provenance binding validates direct/pooler DB hosts, sslmode, Storage origin, and pg_service.conf without leaking passwords", () => {
  const src = fs.readFileSync(SCRIPT, "utf8");
  const start = src.indexOf("function Get-NormalizedOrigin");
  const end = src.indexOf("function Assert-SafeObjectRelPath");
  assert.ok(start > 0 && end > start);
  const helpers = src.slice(start, end);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "skp-prov-"));
  const svcPath = path.join(tmpDir, "pg_service.conf");
  const psPath = path.join(tmpDir, "check.ps1");
  try {
    fs.writeFileSync(
      svcPath,
      "[skp_ro]\nhost=db.abcdefghijklmnopqrst.supabase.co\nport=5432\ndbname=postgres\nuser=postgres\nsslmode=require\npassword=DO_NOT_ECHO_ME\n",
      "utf8",
    );
    fs.writeFileSync(
      psPath,
      `Set-StrictMode -Version Latest\n$ErrorActionPreference = 'Stop'\n${helpers}\n` +
        `$cfg = Parse-PgServiceSection -FilePath '${svcPath.replace(/'/g, "''")}' -ServiceName 'skp_ro'\n` +
        `if ($cfg.ContainsKey('password')) { throw 'PASSWORD_LEAKED_INTO_CFG' }\n` +
        `Assert-HostedProvenance -ProjectRef 'abcdefghijklmnopqrst' -EffHost $cfg['host'] -EffPort ([int]$cfg['port']) -EffUser $cfg['user'] -EffSslMode $cfg['sslmode'] -StorageUrl 'https://abcdefghijklmnopqrst.supabase.co' -PartialDbOnly $false\n` +
        `Assert-HostedProvenance -ProjectRef 'abcdefghijklmnopqrst' -EffHost 'aws-0-eu-west-1.pooler.supabase.com' -EffPort 5432 -EffUser 'postgres.abcdefghijklmnopqrst' -EffSslMode 'verify-full' -StorageUrl 'https://abcdefghijklmnopqrst.supabase.co' -PartialDbOnly $false\n` +
        `$fails = @()\n` +
        `foreach ($case in @(\n` +
        `  @{ n='wrong-host'; r='abcdefghijklmnopqrst'; h='db.zzzzzzzzzzzzzzzzzzzz.supabase.co'; u='postgres'; s='require'; st='https://abcdefghijklmnopqrst.supabase.co' },\n` +
        `  @{ n='wrong-pooler-user'; r='abcdefghijklmnopqrst'; h='aws-0-eu-west-1.pooler.supabase.com'; u='postgres.zzzzzzzzzzzzzzzzzzzz'; s='require'; st='https://abcdefghijklmnopqrst.supabase.co' },\n` +
        `  @{ n='weak-ssl'; r='abcdefghijklmnopqrst'; h='db.abcdefghijklmnopqrst.supabase.co'; u='postgres'; s='prefer'; st='https://abcdefghijklmnopqrst.supabase.co' },\n` +
        `  @{ n='wrong-storage'; r='abcdefghijklmnopqrst'; h='db.abcdefghijklmnopqrst.supabase.co'; u='postgres'; s='require'; st='https://zzzzzzzzzzzzzzzzzzzz.supabase.co' },\n` +
        `  @{ n='missing-storage'; r='abcdefghijklmnopqrst'; h='db.abcdefghijklmnopqrst.supabase.co'; u='postgres'; s='require'; st='' }\n` +
        `)) { $ok=$false; try { Assert-HostedProvenance -ProjectRef $case.r -EffHost $case.h -EffPort 5432 -EffUser $case.u -EffSslMode $case.s -StorageUrl $case.st -PartialDbOnly $false } catch { $ok=$true }; if (-not $ok) { $fails += $case.n } }\n` +
        `if ($fails.Count -gt 0) { throw ('PROVENANCE_FAILED_TO_REJECT:' + ($fails -join ',')) }\n` +
        `Write-Output 'PROVENANCE_CHECKS_OK'\n`,
      "utf8",
    );
    const r = spawnSync("pwsh", ["-NoProfile", "-File", psPath], { encoding: "utf8", timeout: 30_000 });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /PROVENANCE_CHECKS_OK/);
    assert.doesNotMatch(r.stdout + r.stderr, /DO_NOT_ECHO_ME/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Verify-BundleDirectory rejects partial archives, size/count mismatches, traversal, collisions, orphans, and accepts Unicode nested paths", () => {
  const src = fs.readFileSync(SCRIPT, "utf8");
  const hStart = src.indexOf("function Get-Sha256Hex");
  const hEnd = src.indexOf("function Lock-PrivateTempDir");
  const pStart = src.indexOf("function Assert-SafeObjectRelPath");
  const pEnd = src.indexOf("function Invoke-JsonArray");
  assert.ok(hStart > 0 && hEnd > hStart && pStart > 0 && pEnd > pStart);
  const helpers = `${src.slice(hStart, hEnd)}\n${src.slice(pStart, pEnd)}\n$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)\n`;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "skp-bver-"));
  const psPath = path.join(tmpDir, "verify-cases.ps1");
  try {
    fs.writeFileSync(
      psPath,
      `Set-StrictMode -Version Latest\n$ErrorActionPreference = 'Stop'\n${helpers}\n` +
        `function Make-Base($dir, $kind='full', $objName='nested/रसीद-1.txt', $metaSizeOverride=$null, $extraOrphan=$false, $badPath='') {\n` +
        `  New-Item -ItemType Directory -Force (Join-Path $dir 'storage' 'priv' 'nested'), (Join-Path $dir 'storage' 'empty-b') | Out-Null\n` +
        `  [System.IO.File]::WriteAllText((Join-Path $dir 'app.dump'), 'dump', $Utf8NoBom)\n` +
        `  [System.IO.File]::WriteAllText((Join-Path $dir 'restore.list'), "1; 0 0 ACL public TABLE x service_role\`n", $Utf8NoBom)\n` +
        `  $f = Join-Path $dir 'storage' 'priv' ($objName.Replace('/', [System.IO.Path]::DirectorySeparatorChar))\n` +
        `  [System.IO.File]::WriteAllText($f, 'hello', $Utf8NoBom)\n` +
        `  if ($extraOrphan) { [System.IO.File]::WriteAllText((Join-Path $dir 'storage' 'priv' 'orphan.txt'), 'x', $Utf8NoBom) }\n` +
        `  $sha = Get-Sha256Hex $f; $sz = (Get-Item $f).Length\n` +
        `  $mSz = if ($null -ne $metaSizeOverride) { $metaSizeOverride } else { $sz }\n` +
        `  $rel = if ($badPath) { $badPath } else { "priv/$objName" }\n` +
        `  [System.IO.File]::WriteAllText((Join-Path $dir 'buckets.json'), (@{ archiveKind=$kind; listedComplete=($kind -eq 'full'); storageComplete=($kind -eq 'full'); totalObjects=1; totalBytes=$mSz; buckets=@(@{ name='empty-b'; public=$false; objectCount=0; totalBytes=0; pages=1; objects=@() }, @{ name='priv'; public=$false; objectCount=1; totalBytes=$mSz; pages=1; objects=@(@{ path=$objName; size=$mSz; sha256=$sha }) }) } | ConvertTo-Json -Depth 6), $Utf8NoBom)\n` +
        `  [System.IO.File]::WriteAllText((Join-Path $dir 'storage-SHA256SUMS.txt'), "$sha  $rel\`n", $Utf8NoBom)\n` +
        `  $null = Write-BundleManifest -BundleDir $dir\n` +
        `}\n` +
        `$okDir = Join-Path '${tmpDir.replace(/'/g, "''")}' 'ok'\n` +
        `Make-Base $okDir\n` +
        `$vOk = Verify-BundleDirectory -BundleDir $okDir\n` +
        `if ($vOk.StorageObjectsVerified -ne 1 -or -not $vOk.ListedComplete) { throw 'VALID_UNICODE_FAILED' }\n` +
        `foreach ($bad in @(\n` +
        `  @{ name='partial'; kind='db_only_partial'; sz=$null; orph=$false; bp=''; pat='PARTIAL_ARCHIVE_REFUSED' },\n` +
        `  @{ name='size-mismatch'; kind='full'; sz=999; orph=$false; bp=''; pat='Byte-size mismatch' },\n` +
        `  @{ name='orphan'; kind='full'; sz=$null; orph=$true; bp=''; pat='disk object count' },\n` +
        `  @{ name='traversal'; kind='full'; sz=$null; orph=$false; bp='priv/../evil.txt'; pat='traversal' }\n` +
        `)) {\n` +
        `  $d = Join-Path '${tmpDir.replace(/'/g, "''")}' $bad.name\n` +
        `  Make-Base $d $bad.kind 'nested/a.txt' $bad.sz $bad.orph $bad.bp\n` +
        `  $err = ''\n` +
        `  try { $null = Verify-BundleDirectory -BundleDir $d } catch { $err = $_.Exception.Message }\n` +
        `  if ($err -notmatch $bad.pat) { throw "CASE_$($bad.name)_GOT:$err" }\n` +
        `}\n` +
        `Write-Output 'BUNDLE_VERIFY_CASES_OK'\n`,
      "utf8",
    );
    const r = spawnSync("pwsh", ["-NoProfile", "-File", psPath], { encoding: "utf8", timeout: 30_000 });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /BUNDLE_VERIFY_CASES_OK/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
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
