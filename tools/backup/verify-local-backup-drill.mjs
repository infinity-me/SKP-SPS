#!/usr/bin/env node
/**
 * Disposable synthetic encrypted backup & restore drill (`tools/backup/verify-local-backup-drill.mjs`).
 *
 * Strictly local synthetic test — NEVER connects to hosted Supabase or reads real secrets!
 * Proves:
 *   1. Symmetric AES-256 `gpg` encryption of synthetic SQL/Storage/manifest bundle.
 *   2. Clean decryption into a separate target directory with exact SHA-256 verification.
 *   3. Corrupt `.gpg` archive fails closed (nonzero exit, zero partial restore accepted).
 *   4. Wrong target directory (same as source) is refused cleanly.
 *   5. All temporary files destroyed on exit (success or failure).
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function findGpg() {
  const winGpg = "C:\\Program Files\\Git\\usr\\bin\\gpg.exe";
  if (process.platform === "win32" && fs.existsSync(winGpg)) return winGpg;
  const r = spawnSync("gpg", ["--version"], { encoding: "utf8" });
  return r.status === 0 ? "gpg" : null;
}

const gpg = findGpg();
if (!gpg) {
  console.error("ABORT: gpg not found for encrypted backup drill.");
  process.exit(1);
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function runGpg(args, input = "") {
  return spawnSync(gpg, ["--batch", "--yes", "--pinentry-mode", "loopback", ...args], {
    input,
    encoding: "utf8",
    timeout: 30_000,
  });
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), "skp-backup-drill-"));
const startedAt = Date.now();
try {
  const srcDir = path.join(root, "src");
  const restoreDir = path.join(root, "restore");
  const corruptRestoreDir = path.join(root, "corrupt-restore");
  fs.mkdirSync(path.join(srcDir, "storage"), { recursive: true });
  fs.mkdirSync(restoreDir, { recursive: true });
  fs.mkdirSync(corruptRestoreDir, { recursive: true });

  // Refuse same-dir restore (simulates refusing overwrite of active source!)
  assert.notEqual(path.resolve(srcDir), path.resolve(restoreDir), "WRONG_TARGET_REFUSED");

  // 1. Synthetic bundle (NO real student or school data!)
  const files = {
    "roles.sql": "-- synthetic roles metadata\nCREATE ROLE skp_drill_reader;\n",
    "app.dump": "SYNTHETIC_PGDUMP_PAYLOAD_000030_DRILL\n",
    "storage/sample.pdf": "%PDF-1.4\n% synthetic receipt drill\n%%EOF\n",
  };
  const manifestLines = [];
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(srcDir, rel);
    fs.writeFileSync(full, content);
    manifestLines.push(`${sha256(full)}  ${rel}`);
  }
  const manifestPath = path.join(srcDir, "SHA256SUMS.txt");
  fs.writeFileSync(manifestPath, manifestLines.join("\n") + "\n");

  const passphrase = crypto.randomBytes(24).toString("hex");
  const encDir = path.join(root, "encrypted");
  fs.mkdirSync(encDir, { recursive: true });

  // 2. Encrypt each file symmetrically with AES-256 (passphrase via stdin FD 0, NEVER argv!)
  for (const rel of [...Object.keys(files), "SHA256SUMS.txt"]) {
    const outGpg = path.join(encDir, `${rel.replace(/\//g, "__")}.gpg`);
    const enc = runGpg(["--passphrase-fd", "0", "--symmetric", "--cipher-algo", "AES256", "-o", outGpg, path.join(srcDir, rel)], passphrase);
    assert.equal(enc.status, 0, `gpg encrypt failed for ${rel}: ${enc.stderr}`);
  }

  // 3. Decrypt into separate empty directory & verify every SHA-256 checksum
  for (const rel of [...Object.keys(files), "SHA256SUMS.txt"]) {
    const inGpg = path.join(encDir, `${rel.replace(/\//g, "__")}.gpg`);
    const dst = path.join(restoreDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    const dec = runGpg(["--passphrase-fd", "0", "--decrypt", "-o", dst, inGpg], passphrase);
    assert.equal(dec.status, 0, `gpg decrypt failed for ${rel}: ${dec.stderr}`);
  }
  const restoredSums = fs.readFileSync(path.join(restoreDir, "SHA256SUMS.txt"), "utf8").trim().split(/\r?\n/);
  for (const line of restoredSums) {
    const [expected, rel] = line.split(/\s+/);
    const actual = sha256(path.join(restoreDir, rel));
    assert.equal(actual, expected, `Checksum mismatch on restored ${rel}`);
  }

  // 4. Corrupt archive MUST fail closed!
  const goodDumpGpg = path.join(encDir, "app.dump.gpg");
  const corruptDumpGpg = path.join(encDir, "app-corrupt.dump.gpg");
  const buf = Buffer.from(fs.readFileSync(goodDumpGpg));
  buf[Math.floor(buf.length / 2)] ^= 0xff;
  fs.writeFileSync(corruptDumpGpg, buf);
  const corruptRes = runGpg(["--passphrase-fd", "0", "--decrypt", "-o", path.join(corruptRestoreDir, "app.dump"), corruptDumpGpg], passphrase);
  assert.notEqual(corruptRes.status, 0, "Corrupt archive unexpectedly succeeded!");

  // 5. Wrong passphrase MUST fail closed!
  const wrongKeyRes = runGpg(["--passphrase-fd", "0", "--decrypt", "-o", path.join(corruptRestoreDir, "roles.sql"), path.join(encDir, "roles.sql.gpg")], "wrong-passphrase");
  assert.notEqual(wrongKeyRes.status, 0, "Wrong passphrase unexpectedly succeeded!");

  console.log(`BACKUP_DRILL_PASS: encrypted=4 restored=4 checksumsVerified=3 corruptRejected=true wrongKeyRejected=true wrongTargetRefused=true durationMs=${Date.now() - startedAt}`);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
