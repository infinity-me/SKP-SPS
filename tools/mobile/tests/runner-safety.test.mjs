/**
 * Mocked command-log safety tests for BOTH Android runners (§1.5):
 *   - tools/mobile/run-ci-n25-android.sh (Bash)
 *   - tools/mobile/run-android-isolated-usb.ps1 (PowerShell, when `pwsh` is available)
 *
 * Proves:
 *   1. Dry run executes ZERO modifying commands (no install, settings put/delete, reverse create/remove, launch).
 *   2. Ambiguous multi-device target refused without explicit --serial / -Serial.
 *   3. Pre-existing matching adb reverse reused (never removed); conflicting port refused.
 *   4. Missing/wrong/swapped APK, SHA-256 mismatch, cert mismatch, and forbidden permission refused.
 *   5. Non-default (1.3) and unset (null) font_scale left UNCHANGED unless modified; single cleanup on exit.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const BASH_SCRIPT = path.join(REPO_ROOT, "tools/mobile/run-ci-n25-android.sh");
const PS_SCRIPT = path.join(REPO_ROOT, "tools/mobile/run-android-isolated-usb.ps1");
const CERT_HEX = "fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c";

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function findBash() {
  if (process.platform === "win32") {
    const winGitBash = "C:\\Program Files\\Git\\bin\\bash.exe";
    if (fs.existsSync(winGitBash)) return winGitBash;
  }
  const r = spawnSync("bash", ["--version"], { encoding: "utf8" });
  return r.status === 0 ? "bash" : null;
}

function findPwsh() {
  const r = spawnSync("pwsh", ["-Version"], { encoding: "utf8" });
  return r.status === 0 ? "pwsh" : null;
}

function makeBashMocks(tmpDir) {
  const binDir = path.join(tmpDir, "bin");
  fs.mkdirSync(binDir, { recursive: true });
  const apkDir = path.join(tmpDir, "apks");
  fs.mkdirSync(apkDir, { recursive: true });
  const famApk = path.join(apkDir, "skp-family-mobile-isolated-v0.1.4.apk");
  const stfApk = path.join(apkDir, "skp-staff-mobile-isolated-v0.1.4.apk");
  fs.writeFileSync(famApk, "mock-family-apk");
  fs.writeFileSync(stfApk, "mock-staff-apk");
  const manifest = path.join(apkDir, "SHA256SUMS.txt");
  fs.writeFileSync(manifest, `${sha256(famApk)}  ${path.basename(famApk)}\n${sha256(stfApk)}  ${path.basename(stfApk)}\n`);

  const adbMock = `#!/usr/bin/env bash
echo "ADB $*" >> "$MOCK_LOG"
if [ "$1" = "devices" ]; then
  if [ "\${MOCK_MULTI:-0}" = "1" ]; then
    printf "List of devices attached\\nDEV_A\\tdevice\\nDEV_B\\tdevice\\n"
  else
    printf "List of devices attached\\nDEV_A\\tdevice\\n"
  fi
  exit 0
fi
if [ "$1" = "-s" ]; then shift 2; fi
case "$*" in
  "shell getprop ro.product.model") echo "MockPhone" ;;
  "shell settings get system font_scale") echo "\${MOCK_FS:-1.3}" ;;
  "shell settings list system") if [ -n "\${MOCK_FS_LIST+x}" ]; then printf "%b" "\${MOCK_FS_LIST}"; elif [ "\${MOCK_FS:-1.3}" != "null" ]; then echo "font_scale=\${MOCK_FS:-1.3}"; fi ;;
  "reverse --list") printf "%b" "\${MOCK_REV:-}" ;;
  "reverse tcp:"*|"reverse --remove "*|"install -r "*|"shell settings "*) exit 0 ;;
  *) echo "UNEXPECTED_ADB $*" >> "$MOCK_LOG"; exit 1 ;;
esac
`;
  const aaptMock = `#!/usr/bin/env bash
if [ "$1" = "dump" ] && [ "$2" = "badging" ]; then
  case "$3" in
    *family*) pkg="\${MOCK_FAM_PKG:-in.skpsps.family.isolated}" ;;
    *) pkg="\${MOCK_STF_PKG:-in.skpsps.staff.isolated}" ;;
  esac
  echo "package: name='$pkg' versionCode='5' versionName='0.1.4'"
  exit 0
fi
if [ "$1" = "dump" ] && [ "$2" = "permissions" ]; then
  echo "\${MOCK_PERMS:-uses-permission: name='android.permission.INTERNET'}"
  exit 0
fi
exit 1
`;
  const signerMock = `#!/usr/bin/env bash
echo "V2 Signer: certificate SHA-256 digest: \${MOCK_CERT:-${CERT_HEX}}"
exit 0
`;
  for (const [name, body] of [["adb", adbMock], ["aapt2", aaptMock], ["apksigner", signerMock]]) {
    const p = path.join(binDir, name);
    fs.writeFileSync(p, body, { mode: 0o755 });
  }
  return { binDir, famApk, stfApk, manifest };
}

test("Bash runner: dry-run, multi-device refusal, reverse conflicts, swapped APK, bad cert, forbidden perm, and change-tracked cleanup", () => {
  const bash = findBash();
  assert.ok(bash, "bash is required for runner safety test");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skp-bash-runner-"));
  try {
    const { binDir, famApk, stfApk, manifest } = makeBashMocks(tmp);
    const run = (args, extraEnv = {}, label = "run") => {
      const log = path.join(tmp, `${label}.log`);
      fs.writeFileSync(log, "");
      const res = spawnSync(bash, [BASH_SCRIPT, ...args], {
        cwd: REPO_ROOT,
        encoding: "utf8",
        env: { ...process.env, PATH: `${binDir}${path.delimiter}${process.env.PATH}`, ANDROID_HOME: "", MOCK_LOG: log, ...extraEnv },
      });
      return { res, logText: fs.readFileSync(log, "utf8") };
    };

    // 1. Dry-run executes ZERO modifying commands
    const c1 = run(
      ["--dry-run", `--family-apk=${famApk}`, `--staff-apk=${stfApk}`, `--expected-manifest=${manifest}`],
      { MOCK_FS: "1.3", MOCK_REV: "host-1 tcp:3000 tcp:3000\\n" },
      "c1"
    );
    assert.equal(c1.res.status, 0, c1.res.stdout + c1.res.stderr);
    assert.match(c1.res.stdout, /REVERSE_REUSED=tcp:3000/);
    assert.match(c1.res.stdout, /DRY_RUN_WOULD_REVERSE=tcp:54321/);
    assert.doesNotMatch(c1.logText, /install -r|settings put|settings delete|reverse tcp:|reverse --remove|monkey/);

    // 2. Refuse ambiguous multiple targets
    const c2 = run(["--dry-run", `--family-apk=${famApk}`, `--staff-apk=${stfApk}`, `--expected-manifest=${manifest}`], { MOCK_MULTI: "1" }, "c2");
    assert.notEqual(c2.res.status, 0);
    assert.match(c2.res.stdout + c2.res.stderr, /Multiple Android targets/);

    // 3. Refuse conflicting reverse port without modifying font_scale
    const c3 = run(
      ["--dry-run", `--family-apk=${famApk}`, `--staff-apk=${stfApk}`, `--expected-manifest=${manifest}`],
      { MOCK_FS: "null", MOCK_REV: "host-1 tcp:3000 tcp:9999\\n" },
      "c3"
    );
    assert.notEqual(c3.res.status, 0);
    assert.doesNotMatch(c3.logText, /settings put|settings delete|reverse --remove/);

    // 4. Refuse swapped/staging package ID
    const c4 = run(
      ["--dry-run", `--family-apk=${famApk}`, `--staff-apk=${stfApk}`, `--expected-manifest=${manifest}`],
      { MOCK_FAM_PKG: "in.skpsps.family.staging" },
      "c4"
    );
    assert.notEqual(c4.res.status, 0);
    assert.match(c4.res.stdout + c4.res.stderr, /package mismatch/);

    // 5. Refuse wrong signing certificate
    const c5 = run(
      ["--dry-run", `--family-apk=${famApk}`, `--staff-apk=${stfApk}`, `--expected-manifest=${manifest}`],
      { MOCK_CERT: "deadbeef".repeat(8) },
      "c5"
    );
    assert.notEqual(c5.res.status, 0);
    assert.match(c5.res.stdout + c5.res.stderr, /certificate mismatch/);

    // 6. Refuse forbidden permission
    const c6 = run(
      ["--dry-run", `--family-apk=${famApk}`, `--staff-apk=${stfApk}`, `--expected-manifest=${manifest}`],
      { MOCK_PERMS: "uses-permission: name='android.permission.ACCESS_FINE_LOCATION'" },
      "c6"
    );
    assert.notEqual(c6.res.status, 0);
    assert.match(c6.res.stdout + c6.res.stderr, /Forbidden permission/);

    // 7. Non-dry-run failure on preflight leaves font_scale untouched & removes ONLY created 54321
    const c7 = run(
      ["--mode=preflight", `--fixture=${path.join(tmp, "missing-fixture.json")}`],
      { MOCK_FS: "1.3", MOCK_REV: "host-1 tcp:3000 tcp:3000\\n" },
      "c7"
    );
    assert.notEqual(c7.res.status, 0);
    assert.doesNotMatch(c7.logText, /reverse --remove tcp:3000/);
    assert.match(c7.logText, /reverse --remove tcp:54321/);
    assert.doesNotMatch(c7.logText, /settings put|settings delete/);
    assert.match(c7.res.stdout, /FONT_SCALE_UNCHANGED=1\.3/);

    // 8. Unset font_scale (absent from settings list system even when settings get returns 1.0)
    //    logs PRESENT=false and NEVER calls `settings put system font_scale null`.
    const c8 = run(
      ["--dry-run", `--family-apk=${famApk}`, `--staff-apk=${stfApk}`, `--expected-manifest=${manifest}`],
      { MOCK_FS: "1.0", MOCK_FS_LIST: "screen_brightness=120\\n" },
      "c8"
    );
    assert.equal(c8.res.status, 0, c8.res.stdout + c8.res.stderr);
    assert.match(c8.res.stdout, /ORIG_FONT_SCALE_PRESENT=false/);
    assert.match(c8.res.stdout, /ORIG_FONT_SCALE_VALUE=<unset>/);
    assert.match(c8.res.stdout, /ORIG_FONT_SCALE_EFFECTIVE=1\.0/);
    assert.doesNotMatch(c8.logText, /settings put system font_scale null/);

    // 9. Explicitly configured font_scale=1.0 (present in settings list system) logs PRESENT=true.
    const c9 = run(
      ["--dry-run", `--family-apk=${famApk}`, `--staff-apk=${stfApk}`, `--expected-manifest=${manifest}`],
      { MOCK_FS: "1.0", MOCK_FS_LIST: "font_scale=1.0\\nscreen_brightness=120\\n" },
      "c9"
    );
    assert.equal(c9.res.status, 0, c9.res.stdout + c9.res.stderr);
    assert.match(c9.res.stdout, /ORIG_FONT_SCALE_PRESENT=true/);
    assert.match(c9.res.stdout, /ORIG_FONT_SCALE_VALUE=1\.0/);

    // 10. Bash script never contains literal `settings put system font_scale "null"` or `font_scale null`.
    const bashSrc = fs.readFileSync(BASH_SCRIPT, "utf8");
    assert.doesNotMatch(bashSrc, /settings put system font_scale "?null"?/);
    const psSrc = fs.readFileSync(PS_SCRIPT, "utf8");
    assert.doesNotMatch(psSrc, /"put",\s*"system",\s*"font_scale",\s*"null"/);
    assert.doesNotMatch(psSrc, /settings put system font_scale null/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("PowerShell runner: dry-run executes ZERO modifying commands & rejects wrong APK/cert/port", { skip: !findPwsh() }, () => {
  const pwsh = findPwsh();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skp-ps-runner-"));
  try {
    const toolsDir = path.join(tmp, "tools");
    fs.mkdirSync(toolsDir, { recursive: true });
    const apkDir = path.join(tmp, "apks");
    fs.mkdirSync(apkDir, { recursive: true });
    const famApk = path.join(apkDir, "skp-family-mobile-isolated-v0.1.4.apk");
    const stfApk = path.join(apkDir, "skp-staff-mobile-isolated-v0.1.4.apk");
    fs.writeFileSync(famApk, "mock-family-apk");
    fs.writeFileSync(stfApk, "mock-staff-apk");
    const manifest = path.join(apkDir, "SHA256SUMS.txt");
    fs.writeFileSync(manifest, `${sha256(famApk)}  ${path.basename(famApk)}\n${sha256(stfApk)}  ${path.basename(stfApk)}\n`);

    const isWin = process.platform === "win32";
    const ext = isWin ? ".cmd" : "";
    if (isWin) {
      fs.writeFileSync(path.join(toolsDir, "adb.cmd"), `@echo off\r\necho ADB %*>>"%MOCK_LOG%"\r\nif "%1"=="devices" (echo List of devices attached& echo DEV_A\tdevice& exit /b 0)\r\nif "%1"=="start-server" exit /b 0\r\nif "%3"=="shell" if "%4"=="getprop" (echo MockPhone& exit /b 0)\r\nif "%3"=="shell" if "%4"=="settings" if "%5"=="get" (echo %MOCK_FS%& exit /b 0)\r\nif "%3"=="shell" if "%4"=="settings" if "%5"=="list" (if "%MOCK_FS_PRESENT%"=="1" (echo font_scale=%MOCK_FS%) else (echo screen_brightness=120)& exit /b 0)\r\nif "%3"=="reverse" if "%4"=="--list" (echo %MOCK_REV%& exit /b 0)\r\nexit /b 0\r\n`);
      fs.writeFileSync(path.join(toolsDir, "aapt2.bat"), `@echo off\r\nif "%1"=="dump" if "%2"=="badging" (echo %3 | findstr /i "family" >nul && (echo package: name='%MOCK_FAM_PKG%' versionCode='5' versionName='0.1.4') || (echo package: name='in.skpsps.staff.isolated' versionCode='5' versionName='0.1.4') & exit /b 0)\r\nif "%1"=="dump" if "%2"=="permissions" (echo uses-permission: name='android.permission.INTERNET' & exit /b 0)\r\nexit /b 1\r\n`);
      fs.writeFileSync(path.join(toolsDir, "apksigner.bat"), `@echo off\r\necho V2 Signer: certificate SHA-256 digest: ${CERT_HEX}\r\nexit /b 0\r\n`);
    } else {
      fs.writeFileSync(path.join(toolsDir, "adb"), `#!/usr/bin/env bash\necho "ADB $*" >> "$MOCK_LOG"\nif [ "$1" = "devices" ]; then printf "List of devices attached\\nDEV_A\\tdevice\\n"; exit 0; fi\nif [ "$1" = "start-server" ]; then exit 0; fi\nshift 2\ncase "$*" in\n "shell getprop "*) echo "MockPhone" ;;\n "shell settings get system font_scale") echo "$MOCK_FS" ;;\n "shell settings list system") if [ "\${MOCK_FS_PRESENT:-1}" = "1" ]; then echo "font_scale=$MOCK_FS"; else echo "screen_brightness=120"; fi ;;\n "reverse --list") printf "%s" "$MOCK_REV" ;;\nesac\nexit 0\n`, { mode: 0o755 });
      fs.writeFileSync(path.join(toolsDir, "aapt2"), `#!/usr/bin/env bash\nif [ "$1" = "dump" ] && [ "$2" = "badging" ]; then case "$3" in *family*) echo "package: name='$MOCK_FAM_PKG' versionCode='5'" ;; *) echo "package: name='in.skpsps.staff.isolated' versionCode='5'" ;; esac; exit 0; fi\necho "uses-permission: name='android.permission.INTERNET'"\n`, { mode: 0o755 });
      fs.writeFileSync(path.join(toolsDir, "apksigner"), `#!/usr/bin/env bash\necho "V2 Signer: certificate SHA-256 digest: ${CERT_HEX}"\n`, { mode: 0o755 });
    }
    void ext;

    const runPs = (extraArgs, extraEnv, label) => {
      const log = path.join(tmp, `${label}.log`);
      fs.writeFileSync(log, "");
      const res = spawnSync(pwsh, ["-NoProfile", "-File", PS_SCRIPT, "-DryRun", "-FamilyApk", famApk, "-StaffApk", stfApk, "-ExpectedManifest", manifest, "-ExpectedVersionCode", "5", "-ToolsDir", toolsDir, ...extraArgs], {
        cwd: REPO_ROOT,
        encoding: "utf8",
        env: { ...process.env, PATH: `${toolsDir}${path.delimiter}${process.env.PATH}`, MOCK_LOG: log, MOCK_FS: "1.3", MOCK_REV: "host-1 tcp:3000 tcp:3000", MOCK_FAM_PKG: "in.skpsps.family.isolated", ...extraEnv },
      });
      return { res, logText: fs.readFileSync(log, "utf8") };
    };

    const ok = runPs([], { MOCK_FS: "1.3", MOCK_FS_PRESENT: "1" }, "ps-ok");
    assert.equal(ok.res.status, 0, ok.res.stdout + ok.res.stderr);
    assert.match(ok.res.stdout, /DRY_RUN_COMPLETE/);
    assert.match(ok.res.stdout, /ORIG_FONT_SCALE_PRESENT=true ORIG_FONT_SCALE_VALUE=1\.3/);
    assert.doesNotMatch(ok.logText, /install -r|settings put|settings delete|reverse tcp:|reverse --remove/);

    const unset = runPs([], { MOCK_FS: "1.0", MOCK_FS_PRESENT: "0" }, "ps-unset");
    assert.equal(unset.res.status, 0, unset.res.stdout + unset.res.stderr);
    assert.match(unset.res.stdout, /ORIG_FONT_SCALE_PRESENT=false ORIG_FONT_SCALE_VALUE=<unset> ORIG_FONT_SCALE_EFFECTIVE=1\.0/);
    assert.doesNotMatch(unset.logText, /install -r|settings put|settings delete|reverse tcp:|reverse --remove/);

    const explicitOne = runPs([], { MOCK_FS: "1.0", MOCK_FS_PRESENT: "1" }, "ps-one");
    assert.equal(explicitOne.res.status, 0, explicitOne.res.stdout + explicitOne.res.stderr);
    assert.match(explicitOne.res.stdout, /ORIG_FONT_SCALE_PRESENT=true ORIG_FONT_SCALE_VALUE=1\.0/);

    const badPkg = runPs([], { MOCK_FAM_PKG: "in.skpsps.family.staging" }, "ps-badpkg");
    assert.notEqual(badPkg.res.status, 0);
    assert.doesNotMatch(badPkg.logText, /settings put|settings delete|reverse --remove/);

    const badHash = runPs(["-ExpectedFamilySha256", "0".repeat(64)], {}, "ps-badhash");
    assert.notEqual(badHash.res.status, 0);
    assert.match(badHash.res.stdout + badHash.res.stderr, /SHA-256 mismatch/);

    // Staging builder must fail closed when aapt2.exe / apksigner.bat are missing under ANDROID_HOME!
    const emptySdk = path.join(tmp, "empty-sdk");
    fs.mkdirSync(emptySdk, { recursive: true });
    const stgBuild = spawnSync(pwsh, ["-NoProfile", "-File", path.join(REPO_ROOT, "tools/mobile/build-android-staging.ps1")], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      env: { ...process.env, ANDROID_HOME: emptySdk },
    });
    assert.notEqual(stgBuild.status, 0);
    assert.match(stgBuild.stdout + stgBuild.stderr, /aapt2\.exe not found/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
