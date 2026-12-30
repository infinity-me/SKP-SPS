#!/usr/bin/env bash
set -euo pipefail
set +x
export PATH="$HOME/.maestro/bin:$PATH"

mkdir -p artifacts/android-isolated/screenshots

restore_device() {
  adb shell settings put system font_scale 1.0 >/dev/null 2>&1 || true
  adb reverse --remove-all >/dev/null 2>&1 || true
}
trap restore_device EXIT

adb reverse tcp:3000 tcp:3000
adb reverse tcp:54321 tcp:54321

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

echo "=== Running Maestro N25 Isolated Staff Flow ==="
maestro test \
  -e STAFF_EMAIL="$STAFF_EMAIL" \
  -e STAFF_PASSWORD="$STAFF_PASSWORD" \
  tests/mobile/maestro-n25-isolated-staff.yaml

echo "=== Running Maestro N25 Isolated Family Flow ==="
maestro test \
  -e GUARDIAN_EMAIL="$GUARDIAN_EMAIL" \
  -e GUARDIAN_PASSWORD="$GUARDIAN_PASSWORD" \
  -e PUPIL_EMAIL="$PUPIL_EMAIL" \
  -e PUPIL_PASSWORD="$PUPIL_PASSWORD" \
  tests/mobile/maestro-n25-isolated-family.yaml

echo "=== Live mid-Activity font_scale 1.0 -> 1.3 -> 1.5 -> 1.0 check (Family) ==="
adb shell monkey -p in.skpsps.family.isolated -c android.intent.category.LAUNCHER 1 >/dev/null
sleep 5
for SCALE in 1.0 1.3 1.5 1.0; do
  adb shell settings put system font_scale "$SCALE"
  sleep 4
  TAG="${SCALE/./}"
  adb exec-out screencap -p > "artifacts/android-isolated/screenshots/family-live-fs-${TAG}.png"
done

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
