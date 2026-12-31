import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const SCRIPT = path.resolve("tools/review/run-school-review.ps1");
const IS_WIN = process.platform === "win32";

function writeStub(dir, name, winBody, posixBody) {
  if (IS_WIN) {
    fs.writeFileSync(path.join(dir, `${name}.cmd`), winBody);
  } else {
    const p = path.join(dir, name);
    fs.writeFileSync(p, `#!/usr/bin/env bash\n${posixBody}\n`, { mode: 0o755 });
  }
}

function runPs(args, envOverrides = {}) {
  return spawnSync("pwsh", ["-NoProfile", "-File", SCRIPT, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...envOverrides },
    timeout: 30_000,
  });
}

test("rejects non-loopback LOCAL_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_URL", () => {
  for (const key of ["LOCAL_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"]) {
    const r = runPs(["-Mode", "Preflight", "-SkipAdbCheck"], {
      [key]: "https://pbabwsihoffmlujgykdp.supabase.co",
    });
    assert.notEqual(r.status, 0);
    assert.match(r.stdout + r.stderr, /SAFETY_ABORT/);
  }
});

test("rejects BaseDir inside Git repo or OneDrive", () => {
  const inRepo = path.resolve("artifacts/review-bad-inside-repo");
  const r1 = runPs(["-Mode", "Preflight", "-BaseDir", inRepo, "-SkipAdbCheck"]);
  assert.notEqual(r1.status, 0);
  assert.match(r1.stdout + r1.stderr, /OUTSIDE the Git repository/);

  const fakeOneDrive = path.join(os.tmpdir(), "OneDrive", "skp-review-bad");
  const r2 = runPs(["-Mode", "Preflight", "-BaseDir", fakeOneDrive, "-SkipAdbCheck"]);
  assert.notEqual(r2.status, 0);
  assert.match(r2.stdout + r2.stderr, /OneDrive/);
});

test("detects missing Docker engine (docker stub exits 1)", () => {
  const fakeBin = fs.mkdtempSync(path.join(os.tmpdir(), "skp-fakebin-"));
  const safeBase = fs.mkdtempSync(path.join(os.tmpdir(), "skp-revbase-"));
  try {
    writeStub(
      fakeBin,
      "docker",
      "@echo off\r\necho error during connect 1>&2\r\nexit /b 1\r\n",
      "echo 'error during connect' >&2; exit 1"
    );
    const r = runPs(["-Mode", "Preflight", "-BaseDir", safeBase, "-SkipAdbCheck"], {
      PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`,
    });
    assert.equal(r.status, 2);
    assert.match(r.stdout, /ENGINE_NOT_RUNNING/);
    assert.match(r.stdout, /PREFLIGHT_BLOCKED/);
  } finally {
    fs.rmSync(fakeBin, { recursive: true, force: true });
    fs.rmSync(safeBase, { recursive: true, force: true });
  }
});

test("detects busy loopback port conflict", async () => {
  const safeBase = fs.mkdtempSync(path.join(os.tmpdir(), "skp-revport-"));
  const srv = net.createServer();
  await new Promise((res) => srv.listen(0, "127.0.0.1", res));
  const busyPort = srv.address().port;
  try {
    const r = runPs(["-Mode", "Preflight", "-BaseDir", safeBase, "-WebPort", String(busyPort), "-SkipAdbCheck"]);
    assert.equal(r.status, 2);
    assert.match(r.stdout, new RegExp(`PORT ${busyPort} free=false`));
    assert.match(r.stdout, new RegExp(`port:${busyPort}`));
  } finally {
    await new Promise((res) => srv.close(res));
    fs.rmSync(safeBase, { recursive: true, force: true });
  }
});

test("Cleanup refuses missing/mismatched ownership manifest and is idempotent when absent", () => {
  const safeBase = fs.mkdtempSync(path.join(os.tmpdir(), "skp-revclean-"));
  try {
    // Missing dir -> idempotent exit 0
    const rAbsent = runPs(["-Mode", "Cleanup", "-RunMarker", "rev_absent_1", "-BaseDir", safeBase]);
    assert.equal(rAbsent.status, 0);
    assert.match(rAbsent.stdout, /CLEANUP_ALREADY_DONE/);

    // Directory without ownership.json -> refused!
    const rogueDir = path.join(safeBase, "rev_rogue_1");
    fs.mkdirSync(rogueDir, { recursive: true });
    const rRogue = runPs(["-Mode", "Cleanup", "-RunMarker", "rev_rogue_1", "-BaseDir", safeBase]);
    assert.notEqual(rRogue.status, 0);
    assert.match(rRogue.stdout + rRogue.stderr, /CLEANUP_REFUSED/);
    assert.equal(fs.existsSync(rogueDir), true);

    // Mismatched marker -> refused!
    const mismatchDir = path.join(safeBase, "rev_mismatch_1");
    fs.mkdirSync(mismatchDir, { recursive: true });
    fs.writeFileSync(path.join(mismatchDir, "ownership.json"), JSON.stringify({ runMarker: "rev_OTHER" }));
    const rMis = runPs(["-Mode", "Cleanup", "-RunMarker", "rev_mismatch_1", "-BaseDir", safeBase]);
    assert.notEqual(rMis.status, 0);
    assert.match(rMis.stdout + rMis.stderr, /Marker mismatch/);
    assert.equal(fs.existsSync(mismatchDir), true);

    // Valid matching marker -> cleans cleanly & second Cleanup is idempotent!
    const okDir = path.join(safeBase, "rev_ok_clean");
    fs.mkdirSync(okDir, { recursive: true });
    fs.writeFileSync(path.join(okDir, "ownership.json"), JSON.stringify({ runMarker: "rev_ok_clean", projectId: "skp-rev-ok", apiUrl: "http://127.0.0.1:54321", webPort: 3000, webPid: 0 }));
    const rOk1 = runPs(["-Mode", "Cleanup", "-RunMarker", "rev_ok_clean", "-BaseDir", safeBase]);
    assert.equal(rOk1.status, 0, rOk1.stderr);
    assert.match(rOk1.stdout, /CLEANUP_COMPLETE/);
    assert.equal(fs.existsSync(okDir), false);
    const rOk2 = runPs(["-Mode", "Cleanup", "-RunMarker", "rev_ok_clean", "-BaseDir", safeBase]);
    assert.equal(rOk2.status, 0);
    assert.match(rOk2.stdout, /CLEANUP_ALREADY_DONE/);
  } finally {
    fs.rmSync(safeBase, { recursive: true, force: true });
  }
});

async function getFreePorts(count) {
  const servers = [];
  const ports = [];
  try {
    for (let i = 0; i < count; i++) {
      const s = net.createServer();
      await new Promise((res) => s.listen(0, "127.0.0.1", res));
      servers.push(s);
      ports.push(s.address().port);
    }
  } finally {
    await Promise.all(servers.map((s) => new Promise((res) => s.close(res))));
  }
  return ports;
}

test("Start refuses hosted/non-loopback LOCAL_DB_URL and rolls back failed mid-start cleanly", async () => {
  const rDb = runPs(["-Mode", "Preflight", "-SkipAdbCheck"], {
    LOCAL_DB_URL: "postgresql://postgres:x@db.pbabwsihoffmlujgykdp.supabase.co:5432/postgres",
  });
  assert.notEqual(rDb.status, 0);
  assert.match(rDb.stdout + rDb.stderr, /SAFETY_ABORT/);

  // Simulate supabase CLI failing midway during Start -> finally block removes partial RunDir cleanly!
  const [webP, apiP, dbP, stuP, inbP] = await getFreePorts(5);
  const fakeBin = fs.mkdtempSync(path.join(os.tmpdir(), "skp-fakebin-mid-"));
  const safeBase = fs.mkdtempSync(path.join(os.tmpdir(), "skp-revmid-"));
  try {
    writeStub(fakeBin, "docker", "@echo off\r\nif \"%1\"==\"info\" (echo 27.5.1 & exit /b 0)\r\necho docker 27.5.1\r\n", "if [ \"${1:-}\" = \"info\" ]; then echo 27.5.1; else echo 'docker 27.5.1'; fi");
    writeStub(fakeBin, "supabase", "@echo off\r\nif \"%1\"==\"--version\" (echo 3.7.0 & exit /b 0)\r\nif \"%1\"==\"stop\" exit /b 0\r\necho simulated start failure 1>&2\r\nexit /b 1\r\n", "if [ \"${1:-}\" = \"--version\" ]; then echo 3.7.0; exit 0; fi; if [ \"${1:-}\" = \"stop\" ]; then exit 0; fi; echo 'simulated start failure' >&2; exit 1");
    writeStub(fakeBin, "psql", "@echo off\r\nif \"%1\"==\"--version\" goto ver\r\nexit /b 0\r\n:ver\r\necho psql 17.12\r\nexit /b 0\r\n", "if [ \"${1:-}\" = \"--version\" ]; then echo 'psql 17.12'; fi; exit 0");
    const rMid = runPs(["-Mode", "Start", "-RunMarker", "rev_midfail_1", "-BaseDir", safeBase, "-WebPort", String(webP), "-ApiPort", String(apiP), "-DbPort", String(dbP), "-StudioPort", String(stuP), "-InbucketPort", String(inbP), "-NoStartWeb", "-SkipAdbCheck"], {
      PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`,
    });
    assert.notEqual(rMid.status, 0);
    assert.match(rMid.stdout + rMid.stderr, /STEP_FAILED: supabase start/);
    assert.match(rMid.stdout, /ROLLING_BACK_FAILED_START/);
    assert.equal(fs.existsSync(path.join(safeBase, "rev_midfail_1")), false, "Mid-start rollback must remove partial RunDir!");
  } finally {
    fs.rmSync(fakeBin, { recursive: true, force: true });
    fs.rmSync(safeBase, { recursive: true, force: true });
  }
});

test("Start aborts on failed bootstrap / missing role count and rolls back cleanly", async () => {
  const [webP, apiP, dbP, stuP, inbP] = await getFreePorts(5);
  const fakeBin = fs.mkdtempSync(path.join(os.tmpdir(), "skp-fakebin-boot-"));
  const safeBase = fs.mkdtempSync(path.join(os.tmpdir(), "skp-revboot-"));
  try {
    writeStub(fakeBin, "docker", "@echo off\r\nif \"%1\"==\"info\" (echo 27.5.1 & exit /b 0)\r\necho docker 27.5.1\r\n", "if [ \"${1:-}\" = \"info\" ]; then echo 27.5.1; else echo 'docker 27.5.1'; fi");
    writeStub(
      fakeBin,
      "supabase",
      "@echo off\r\nif \"%1\"==\"--version\" (echo 3.7.0 & exit /b 0)\r\nif \"%1\"==\"status\" (echo API_URL=\"http://127.0.0.1:54321\"&echo ANON_KEY=\"anon\"&echo SERVICE_ROLE_KEY=\"sr\"&echo DB_URL=\"postgresql://postgres:postgres@127.0.0.1:54322/postgres\"&exit /b 0)\r\nexit /b 0\r\n",
      "if [ \"${1:-}\" = \"--version\" ]; then echo 3.7.0; exit 0; fi; if [ \"${1:-}\" = \"status\" ]; then printf 'API_URL=\"http://127.0.0.1:54321\"\\nANON_KEY=\"anon\"\\nSERVICE_ROLE_KEY=\"sr\"\\nDB_URL=\"postgresql://postgres:postgres@127.0.0.1:54322/postgres\"\\n'; fi; exit 0"
    );
    writeStub(
      fakeBin,
      "psql",
      "@echo off\r\nif \"%1\"==\"--version\" goto ver\r\necho %* | findstr /C:\"-t\" >nul && goto cnt\r\nexit /b 0\r\n:ver\r\necho psql 17.12\r\nexit /b 0\r\n:cnt\r\necho 1,23,117,303,19\r\nexit /b 0\r\n",
      "if [ \"${1:-}\" = \"--version\" ]; then echo 'psql 17.12'; exit 0; fi; case \"$*\" in *-t*) echo '1,23,117,303,19';; esac; exit 0"
    );
    const rBoot = runPs(["-Mode", "Start", "-RunMarker", "rev_badrole_1", "-BaseDir", safeBase, "-WebPort", String(webP), "-ApiPort", String(apiP), "-DbPort", String(dbP), "-StudioPort", String(stuP), "-InbucketPort", String(inbP), "-NoStartWeb", "-SkipAdbCheck"], {
      PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`,
    });
    assert.notEqual(rBoot.status, 0);
    assert.match(rBoot.stdout + rBoot.stderr, /BOOTSTRAP_MISMATCH: Expected 1,24,117,303,19/);
    assert.equal(fs.existsSync(path.join(safeBase, "rev_badrole_1")), false, "Failed bootstrap must roll back RunDir!");
  } finally {
    fs.rmSync(fakeBin, { recursive: true, force: true });
    fs.rmSync(safeBase, { recursive: true, force: true });
  }
});

test("Cleanup and Status require explicit RunMarker", () => {
  for (const mode of ["Cleanup", "Status"]) {
    const r = runPs(["-Mode", mode]);
    assert.notEqual(r.status, 0);
    assert.match(r.stdout + r.stderr, /-RunMarker is required/);
  }
});
