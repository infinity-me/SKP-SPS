#!/usr/bin/env bash
set -euo pipefail
set +x
export PATH="$HOME/.maestro/bin:$PATH"
export MAESTRO_CLI_NO_ANALYTICS=1

mkdir -p artifacts/android-isolated/screenshots

restore_device() {
  adb shell settings put system font_scale 1.0 >/dev/null 2>&1 || true
  adb reverse --remove-all >/dev/null 2>&1 || true
}
trap restore_device EXIT

adb reverse tcp:3000 tcp:3000
adb reverse tcp:54321 tcp:54321
echo "=== Active adb reverse tunnels ==="
adb reverse --list || true

echo "=== Host preflight (zero secrets/tokens printed) ==="
node -e '
const fs = require("fs");
(async () => {
  const fix = JSON.parse(fs.readFileSync("/tmp/skp-n25-fixture.json", "utf8"));
  const anon = process.env.LOCAL_SUPABASE_ANON_KEY || "";
  const sb = process.env.LOCAL_SUPABASE_URL || "http://127.0.0.1:54321";
  const api = "http://127.0.0.1:3000";
  for (const key of ["teacher", "guardian", "pupilA"]) {
    const acc = fix.accounts[key];
    const r = await fetch(`${sb}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: anon },
      body: JSON.stringify({ email: acc.email, password: acc.password }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) {
      console.error(`PREFLIGHT_FAIL auth ${key} status=${r.status} err=${j.error_code || j.error || "unknown"}`);
      process.exit(1);
    }
    const cr = await fetch(`${api}/api/v1/mobile/capabilities`, {
      headers: { Authorization: `Bearer ${j.access_token}`, "x-skp-app-version": "0.1.2" },
    });
    const cj = await cr.json().catch(() => ({}));
    let childCount = -1;
    if (key === "guardian") {
      const chR = await fetch(`${api}/api/v1/me/children`, { headers: { Authorization: `Bearer ${j.access_token}` } });
      const chJ = await chR.json().catch(() => ({}));
      childCount = Array.isArray(chJ.items) ? chJ.items.length : -1;
    }
    console.log(`PREFLIGHT_OK ${key}: auth=${r.status} caps=${cr.status} role=${cj.selectedRoleCode || "-"} staff=${JSON.stringify(cj.staffRoles || [])} family=${JSON.stringify(cj.familyModes || [])} mfa=${cj.mfa?.currentLevel || "-"} children=${childCount}`);
    if (cr.status !== 200) {
      console.error(`PREFLIGHT_FAIL caps ${key} status=${cr.status} code=${cj.error?.code || cj.code || "unknown"}`);
      process.exit(1);
    }
  }
})().catch((e) => { console.error("PREFLIGHT_ERR", e.message); process.exit(1); });
'

adb install -r artifacts/android-isolated/skp-family-mobile-isolated-v0.1.2.apk
adb install -r artifacts/android-isolated/skp-staff-mobile-isolated-v0.1.2.apk

STAFF_EMAIL=$(node -e "console.log(JSON.parse(require('fs').readFileSync('/tmp/skp-n25-fixture.json','utf8')).accounts.teacher.email)")
STAFF_PASSWORD=$(node -e "console.log(JSON.parse(require('fs').readFileSync('/tmp/skp-n25-fixture.json','utf8')).accounts.teacher.password)")
GUARDIAN_EMAIL=$(node -e "console.log(JSON.parse(require('fs').readFileSync('/tmp/skp-n25-fixture.json','utf8')).accounts.guardian.email)")
GUARDIAN_PASSWORD=$(node -e "console.log(JSON.parse(require('fs').readFileSync('/tmp/skp-n25-fixture.json','utf8')).accounts.guardian.password)")
PUPIL_EMAIL=$(node -e "console.log(JSON.parse(require('fs').readFileSync('/tmp/skp-n25-fixture.json','utf8')).accounts.pupilA.email)")
PUPIL_PASSWORD=$(node -e "console.log(JSON.parse(require('fs').readFileSync('/tmp/skp-n25-fixture.json','utf8')).accounts.pupilA.password)")

echo "::add-mask::$STAFF_PASSWORD"
echo "::add-mask::$GUARDIAN_PASSWORD"
echo "::add-mask::$PUPIL_PASSWORD"

dump_failure_diag() {
  local LABEL="$1"
  echo "=== Sanitised failure diagnostics for ${LABEL} ==="
  adb exec-out screencap -p > "artifacts/android-isolated/screenshots/fail-${LABEL}.png" || true
  adb shell uiautomator dump /sdcard/skp-ui-dump.xml >/dev/null 2>&1 || true
  adb exec-out cat /sdcard/skp-ui-dump.xml 2>/dev/null | node -e '
    const xml = require("fs").readFileSync(0, "utf8");
    const nodes = xml.match(/<node [^>]+>/g) || [];
    for (const n of nodes) {
      if (/password="true"/.test(n)) continue;
      const rid = (n.match(/resource-id="([^"]*)"/) || [])[1] || "";
      const txt = (n.match(/text="([^"]*)"/) || [])[1] || "";
      const cd = (n.match(/content-desc="([^"]*)"/) || [])[1] || "";
      const safeTxt = /@/.test(txt) ? "<redacted-email>" : txt;
      if (rid || safeTxt || cd) console.log(`NODE id="${rid}" text="${safeTxt}" desc="${cd}"`);
    }
  ' | head -n 60 || true
  adb shell rm -f /sdcard/skp-ui-dump.xml >/dev/null 2>&1 || true
  echo "--- logcat (ReactNativeJS/OkHttp/AndroidRuntime) ---"
  adb logcat -d -s ReactNativeJS:V OkHttp:V AndroidRuntime:E 2>/dev/null | tail -n 50 || true
  echo "--- next-n25.log tail ---"
  tail -n 40 /tmp/next-n25.log 2>/dev/null || true
}

OVERALL_RC=0

echo "=== Running Maestro N25 Isolated Staff Flow ==="
if maestro test \
  -e STAFF_EMAIL="$STAFF_EMAIL" \
  -e STAFF_PASSWORD="$STAFF_PASSWORD" \
  tests/mobile/maestro-n25-isolated-staff.yaml; then
  echo "MAESTRO_N25_STAFF=PASS"
else
  echo "MAESTRO_N25_STAFF=FAIL"
  OVERALL_RC=1
  dump_failure_diag "staff"
fi

echo "=== Running Maestro N25 Isolated Family Flow ==="
if maestro test \
  -e GUARDIAN_EMAIL="$GUARDIAN_EMAIL" \
  -e GUARDIAN_PASSWORD="$GUARDIAN_PASSWORD" \
  -e PUPIL_EMAIL="$PUPIL_EMAIL" \
  -e PUPIL_PASSWORD="$PUPIL_PASSWORD" \
  tests/mobile/maestro-n25-isolated-family.yaml; then
  echo "MAESTRO_N25_FAMILY=PASS"
else
  echo "MAESTRO_N25_FAMILY=FAIL"
  OVERALL_RC=1
  dump_failure_diag "family"
fi

echo "=== Live mid-Activity font_scale 1.0 -> 1.3 -> 1.5 -> 1.0 check (Family) ==="
adb shell monkey -p in.skpsps.family.isolated -c android.intent.category.LAUNCHER 1 >/dev/null
sleep 5
for SCALE in 1.0 1.3 1.5 1.0; do
  adb shell settings put system font_scale "$SCALE"
  sleep 4
  TAG="${SCALE/./}"
  adb exec-out screencap -p > "artifacts/android-isolated/screenshots/family-live-fs-${TAG}.png"
done

echo "=== Cold launch font_scale 1.3 check (Family) ==="
adb shell am force-stop in.skpsps.family.isolated
adb shell settings put system font_scale 1.3
sleep 2
adb shell monkey -p in.skpsps.family.isolated -c android.intent.category.LAUNCHER 1 >/dev/null
sleep 5
adb exec-out screencap -p > "artifacts/android-isolated/screenshots/family-cold-fs-13.png"
adb shell settings put system font_scale 1.0
sleep 2

echo "=== Live mid-Activity font_scale 1.0 -> 1.3 -> 1.5 -> 1.0 check (Staff) ==="
adb shell monkey -p in.skpsps.staff.isolated -c android.intent.category.LAUNCHER 1 >/dev/null
sleep 5
for SCALE in 1.0 1.3 1.5 1.0; do
  adb shell settings put system font_scale "$SCALE"
  sleep 4
  TAG="${SCALE/./}"
  adb exec-out screencap -p > "artifacts/android-isolated/screenshots/staff-live-fs-${TAG}.png"
done

RESTORED=$(adb shell settings get system font_scale | tr -d '\r')
echo "FONT_SCALE_RESTORED=$RESTORED"
exit "$OVERALL_RC"
