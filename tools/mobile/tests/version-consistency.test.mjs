import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../../..");

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

test("Single mobile version & versionCode consistency across configs, workflow & runners", () => {
  const famPkg = JSON.parse(read("apps/family-mobile/package.json"));
  const stfPkg = JSON.parse(read("apps/staff-mobile/package.json"));
  assert.equal(famPkg.version, stfPkg.version, "Family and Staff package versions must match");
  const ver = famPkg.version;
  assert.match(ver, /^\d+\.\d+\.\d+$/);

  const famCfg = read("apps/family-mobile/app.config.ts");
  const stfCfg = read("apps/staff-mobile/app.config.ts");
  const famVc = famCfg.match(/versionCode:\s*(\d+)/)?.[1];
  const stfVc = stfCfg.match(/versionCode:\s*(\d+)/)?.[1];
  const famBn = famCfg.match(/buildNumber:\s*"(\d+)"/)?.[1];
  const stfBn = stfCfg.match(/buildNumber:\s*"(\d+)"/)?.[1];
  assert.ok(famVc && Number(famVc) >= 9, "Expected monotonic versionCode >= 9");
  assert.equal(famVc, stfVc);
  assert.equal(famBn, famVc);
  assert.equal(stfBn, stfVc);
  assert.match(famCfg, new RegExp(`version:\\s*"${ver.replace(/\./g, "\\.")}"`));
  assert.match(stfCfg, new RegExp(`version:\\s*"${ver.replace(/\./g, "\\.")}"`));

  assert.match(read("apps/family-mobile/src/config.ts"), new RegExp(`\\|\\|\\s*"${ver.replace(/\./g, "\\.")}"`));
  assert.match(read("apps/staff-mobile/src/config.ts"), new RegExp(`\\|\\|\\s*"${ver.replace(/\./g, "\\.")}"`));

  const wf = read(".github/workflows/mobile-native.yml");
  assert.match(wf, new RegExp(`v${ver.replace(/\./g, "\\.")}`));
  assert.match(wf, new RegExp(`versionCode\\s+${famVc}`));

  const bashRunner = read("tools/mobile/run-ci-n25-android.sh");
  assert.match(bashRunner, new RegExp(`skp-family-mobile-isolated-v${ver.replace(/\./g, "\\.")}\\.apk`));
  assert.match(bashRunner, new RegExp(`skp-staff-mobile-isolated-v${ver.replace(/\./g, "\\.")}\\.apk`));

  const stgBuild = read("tools/mobile/build-android-staging.ps1");
  const stgInst = read("tools/mobile/install-android-staging-usb.ps1");
  assert.match(stgBuild, new RegExp(`v${ver.replace(/\./g, "\\.")}`));
  assert.match(stgInst, new RegExp(`v${ver.replace(/\./g, "\\.")}`));
  assert.doesNotMatch(stgBuild, /if\s*\(\$aapt2\)/, "build-android-staging.ps1 must fail closed when aapt2 is missing!");
});
