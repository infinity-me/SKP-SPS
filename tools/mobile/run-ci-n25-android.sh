#!/usr/bin/env bash
set -euo pipefail
set +x
export PATH="$HOME/.maestro/bin:$PATH"
export MAESTRO_CLI_NO_ANALYTICS=1

DRY_RUN=0
EXPLICIT_SERIAL="${ANDROID_SERIAL:-}"
FAMILY_APK="artifacts/android-isolated/skp-family-mobile-isolated-v0.1.3.apk"
STAFF_APK="artifacts/android-isolated/skp-staff-mobile-isolated-v0.1.3.apk"

for ARG in "$@"; do
  case "$ARG" in
    --dry-run) DRY_RUN=1 ;;
    --serial=*) EXPLICIT_SERIAL="${ARG#--serial=}" ;;
    --family-apk=*) FAMILY_APK="${ARG#--family-apk=}" ;;
    --staff-apk=*) STAFF_APK="${ARG#--staff-apk=}" ;;
  esac
done

mkdir -p artifacts/android-isolated/screenshots

# ── 1. Single explicit device target (never logs raw serial!) ────────────────
mapfile -t DEV_LIST < <(adb devices | awk 'NR>1 && $2=="device"{print $1}')
if [ "${#DEV_LIST[@]}" -eq 0 ]; then
  echo "ABORT: No authorised Android device/emulator connected."
  exit 1
fi
if [ "${#DEV_LIST[@]}" -gt 1 ] && [ -z "$EXPLICIT_SERIAL" ]; then
  echo "ABORT: Multiple Android targets connected. Specify --serial or ANDROID_SERIAL."
  exit 1
fi
TARGET_SERIAL="${EXPLICIT_SERIAL:-${DEV_LIST[0]}}"
FOUND_TARGET=0
for D in "${DEV_LIST[@]}"; do
  if [ "$D" = "$TARGET_SERIAL" ]; then FOUND_TARGET=1; fi
done
if [ "$FOUND_TARGET" -ne 1 ]; then
  echo "ABORT: Requested Android target is not connected/authorised."
  exit 1
fi
TARGET_HASH="$(printf '%s' "$TARGET_SERIAL" | sha256sum | cut -c1-8)"
TARGET_MODEL="$(adb -s "$TARGET_SERIAL" shell getprop ro.product.model 2>/dev/null | tr -d '\r' || echo unknown)"
echo "TARGET_MODEL=$TARGET_MODEL TARGET_HASH=$TARGET_HASH (raw serial withheld)"

adb_t() { adb -s "$TARGET_SERIAL" "$@"; }

# ── 2. Record initial font_scale (incl. unset/null) & reverse tunnels ────────
ORIG_FS="$(adb_t shell settings get system font_scale 2>/dev/null | tr -d '\r' || echo "")"
ORIG_REV="$(adb_t reverse --list 2>/dev/null | tr -d '\r' || true)"
CREATED_PORTS=()
echo "ORIG_FONT_SCALE=${ORIG_FS:-<empty>}"

restore_device() {
  for P in "${CREATED_PORTS[@]:-}"; do
    [ -n "$P" ] && adb_t reverse --remove "tcp:$P" >/dev/null 2>&1 || true
  done
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "DRY_RUN_NO_DEVICE_CHANGES=true"
    return
  fi
  if [ "$ORIG_FS" = "null" ] || [ -z "$ORIG_FS" ]; then
    adb_t shell settings delete system font_scale >/dev/null 2>&1 || true
  else
    adb_t shell settings put system font_scale "$ORIG_FS" >/dev/null 2>&1 || true
  fi
  local NOW_FS
  if NOW_FS="$(adb_t shell settings get system font_scale 2>/dev/null | tr -d '\r')"; then
    echo "FONT_SCALE_RESTORED=${NOW_FS:-<empty>} (expected=${ORIG_FS:-<empty>})"
  else
    echo "FONT_SCALE_RESTORE_UNVERIFIED: device disconnected. Recover manually with: adb shell settings put system font_scale ${ORIG_FS:-1.0}"
  fi
}
trap restore_device EXIT INT TERM

for PORT in 3000 54321; do
  if echo "$ORIG_REV" | grep -qE "tcp:${PORT}[[:space:]]+tcp:${PORT}$"; then
    echo "REVERSE_REUSED=tcp:${PORT}"
  elif echo "$ORIG_REV" | grep -qE "tcp:${PORT}[[:space:]]+"; then
    echo "ABORT: Conflicting adb reverse mapping already exists on tcp:${PORT}."
    exit 1
  elif [ "$DRY_RUN" -eq 1 ]; then
    echo "DRY_RUN_WOULD_REVERSE=tcp:${PORT}"
  else
    adb_t reverse "tcp:${PORT}" "tcp:${PORT}" >/dev/null
    CREATED_PORTS+=("$PORT")
    echo "REVERSE_CREATED=tcp:${PORT}"
  fi
done

# ── 3. Pre-install APK verification (isolated IDs only; never touch .staging) ─
for PAIR in "in.skpsps.family.isolated:$FAMILY_APK" "in.skpsps.staff.isolated:$STAFF_APK"; do
  EXP_PKG="${PAIR%%:*}"
  APK_FILE="${PAIR#*:}"
  if [ ! -f "$APK_FILE" ]; then
    echo "ABORT: APK missing at $APK_FILE"
    exit 1
  fi
  SHA="$(sha256sum "$APK_FILE" | awk '{print $1}')"
  echo "APK_CANDIDATE pkg=$EXP_PKG sha256=$SHA"
  if [ -n "${ANDROID_HOME:-}" ]; then
    AAPT2="$(ls -d "$ANDROID_HOME"/build-tools/*/aapt2 2>/dev/null | sort -V | tail -n 1 || true)"
    if [ -n "$AAPT2" ]; then
      BADGE="$("$AAPT2" dump badging "$APK_FILE" | sed -n '1p')"
      echo "APK_BADGING $BADGE"
      if ! echo "$BADGE" | grep -q "name='${EXP_PKG}'"; then
        echo "ABORT: APK package mismatch (expected $EXP_PKG)!"
        exit 1
      fi
    fi
  fi
done

if [ "$DRY_RUN" -eq 1 ]; then
  echo "DRY_RUN_COMPLETE: zero installs, zero settings mutated, zero tunnels created."
  exit 0
fi

# ── 4. Host preflight (zero secrets/tokens printed) ──────────────────────────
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
      console.error(`PREFLIGHT_FAIL auth ${key} status=${r.status}`);
      process.exit(1);
    }
    const cr = await fetch(`${api}/api/v1/mobile/capabilities`, {
      headers: { Authorization: `Bearer ${j.access_token}`, "x-skp-app-version": "0.1.3" },
    });
    const cj = await cr.json().catch(() => ({}));
    console.log(`PREFLIGHT_OK ${key}: auth=${r.status} caps=${cr.status} role=${cj.selectedRoleCode || "-"} mfa=${cj.mfa?.currentLevel || "-"}`);
    if (cr.status !== 200) process.exit(1);
  }
})();
'

# Install ONLY .isolated APKs side-by-side (.staging never touched!)
adb_t install -r "$FAMILY_APK"
adb_t install -r "$STAFF_APK"

read_fix() {
  node -e "const f=JSON.parse(require('fs').readFileSync('/tmp/skp-n25-fixture.json','utf8')); console.log($1);"
}
STAFF_EMAIL="$(read_fix 'f.accounts.teacher.email')"
STAFF_PASSWORD="$(read_fix 'f.accounts.teacher.password')"
STAFF_TOTP_SECRET="$(read_fix 'f.accounts.teacher.totpSecret')"
GUARDIAN_EMAIL="$(read_fix 'f.accounts.guardian.email')"
GUARDIAN_PASSWORD="$(read_fix 'f.accounts.guardian.password')"
PUPIL_EMAIL="$(read_fix 'f.accounts.pupilA.email')"
PUPIL_PASSWORD="$(read_fix 'f.accounts.pupilA.password')"
echo "::add-mask::$STAFF_PASSWORD"
echo "::add-mask::$STAFF_TOTP_SECRET"
echo "::add-mask::$GUARDIAN_PASSWORD"
echo "::add-mask::$PUPIL_PASSWORD"

make_totp() {
  node -e "
    const crypto = require('crypto');
    const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const clean = process.argv[1].toUpperCase().replace(/=+\$/,'').replace(/\\s+/g,'');
    let bits = '';
    for (const ch of clean) bits += a.indexOf(ch).toString(2).padStart(5,'0');
    const bytes = [];
    for (let i=0; i+8<=bits.length; i+=8) bytes.push(parseInt(bits.slice(i,i+8),2));
    const ctr = Math.floor(Date.now()/1000/30);
    const b = Buffer.alloc(8);
    b.writeUInt32BE(Math.floor(ctr/0x100000000),0);
    b.writeUInt32BE(ctr>>>0,4);
    const h = crypto.createHmac('sha1', Buffer.from(bytes)).update(b).digest();
    const o = h[h.length-1]&0xf;
    console.log(((h.readUInt32BE(o)&0x7fffffff)%1000000).toString().padStart(6,'0'));
  " "$1"
}

dump_diag() {
  local LABEL="$1"
  echo "=== Sanitised failure diagnostics for ${LABEL} ==="
  adb_t shell uiautomator dump /sdcard/skp-ui-dump.xml >/dev/null 2>&1 || true
  adb_t exec-out cat /sdcard/skp-ui-dump.xml 2>/dev/null | node -e '
    const xml = require("fs").readFileSync(0, "utf8");
    for (const n of (xml.match(/<node [^>]+>/g) || [])) {
      if (/password="true"/.test(n)) continue;
      const rid = (n.match(/resource-id="([^"]*)"/) || [])[1] || "";
      const txt = (n.match(/text="([^"]*)"/) || [])[1] || "";
      const cd = (n.match(/content-desc="([^"]*)"/) || [])[1] || "";
      const safeTxt = /@/.test(txt) ? "<redacted-email>" : txt;
      if (rid || safeTxt || cd) console.log(`NODE id="${rid}" text="${safeTxt}" desc="${cd}"`);
    }
  ' | head -n 60 || true
  adb_t shell rm -f /sdcard/skp-ui-dump.xml >/dev/null 2>&1 || true
  tail -n 30 /tmp/next-n25.log 2>/dev/null || true
}

verify_db_stage() {
  local STAGE="$1"
  node --input-type=module -e '
    import fs from "node:fs";
    import assert from "node:assert/strict";
    import { createClient } from "./frontend/node_modules/@supabase/supabase-js/dist/index.mjs";
    const fix = JSON.parse(fs.readFileSync("/tmp/skp-n25-fixture.json", "utf8"));
    const admin = createClient(process.env.LOCAL_SUPABASE_URL, process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const stage = process.argv[1];
    if (stage === "after_staff_1") {
      const { data: att } = await admin.from("attendance_sessions").select("id, state, version").eq("school_id", fix.schoolId).eq("section_id", fix.sectionAId).eq("state", "finalised");
      const { data: alerts } = await admin.from("inbox_messages").select("id").eq("school_id", fix.schoolId).eq("student_id", fix.studentAId);
      const { data: ext } = await admin.from("notification_outbox").select("id").eq("school_id", fix.schoolId).eq("status", "sent");
      const { data: asgs } = await admin.from("assignments").select("id, title, state").eq("school_id", fix.schoolId).eq("title", "Compass N25");
      console.log(`DB_STAGE after_staff_1: finalised=${(att||[]).length} v=${att?.[0]?.version} alerts=${(alerts||[]).length} externalSent=${(ext||[]).length} hwCount=${(asgs||[]).length}`);
      assert.equal((att || []).length, 1);
      assert.equal((alerts || []).length, 1);
      assert.equal((ext || []).length, 0);
      assert.equal((asgs || []).length, 1);
    } else if (stage === "after_family_1") {
      const { data: asg } = await admin.from("assignments").select("id").eq("school_id", fix.schoolId).eq("title", "Compass N25").single();
      const { data: subs } = await admin.from("assignment_submissions").select("id, revision_no, text_body").eq("assignment_id", asg.id).eq("student_id", fix.studentAId).order("revision_no");
      console.log(`DB_STAGE after_family_1: count=${(subs||[]).length} rev=${subs?.[0]?.revision_no} body=${subs?.[0]?.text_body}`);
      assert.equal((subs || []).length, 1);
      assert.equal(subs[0].revision_no, 1);
      assert.equal(subs[0].text_body, "North");
    } else if (stage === "after_staff_2") {
      const { data: asg } = await admin.from("assignments").select("id").eq("school_id", fix.schoolId).eq("title", "Compass N25").single();
      const { data: subs } = await admin.from("assignment_submissions").select("id, revision_no, status, feedback, feedback_released_at").eq("assignment_id", asg.id).eq("student_id", fix.studentAId).order("revision_no");
      console.log(`DB_STAGE after_staff_2: status=${subs?.[0]?.status} released=${Boolean(subs?.[0]?.feedback_released_at)} feedback=${subs?.[0]?.feedback}`);
      assert.equal(subs?.[0]?.status, "returned");
      assert.equal(Boolean(subs?.[0]?.feedback_released_at), true);
      assert.equal(subs?.[0]?.feedback, "Check cardinal direction");
    } else if (stage === "after_family_2") {
      const { data: asg } = await admin.from("assignments").select("id").eq("school_id", fix.schoolId).eq("title", "Compass N25").single();
      const { data: subs } = await admin.from("assignment_submissions").select("revision_no, text_body").eq("assignment_id", asg.id).eq("student_id", fix.studentAId).order("revision_no");
      console.log(`DB_STAGE after_family_2: count=${(subs||[]).length} r1=${subs?.[0]?.text_body} r2=${subs?.[1]?.text_body}`);
      assert.equal((subs || []).length, 2);
      assert.equal(subs[0].revision_no, 1);
      assert.equal(subs[0].text_body, "North");
      assert.equal(subs[1].revision_no, 2);
      assert.equal(subs[1].text_body, "South");
    }
  ' "$STAGE"
}

OVERALL_RC=0
export MAESTRO_DEVICE="$TARGET_SERIAL"

# ── 5. Full N25 Ordered Cross-App School Day (zero app-data clears!) ─────────
# Never screenshot MFA code entry screen!
# Split 1a (login + open MFA card) and 1b (fresh TOTP) so software emulator lag never expires TOTP.
echo "=== N25 Step 1a: Staff Login & Open MFA Card ==="
if maestro --device "$TARGET_SERIAL" test \
  -e STAFF_EMAIL="$STAFF_EMAIL" \
  -e STAFF_PASSWORD="$STAFF_PASSWORD" \
  tests/mobile/maestro-n25-full-staff-1a.yaml; then
  # Wait for a fresh 30s TOTP window if <10s remain in current slice
  REM=$(( 30 - ( $(date +%s) % 30 ) ))
  if [ "$REM" -lt 10 ]; then sleep "$(( REM + 1 ))"; fi
  STAFF_TOTP="$(make_totp "$STAFF_TOTP_SECRET")"
  echo "::add-mask::$STAFF_TOTP"
  echo "=== N25 Step 1b-2: Staff MFA (aal2) + Attendance + Publish Compass N25 ==="
  if maestro --device "$TARGET_SERIAL" test \
    -e STAFF_TOTP="$STAFF_TOTP" \
    tests/mobile/maestro-n25-full-staff-1b.yaml; then
    echo "MAESTRO_N25_STAFF_1=PASS"
    verify_db_stage after_staff_1 || OVERALL_RC=1
  else
    echo "MAESTRO_N25_STAFF_1=FAIL"
    OVERALL_RC=1
    dump_diag "staff-1b"
  fi
else
  echo "MAESTRO_N25_STAFF_1=FAIL"
  OVERALL_RC=1
  dump_diag "staff-1a"
fi

if [ "$OVERALL_RC" -eq 0 ]; then
  echo "=== N25 Step 3-4: Guardian Alert/₹650/Sibling B -> Pupil A Submit North (Rev 1) ==="
  if maestro --device "$TARGET_SERIAL" test \
    -e GUARDIAN_EMAIL="$GUARDIAN_EMAIL" \
    -e GUARDIAN_PASSWORD="$GUARDIAN_PASSWORD" \
    -e PUPIL_EMAIL="$PUPIL_EMAIL" \
    -e PUPIL_PASSWORD="$PUPIL_PASSWORD" \
    tests/mobile/maestro-n25-full-family-1.yaml; then
    echo "MAESTRO_N25_FAMILY_1=PASS"
    verify_db_stage after_family_1 || OVERALL_RC=1
  else
    echo "MAESTRO_N25_FAMILY_1=FAIL"
    OVERALL_RC=1
    dump_diag "family-1"
  fi
fi

if [ "$OVERALL_RC" -eq 0 ]; then
  echo "=== N25 Step 5: Staff Private Note -> Return & Release Guidance ==="
  if maestro --device "$TARGET_SERIAL" test tests/mobile/maestro-n25-full-staff-2.yaml; then
    echo "MAESTRO_N25_STAFF_2=PASS"
    verify_db_stage after_staff_2 || OVERALL_RC=1
  else
    echo "MAESTRO_N25_STAFF_2=FAIL"
    OVERALL_RC=1
    dump_diag "staff-2"
  fi
fi

if [ "$OVERALL_RC" -eq 0 ]; then
  echo "=== N25 Step 6: Pupil A Sees Released Guidance Only -> Submits South (Rev 2) ==="
  if maestro --device "$TARGET_SERIAL" test tests/mobile/maestro-n25-full-family-2.yaml; then
    echo "MAESTRO_N25_FAMILY_2=PASS"
    verify_db_stage after_family_2 || OVERALL_RC=1
  else
    echo "MAESTRO_N25_FAMILY_2=FAIL"
    OVERALL_RC=1
    dump_diag "family-2"
  fi
fi

# ── 6. Distinct Live font_scale Captures (baseline / 1.3 / 1.5 / return / cold 1.3) ──
capture_fs_series() {
  local APP_ID="$1"
  local PREFIX="$2"
  echo "=== Font scale series for ${PREFIX} (${APP_ID}) ==="
  adb_t shell settings put system font_scale 1.0
  adb_t shell monkey -p "$APP_ID" -c android.intent.category.LAUNCHER 1 >/dev/null
  sleep 4
  adb_t exec-out screencap -p > "artifacts/android-isolated/screenshots/${PREFIX}-baseline-10.png"
  adb_t shell settings put system font_scale 1.3
  sleep 4
  adb_t exec-out screencap -p > "artifacts/android-isolated/screenshots/${PREFIX}-live-13.png"
  adb_t shell settings put system font_scale 1.5
  sleep 4
  adb_t exec-out screencap -p > "artifacts/android-isolated/screenshots/${PREFIX}-live-15.png"
  adb_t shell settings put system font_scale 1.0
  sleep 4
  adb_t exec-out screencap -p > "artifacts/android-isolated/screenshots/${PREFIX}-return-10.png"
  # Cold launch at 1.3x control
  adb_t shell am force-stop "$APP_ID"
  adb_t shell settings put system font_scale 1.3
  sleep 2
  adb_t shell monkey -p "$APP_ID" -c android.intent.category.LAUNCHER 1 >/dev/null
  sleep 4
  adb_t exec-out screencap -p > "artifacts/android-isolated/screenshots/${PREFIX}-cold-13.png"
  adb_t shell settings put system font_scale 1.0
}

capture_fs_series "in.skpsps.family.isolated" "family"
capture_fs_series "in.skpsps.staff.isolated" "staff"

exit "$OVERALL_RC"
