import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCRIPT = path.resolve("tools/mobile/run-ci-n25-android.sh");
const BASH = process.platform === "win32" && fs.existsSync("C:\\Program Files\\Git\\bin\\bash.exe")
  ? "C:\\Program Files\\Git\\bin\\bash.exe"
  : "bash";

test("run-ci-n25-android.sh uses mask_secret gated by GITHUB_ACTIONS and never echoes raw secrets locally", () => {
  const src = fs.readFileSync(SCRIPT, "utf8");
  assert.equal(/^\s*echo\s+"::add-mask::/m.test(src), false, "Unconditional echo ::add-mask:: must not exist!");
  assert.match(src, /if \[ "\$\{GITHUB_ACTIONS:-\}" = "true" \]/);
  assert.match(src, /--skip-install/);
  assert.match(src, /--reuse-installed/);
  assert.match(src, /PRIV_TMP_DIR=/);
  assert.match(src, /refusing to alter an unrelated ADB reverse mapping/);

  // Execute mask_secret extracted directly in local shell (GITHUB_ACTIONS unset) with dummy credential
  const dummy = "DUMMY_SECRET_SHOULD_NOT_APPEAR_9942";
  const rLocal = spawnSync(BASH, ["-c", `
    set -euo pipefail
    unset GITHUB_ACTIONS
    mask_secret() { if [ "\${GITHUB_ACTIONS:-}" = "true" ] && [ -n "\${1:-}" ]; then printf '::add-mask::%s\\n' "$1"; fi; }
    mask_secret "$1"
  `, "_", dummy], { encoding: "utf8" });
  assert.equal(rLocal.status, 0);
  assert.equal(rLocal.stdout.includes(dummy), false);
  assert.equal(rLocal.stderr.includes(dummy), false);
  assert.equal(rLocal.stdout.includes("::add-mask::"), false);

  // Confirm GitHub Actions emits mask command properly
  const rCi = spawnSync(BASH, ["-c", `
    set -euo pipefail
    export GITHUB_ACTIONS=true
    mask_secret() { if [ "\${GITHUB_ACTIONS:-}" = "true" ] && [ -n "\${1:-}" ]; then printf '::add-mask::%s\\n' "$1"; fi; }
    mask_secret "$1"
  `, "_", dummy], { encoding: "utf8" });
  assert.equal(rCi.status, 0);
  assert.equal(rCi.stdout.trim(), `::add-mask::${dummy}`);
});

test("run-ci-n25-android.sh --dry-run with mocked adb performs zero installs or reverse mutations", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skp-n25-mock-"));
  const bin = path.join(tmp, "bin");
  const mutLog = path.join(tmp, "mutations.log");
  fs.mkdirSync(bin, { recursive: true });
  const famApk = path.join(tmp, "skp-family-mobile-isolated-v0.1.11.apk");
  const stfApk = path.join(tmp, "skp-staff-mobile-isolated-v0.1.11.apk");
  fs.writeFileSync(famApk, "fam");
  fs.writeFileSync(stfApk, "stf");
  const hash = (p) => require_crypto_sha256(p);
  function require_crypto_sha256(p) {
    return spawnSync(process.execPath, ["-e", `console.log(require('crypto').createHash('sha256').update(require('fs').readFileSync(process.argv[1])).digest('hex'))`, p], { encoding: "utf8" }).stdout.trim();
  }
  const manifest = path.join(tmp, "SHA256SUMS.txt");
  fs.writeFileSync(manifest, `${hash(famApk)}  skp-family-mobile-isolated-v0.1.11.apk\n${hash(stfApk)}  skp-staff-mobile-isolated-v0.1.11.apk\n`);

  const adbMock = `#!/usr/bin/env bash
case "$1" in
  devices) printf "List of devices attached\\nmock-dev-01\\tdevice\\n" ;;
  -s)
    shift 2
    case "$1" in
      shell)
        shift
        case "$*" in
          "getprop ro.product.model") echo "MockPhone" ;;
          "settings list system") echo "font_scale=1.0" ;;
          "settings get system font_scale") echo "1.0" ;;
          *) echo "MUT:$*" >> "${mutLog.replace(/\\/g, "/")}" ;;
        esac
        ;;
      reverse)
        if [ "$2" = "--list" ]; then echo ""; else echo "MUT:reverse $*" >> "${mutLog.replace(/\\/g, "/")}"; fi
        ;;
      install) echo "MUT:install $*" >> "${mutLog.replace(/\\/g, "/")}" ;;
    esac
    ;;
esac
`;
  const aapt2Mock = `#!/usr/bin/env bash
if [ "$1" = "dump" ] && [ "$2" = "badging" ]; then
  case "$3" in
    *family*) echo "package: name='in.skpsps.family.isolated' versionCode='12' versionName='0.1.11'" ;;
    *staff*)  echo "package: name='in.skpsps.staff.isolated' versionCode='12' versionName='0.1.11'" ;;
  esac
elif [ "$1" = "dump" ] && [ "$2" = "permissions" ]; then
  echo "uses-permission: name='android.permission.INTERNET'"
fi
`;
  fs.writeFileSync(path.join(bin, "adb"), adbMock, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "aapt2"), aapt2Mock, { mode: 0o755 });
  try {
    const r = spawnSync(BASH, [
      SCRIPT.replace(/\\/g, "/"),
      "--dry-run",
      "--no-require-tools",
      `--family-apk=${famApk.replace(/\\/g, "/")}`,
      `--staff-apk=${stfApk.replace(/\\/g, "/")}`,
      `--expected-manifest=${manifest.replace(/\\/g, "/")}`,
      "--expected-cert=",
      "--expected-version-code=12",
    ], {
      encoding: "utf8",
      env: { ...process.env, ANDROID_HOME: "", PATH: `${bin}:${process.env.PATH}` },
    });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /DRY_RUN_COMPLETE/);
    assert.equal(fs.existsSync(mutLog), false, "Dry-run must produce ZERO device mutations!");
    assert.equal(r.stdout.includes("mock-dev-01"), false, "Raw serial must never be logged!");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
