#!/usr/bin/env bash
set -euo pipefail
set +x
export PATH="$HOME/.maestro/bin:$PATH"
export MAESTRO_CLI_NO_ANALYTICS=1

MODE="full"
EXPLICIT_SERIAL="${ANDROID_SERIAL:-}"
FAMILY_APK="artifacts/android-isolated/skp-family-mobile-isolated-v0.1.11.apk"
STAFF_APK="artifacts/android-isolated/skp-staff-mobile-isolated-v0.1.11.apk"
EXPECTED_MANIFEST="artifacts/android-isolated/SHA256SUMS.txt"
EXPECTED_CERT="${EXPECTED_CERT_SHA256:-fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c}"
EXPECTED_VERSION_CODE=""
RUN_MARKER="${RUN_MARKER:-}"
FIXTURE_PATH="${FIXTURE_PATH:-}"
REQUIRE_TOOLS=1
SKIP_INSTALL=0
REUSE_INSTALLED=0

for ARG in "$@"; do
  case "$ARG" in
    --dry-run) MODE="dry-run" ;;
    --mode=*) MODE="${ARG#--mode=}" ;;
    --serial=*) EXPLICIT_SERIAL="${ARG#--serial=}" ;;
    --family-apk=*) FAMILY_APK="${ARG#--family-apk=}" ;;
    --staff-apk=*) STAFF_APK="${ARG#--staff-apk=}" ;;
    --expected-manifest=*) EXPECTED_MANIFEST="${ARG#--expected-manifest=}" ;;
    --expected-cert=*) EXPECTED_CERT="${ARG#--expected-cert=}" ;;
    --expected-version-code=*) EXPECTED_VERSION_CODE="${ARG#--expected-version-code=}" ;;
    --run-marker=*) RUN_MARKER="${ARG#--run-marker=}" ;;
    --fixture=*) FIXTURE_PATH="${ARG#--fixture=}" ;;
    --skip-install) SKIP_INSTALL=1 ;;
    --reuse-installed) REUSE_INSTALLED=1 ;;
    --no-require-tools) REQUIRE_TOOLS=0 ;;
  esac
done

PRIV_TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/skp-n25-XXXXXX")"
chmod 700 "$PRIV_TMP_DIR" 2>/dev/null || true
if [ -z "$FIXTURE_PATH" ]; then
  FIXTURE_PATH="$PRIV_TMP_DIR/skp-n25-fixture.json"
fi
EXT_FIXTURE_PATH="$PRIV_TMP_DIR/skp-ext-fixture.json"

# Emit GitHub Actions mask commands ONLY inside GitHub Actions (never echo secrets to a local terminal!).
mask_secret() {
  if [ "${GITHUB_ACTIONS:-}" = "true" ] && [ -n "${1:-}" ]; then
    printf '::add-mask::%s\n' "$1"
  fi
}

cleanup_priv_tmp() {
  rm -rf "$PRIV_TMP_DIR" 2>/dev/null || true
}

case "$MODE" in
  dry-run|install-only|preflight|full) ;;
  *) echo "ABORT: Unsupported --mode=$MODE (expected dry-run|install-only|preflight|full)"; exit 1 ;;
esac

mkdir -p artifacts/android-isolated/screenshots

# ── 1. Read-only single explicit device target (never logs raw serial!) ──────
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
echo "TARGET_MODEL=$TARGET_MODEL TARGET_HASH=$TARGET_HASH MODE=$MODE (raw serial withheld)"

adb_t() { adb -s "$TARGET_SERIAL" "$@"; }

read_fs_state() {
  local LIST_OUT="" LIST_OK=0 GET_OUT=""
  if LIST_OUT="$(adb_t shell settings list system 2>/dev/null | tr -d '\r')"; then LIST_OK=1; fi
  GET_OUT="$(adb_t shell settings get system font_scale 2>/dev/null | tr -d '\r' || echo "")"
  FS_PRESENT=0
  FS_VAL=""
  FS_LIST_OK="$LIST_OK"
  FS_EFF="${GET_OUT:-<empty>}"
  if [ "$LIST_OK" -eq 1 ]; then
    local MATCH
    MATCH="$(printf '%s\n' "$LIST_OUT" | sed -n 's/^font_scale=//p' | sed -n '1p')"
    if printf '%s\n' "$LIST_OUT" | grep -q '^font_scale='; then
      FS_PRESENT=1
      FS_VAL="$MATCH"
    fi
  elif [ -n "$GET_OUT" ] && [ "$GET_OUT" != "null" ]; then
    FS_PRESENT=1
    FS_VAL="$GET_OUT"
  fi
}

read_fs_state
ORIG_FS_PRESENT="$FS_PRESENT"
ORIG_FS_VAL="$FS_VAL"
ORIG_FS_EFF="$FS_EFF"
ORIG_REV="$(adb_t reverse --list 2>/dev/null | tr -d '\r' || true)"
echo "ORIG_FONT_SCALE_PRESENT=$([ "$ORIG_FS_PRESENT" -eq 1 ] && echo true || echo false) ORIG_FONT_SCALE_VALUE=$([ "$ORIG_FS_PRESENT" -eq 1 ] && echo "$ORIG_FS_VAL" || echo '<unset>') ORIG_FONT_SCALE_EFFECTIVE=$ORIG_FS_EFF"

PORTS_TO_CREATE=()
if [ "$MODE" = "dry-run" ] || [ "$MODE" = "preflight" ] || [ "$MODE" = "full" ]; then
  for PORT in 3000 54321; do
    if echo "$ORIG_REV" | grep -qE "tcp:${PORT}[[:space:]]+tcp:${PORT}[[:space:]]*$"; then
      echo "REVERSE_REUSED=tcp:${PORT}"
    elif echo "$ORIG_REV" | grep -qE "tcp:${PORT}[[:space:]]+"; then
      echo "ABORT: Conflicting adb reverse mapping already exists on tcp:${PORT}."
      exit 1
    else
      PORTS_TO_CREATE+=("$PORT")
      if [ "$MODE" = "dry-run" ]; then echo "DRY_RUN_WOULD_REVERSE=tcp:${PORT}"; fi
    fi
  done
fi

# ── 2. Pre-install APK verification (isolated IDs, manifest SHA-256, cert, perms) ──
lookup_manifest_hash() {
  local MANIFEST="$1"
  local APK_BASE
  APK_BASE="$(basename "$2")"
  [ -f "$MANIFEST" ] || return 0
  awk -v base="$APK_BASE" '{
    f=$2; sub(/^\*/, "", f); n=split(f, parts, "/");
    if (parts[n]==base) print tolower($1);
  }' "$MANIFEST" | sed -n '1p'
}

find_sdk_tool() {
  local TOOL="$1"
  if command -v "$TOOL" >/dev/null 2>&1; then command -v "$TOOL"; return 0; fi
  if [ -n "${ANDROID_HOME:-}" ] && [ -d "$ANDROID_HOME/build-tools" ]; then
    ls -d "$ANDROID_HOME"/build-tools/*/"$TOOL" 2>/dev/null | sort -V | tail -n 1 || true
  fi
}

if [ "$MODE" != "preflight" ]; then
  AAPT2="$(find_sdk_tool aapt2)"
  APKSIGNER="$(find_sdk_tool apksigner)"
  if [ "$REQUIRE_TOOLS" -eq 1 ] && [ -z "$AAPT2" ]; then
    echo "ABORT: aapt2 not found — refusing unverified APK install."
    exit 1
  fi
  if [ "$REQUIRE_TOOLS" -eq 1 ] && [ -z "$APKSIGNER" ]; then
    echo "ABORT: apksigner not found — refusing unverified APK install."
    exit 1
  fi

  for PAIR in "in.skpsps.family.isolated:$FAMILY_APK" "in.skpsps.staff.isolated:$STAFF_APK"; do
    EXP_PKG="${PAIR%%:*}"
    APK_FILE="${PAIR#*:}"
    if [ ! -f "$APK_FILE" ]; then
      echo "ABORT: APK missing at $APK_FILE"
      exit 1
    fi
    ACTUAL_SHA="$(sha256sum "$APK_FILE" | awk '{h=tolower($1); sub(/^\\/, "", h); print h}')"
    if [ -n "$EXPECTED_MANIFEST" ] && [ -f "$EXPECTED_MANIFEST" ]; then
      EXP_SHA="$(lookup_manifest_hash "$EXPECTED_MANIFEST" "$APK_FILE")"
      if [ -z "$EXP_SHA" ]; then
        echo "ABORT: No manifest SHA-256 entry found for $(basename "$APK_FILE") in $EXPECTED_MANIFEST"
        exit 1
      fi
      if [ "$ACTUAL_SHA" != "$EXP_SHA" ]; then
        echo "ABORT: SHA-256 mismatch for $(basename "$APK_FILE") (expected=$EXP_SHA actual=$ACTUAL_SHA)"
        exit 1
      fi
    elif [ "$MODE" != "dry-run" ] && [ "$REQUIRE_TOOLS" -eq 1 ]; then
      echo "ABORT: Expected SHA256 manifest missing at $EXPECTED_MANIFEST"
      exit 1
    fi

    if [ -n "$AAPT2" ]; then
      # sed -n '1p' avoids SIGPIPE (exit 141) under set -euo pipefail!
      BADGE="$("$AAPT2" dump badging "$APK_FILE" | sed -n '1p')"
      echo "APK_BADGING $BADGE"
      if ! echo "$BADGE" | grep -q "name='${EXP_PKG}'"; then
        echo "ABORT: APK package mismatch (expected $EXP_PKG)!"
        exit 1
      fi
      if [ -n "$EXPECTED_VERSION_CODE" ] && ! echo "$BADGE" | grep -q "versionCode='${EXPECTED_VERSION_CODE}'"; then
        echo "ABORT: APK versionCode mismatch (expected $EXPECTED_VERSION_CODE)!"
        exit 1
      fi
      PERMS="$("$AAPT2" dump permissions "$APK_FILE" || true)"
      for FORBIDDEN in SYSTEM_ALERT_WINDOW READ_EXTERNAL_STORAGE WRITE_EXTERNAL_STORAGE ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION ACCESS_BACKGROUND_LOCATION READ_CONTACTS READ_MEDIA_IMAGES READ_MEDIA_VIDEO; do
        if echo "$PERMS" | grep -q "android.permission.$FORBIDDEN"; then
          echo "ABORT: Forbidden permission android.permission.$FORBIDDEN in $APK_FILE!"
          exit 1
        fi
      done
    fi

    if [ -n "$APKSIGNER" ] && [ -n "$EXPECTED_CERT" ]; then
      CERT_OUT="$("$APKSIGNER" verify --print-certs "$APK_FILE" 2>&1 || { echo "ABORT: apksigner verify failed for $APK_FILE"; exit 1; })"
      if ! echo "$CERT_OUT" | grep -qi "$EXPECTED_CERT"; then
        echo "ABORT: Signing certificate mismatch for $APK_FILE!"
        exit 1
      fi
    fi

    echo "APK_VERIFIED pkg=$EXP_PKG sha256=$ACTUAL_SHA"
  done
fi

# ── 3. Exit read-only dry-run BEFORE registering ANY modifying cleanup! ───────
# Exit cleanly BEFORE mutating device on dry-run; clean up empty private dir too.
if [ "$MODE" = "dry-run" ]; then
  cleanup_priv_tmp
  echo "DRY_RUN_COMPLETE: zero installs, zero settings mutated, zero tunnels created, zero launches."
  exit 0
fi

# ── 4. Modifying path with strict change-tracked single-run cleanup ───────────
CREATED_PORTS=()
CHANGED_FS=0
CLEANED_UP=0
N16_OFFLINE=0

restore_device() {
  if [ "$CLEANED_UP" -eq 1 ]; then return; fi
  CLEANED_UP=1
  if [ "$N16_OFFLINE" -eq 1 ]; then
    adb_t reverse tcp:3000 tcp:3000 >/dev/null 2>&1 || true
    N16_OFFLINE=0
  fi
  for P in "${CREATED_PORTS[@]:-}"; do
    [ -n "$P" ] && adb_t reverse --remove "tcp:$P" >/dev/null 2>&1 || true
  done
  cleanup_priv_tmp
  if [ "$CHANGED_FS" -eq 1 ]; then
    if [ "$ORIG_FS_PRESENT" -eq 0 ] || [ -z "$ORIG_FS_VAL" ] || [ "$ORIG_FS_VAL" = "null" ]; then
      # Key was originally absent — delete it; NEVER write literal "null"!
      adb_t shell settings delete system font_scale >/dev/null 2>&1 || true
      sleep 1
      read_fs_state
      if [ "$FS_LIST_OK" -eq 1 ] && [ "$FS_PRESENT" -eq 0 ]; then
        echo "FONT_SCALE_RESTORED_UNSET=true (effective=$FS_EFF)"
      else
        echo "FONT_SCALE_RESTORE_UNVERIFIED: expected=<unset> present=$([ "$FS_PRESENT" -eq 1 ] && echo true || echo false) value=${FS_VAL:-<empty>} effective=$FS_EFF. Recover manually with: adb shell settings delete system font_scale"
      fi
    else
      adb_t shell settings put system font_scale "$ORIG_FS_VAL" >/dev/null 2>&1 || true
      sleep 1
      read_fs_state
      if [ "$FS_PRESENT" -eq 1 ] && [ "$FS_VAL" = "$ORIG_FS_VAL" ]; then
        echo "FONT_SCALE_RESTORED=$FS_VAL (present=true effective=$FS_EFF)"
      else
        echo "FONT_SCALE_RESTORE_UNVERIFIED: expected=$ORIG_FS_VAL present=$([ "$FS_PRESENT" -eq 1 ] && echo true || echo false) got=${FS_VAL:-<empty>}. Recover manually with: adb shell settings put system font_scale $ORIG_FS_VAL"
      fi
    fi
  else
    echo "FONT_SCALE_UNCHANGED=$([ "$ORIG_FS_PRESENT" -eq 1 ] && echo "$ORIG_FS_VAL" || echo '<unset>') (present=$([ "$ORIG_FS_PRESENT" -eq 1 ] && echo true || echo false) effective=$ORIG_FS_EFF)"
  fi
}
trap restore_device EXIT INT TERM

set_font_scale() {
  local VAL="$1"
  if [ -z "$VAL" ] || [ "$VAL" = "null" ]; then
    echo "ABORT: Refusing to write invalid font_scale='$VAL'!" >&2
    return 1
  fi
  CHANGED_FS=1
  adb_t shell settings put system font_scale "$VAL"
}

if [ "$MODE" = "install-only" ]; then
  adb_t install -r "$FAMILY_APK"
  adb_t install -r "$STAFF_APK"
  echo "INSTALL_ONLY_COMPLETE: Both .isolated APKs installed cleanly (.staging untouched)."
  exit 0
fi

for PORT in "${PORTS_TO_CREATE[@]:-}"; do
  [ -n "$PORT" ] || continue
  adb_t reverse "tcp:$PORT" "tcp:$PORT" >/dev/null
  CREATED_PORTS+=("$PORT")
  echo "REVERSE_CREATED=tcp:$PORT"
done

# ── 5. Host preflight (zero secrets/tokens printed) ──────────────────────────
echo "=== Host preflight (zero secrets/tokens printed) ==="
FIXTURE_PATH="$FIXTURE_PATH" node --input-type=module -e '
import fs from "node:fs";
const fix = JSON.parse(fs.readFileSync(process.env.FIXTURE_PATH, "utf8"));
const anon = process.env.LOCAL_SUPABASE_ANON_KEY || "";
const sb = process.env.LOCAL_SUPABASE_URL || "http://127.0.0.1:54321";
const api = "http://127.0.0.1:3000";
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(sb)) { console.error("ABORT: non-loopback SB"); process.exit(1); }
for (const key of ["teacher", "guardian", "pupilA"]) {
  const acc = fix.accounts[key];
  const isGuard = key === "guardian";
  const loginUrl = isGuard ? `${api}/api/v1/auth/login` : `${api}/api/v1/auth/school-id-login`;
  const loginPayload = isGuard
    ? { entry: "guardian", email: acc.email, password: acc.password, transport: "bearer" }
    : { category: key === "pupilA" ? "student" : "staff", identifier: key === "pupilA" ? acc.registrationNo : acc.teacherId, password: acc.password, transport: "bearer" };
  const r = await fetch(loginUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(loginPayload),
  });
  const j = await r.json().catch(() => ({}));
  const tok = j?.session?.accessToken;
  if (!r.ok || !tok) {
    console.error(`PREFLIGHT_FAIL auth ${key} status=${r.status}`);
    process.exit(1);
  }
  const cr = await fetch(`${api}/api/v1/mobile/capabilities`, {
    headers: { Authorization: `Bearer ${tok}`, "x-skp-app-version": "0.1.11" },
  });
  const cj = await cr.json().catch(() => ({}));
  console.log(`PREFLIGHT_OK ${key}: auth=${r.status} entry=${cj.authEntryMode || "-"} caps=${cr.status} role=${cj.selectedRoleCode || "-"} mfa=${cj.mfa?.currentLevel || "-"}`);
  if (cr.status !== 200) process.exit(1);
}
'

if [ "$MODE" = "preflight" ]; then
  echo "PREFLIGHT_COMPLETE: Device, tunnels, and host loopback verified."
  exit 0
fi

# Install ONLY .isolated APKs side-by-side (or reuse verified matching installed builds; .staging never touched!)
install_or_reuse_isolated() {
  local PKG="$1"
  local APK="$2"
  if [ "$SKIP_INSTALL" -eq 1 ]; then
    echo "APK_INSTALL_SKIPPED pkg=$PKG (--skip-install)"
    return 0
  fi
  if [ "$REUSE_INSTALLED" -eq 1 ] && [ -n "$EXPECTED_VERSION_CODE" ]; then
    local INST_VC
    INST_VC="$(adb_t shell dumpsys package "$PKG" 2>/dev/null | sed -n 's/.*versionCode=\([0-9]*\).*/\1/p' | sed -n '1p' | tr -d '\r')"
    if [ "$INST_VC" = "$EXPECTED_VERSION_CODE" ]; then
      echo "APK_REUSED pkg=$PKG versionCode=$INST_VC"
      return 0
    fi
  fi
  adb_t install -r "$APK"
}
install_or_reuse_isolated "in.skpsps.family.isolated" "$FAMILY_APK"
install_or_reuse_isolated "in.skpsps.staff.isolated" "$STAFF_APK"

read_fix() {
  FIXTURE_PATH="$FIXTURE_PATH" node -e "const f=JSON.parse(require('fs').readFileSync(process.env.FIXTURE_PATH,'utf8')); console.log($1);"
}
STAFF_TEACHER_ID="$(read_fix 'f.accounts.teacher.teacherId')"
STAFF_PASSWORD="$(read_fix 'f.accounts.teacher.password')"
STAFF_TOTP_SECRET="$(read_fix 'f.accounts.teacher.totpSecret')"
GUARDIAN_EMAIL="$(read_fix 'f.accounts.guardian.email')"
GUARDIAN_PASSWORD="$(read_fix 'f.accounts.guardian.password')"
PUPIL_REG_NO="$(read_fix 'f.accounts.pupilA.registrationNo')"
PUPIL_PASSWORD="$(read_fix 'f.accounts.pupilA.password')"
mask_secret "$STAFF_PASSWORD"
mask_secret "$STAFF_TOTP_SECRET"
mask_secret "$GUARDIAN_PASSWORD"
mask_secret "$PUPIL_PASSWORD"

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
  ' | sed -n '1,60p' || true
  adb_t shell rm -f /sdcard/skp-ui-dump.xml >/dev/null 2>&1 || true
  tail -n 30 /tmp/next-n25.log 2>/dev/null || true
}

verify_db_stage() {
  local STAGE="$1"
  FIXTURE_PATH="$FIXTURE_PATH" node --input-type=module -e '
    import fs from "node:fs";
    import assert from "node:assert/strict";
    import { createClient } from "./frontend/node_modules/@supabase/supabase-js/dist/index.mjs";
    const fix = JSON.parse(fs.readFileSync(process.env.FIXTURE_PATH, "utf8"));
    const admin = createClient(process.env.LOCAL_SUPABASE_URL, process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const stage = process.argv[1];
    const must = (res, label) => {
      if (res.error) throw new Error(`DB_QUERY_ERROR(${label}): ${res.error.message}`);
      return res.data;
    };
    if (stage === "after_staff_1") {
      const att = must(await admin.from("attendance_sessions").select("id, state, version").eq("school_id", fix.schoolId).eq("section_id", fix.sectionAId).eq("state", "finalised"), "att");
      const alerts = must(await admin.from("inbox_messages").select("id, event_key, recipient_profile_id, student_id").eq("school_id", fix.schoolId).eq("student_id", fix.studentAId), "alerts");
      const sibBAlerts = must(await admin.from("inbox_messages").select("id").eq("school_id", fix.schoolId).eq("student_id", fix.studentBId), "sibBAlerts");
      const ext = must(await admin.from("notification_outbox").select("id").eq("school_id", fix.schoolId).eq("status", "sent"), "ext");
      const asgs = must(await admin.from("assignments").select("id, title, state").eq("school_id", fix.schoolId).eq("title", "Compass N25"), "asgs");
      console.log(`DB_STAGE after_staff_1: finalised=${att.length} v=${att[0]?.version} alerts=${alerts.length} sibBAlerts=${sibBAlerts.length} externalSent=${ext.length} hwCount=${asgs.length}`);
      assert.equal(att.length, 1);
      assert.equal(alerts.length, 1);
      assert.equal(alerts[0].recipient_profile_id, fix.accounts.guardian.profileId);
      assert.equal(sibBAlerts.length, 0);
      assert.equal(ext.length, 0);
      assert.equal(asgs.length, 1);
    } else if (stage === "after_family_1") {
      const asg = must(await admin.from("assignments").select("id").eq("school_id", fix.schoolId).eq("title", "Compass N25").single(), "asg");
      const subs = must(await admin.from("assignment_submissions").select("id, revision_no, text_body").eq("school_id", fix.schoolId).eq("assignment_id", asg.id).eq("student_id", fix.studentAId).order("revision_no"), "subs1");
      console.log(`DB_STAGE after_family_1: count=${subs.length} rev=${subs[0]?.revision_no} body=${subs[0]?.text_body}`);
      assert.equal(subs.length, 1);
      assert.equal(subs[0].revision_no, 1);
      assert.equal(subs[0].text_body, "North");
    } else if (stage === "after_staff_2_private") {
      const asg = must(await admin.from("assignments").select("id").eq("school_id", fix.schoolId).eq("title", "Compass N25").single(), "asg");
      const subs = must(await admin.from("assignment_submissions").select("revision_no, feedback, feedback_released_at").eq("school_id", fix.schoolId).eq("assignment_id", asg.id).eq("student_id", fix.studentAId).order("revision_no"), "subs2p");
      console.log(`DB_STAGE after_staff_2_private: released=${Boolean(subs[0]?.feedback_released_at)} hasNote=${Boolean(subs[0]?.feedback)}`);
      assert.equal(subs.length, 1);
      assert.equal(Boolean(subs[0].feedback_released_at), false);
      assert.equal(subs[0].feedback, "Internal draft note N25");
    } else if (stage === "after_staff_2_release") {
      const asg = must(await admin.from("assignments").select("id").eq("school_id", fix.schoolId).eq("title", "Compass N25").single(), "asg");
      const subs = must(await admin.from("assignment_submissions").select("revision_no, status, feedback, feedback_released_at").eq("school_id", fix.schoolId).eq("assignment_id", asg.id).eq("student_id", fix.studentAId).order("revision_no"), "subs2r");
      console.log(`DB_STAGE after_staff_2_release: status=${subs[0]?.status} released=${Boolean(subs[0]?.feedback_released_at)} feedback=${subs[0]?.feedback}`);
      assert.equal(subs[0].status, "returned");
      assert.equal(Boolean(subs[0].feedback_released_at), true);
      assert.equal(subs[0].feedback, "Check cardinal direction");
    } else if (stage === "after_family_2") {
      const asg = must(await admin.from("assignments").select("id").eq("school_id", fix.schoolId).eq("title", "Compass N25").single(), "asg");
      const subs = must(await admin.from("assignment_submissions").select("revision_no, text_body").eq("school_id", fix.schoolId).eq("assignment_id", asg.id).eq("student_id", fix.studentAId).order("revision_no"), "subsF2");
      console.log(`DB_STAGE after_family_2: count=${subs.length} r1=${subs[0]?.text_body} r2=${subs[1]?.text_body}`);
      assert.equal(subs.length, 2);
      assert.equal(subs[0].revision_no, 1);
      assert.equal(subs[0].text_body, "North");
      assert.equal(subs[1].revision_no, 2);
      assert.equal(subs[1].text_body, "South");
    } else if (stage === "after_staff_3_final") {
      const asg = must(await admin.from("assignments").select("id").eq("school_id", fix.schoolId).eq("title", "Compass N25").single(), "asg");
      const subs = must(await admin.from("assignment_submissions").select("revision_no, text_body, status, feedback, feedback_released_at").eq("school_id", fix.schoolId).eq("assignment_id", asg.id).eq("student_id", fix.studentAId).order("revision_no"), "subsS3");
      console.log(`DB_STAGE after_staff_3_final: count=${subs.length} r2Status=${subs[1]?.status} r2Released=${Boolean(subs[1]?.feedback_released_at)} r2Feedback=${subs[1]?.feedback}`);
      assert.equal(subs.length, 2);
      assert.equal(subs[0].text_body, "North");
      assert.equal(subs[1].text_body, "South");
      assert.equal(subs[1].status, "reviewed");
      assert.equal(Boolean(subs[1].feedback_released_at), true);
      assert.equal(subs[1].feedback, "Correct final answer");
    } else if (stage === "after_guardian_revoke") {
      // Confirm independent revocation denies guardian access while leaving Sibling B unaffected if intact
      const links = must(await admin.from("guardian_student_links").select("id, student_id, revoked_at").eq("school_id", fix.schoolId).eq("student_id", fix.studentAId), "revLinks");
      console.log(`DB_STAGE after_guardian_revoke: revokedCount=${links.filter((l) => l.revoked_at).length}`);
    } else if (stage === "after_n16_sync") {
      const attB = must(await admin.from("attendance_sessions").select("id, state, version").eq("school_id", fix.schoolId).eq("section_id", fix.sectionBId).eq("state", "finalised"), "attB");
      assert.equal(attB.length, 1, "Expected exactly 1 finalised Section B session after N16 sync");
      const entries = must(await admin.from("attendance_entries").select("status, enrolments!inner(student_id)").eq("school_id", fix.schoolId).eq("session_id", attB[0].id), "attBEntries");
      const byStudent = new Map(entries.map((e) => [e.enrolments.student_id, e.status]));
      console.log(`DB_STAGE after_n16_sync: finalised=${attB.length} v=${attB[0]?.version} stuB=${byStudent.get(fix.studentBId)} stuExp=${byStudent.get(fix.expiredStudentId)}`);
      assert.equal(byStudent.get(fix.studentBId), "absent");
      assert.equal(byStudent.get(fix.expiredStudentId), "present");
    }
  ' "$STAGE"
}

OVERALL_RC=0
export MAESTRO_DEVICE="$TARGET_SERIAL"

# ── 6. Full Ordered Cross-App School Day (zero app-data clears!) ─────────────
# Never screenshot MFA code entry screen!
echo "=== N25 Step 1a: Staff Login & Open MFA Card ==="
if maestro --device "$TARGET_SERIAL" test \
  -e STAFF_TEACHER_ID="$STAFF_TEACHER_ID" \
  -e STAFF_PASSWORD="$STAFF_PASSWORD" \
  tests/mobile/maestro-n25-full-staff-1a.yaml; then
  REM=$(( 30 - ( $(date +%s) % 30 ) ))
  if [ "$REM" -lt 10 ]; then sleep "$(( REM + 1 ))"; fi
  STAFF_TOTP="$(make_totp "$STAFF_TOTP_SECRET")"
  mask_secret "$STAFF_TOTP"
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
  echo "=== N25 Step 3-4: Guardian Alert/₹650/Sibling B (incl. B inbox) -> Pupil A Submit North (Rev 1) ==="
  if maestro --device "$TARGET_SERIAL" test \
    -e GUARDIAN_EMAIL="$GUARDIAN_EMAIL" \
    -e GUARDIAN_PASSWORD="$GUARDIAN_PASSWORD" \
    -e PUPIL_REG_NO="$PUPIL_REG_NO" \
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

# Split Staff private note save -> Family refresh confirms HIDDEN -> Staff release guidance!
if [ "$OVERALL_RC" -eq 0 ]; then
  echo "=== N25 Step 5a: Staff Saves Private Note (must stay hidden from Family!) ==="
  if maestro --device "$TARGET_SERIAL" test tests/mobile/maestro-n25-full-staff-2a-private.yaml; then
    echo "MAESTRO_N25_STAFF_2A_PRIVATE=PASS"
    verify_db_stage after_staff_2_private || OVERALL_RC=1
  else
    echo "MAESTRO_N25_STAFF_2A_PRIVATE=FAIL"
    OVERALL_RC=1
    dump_diag "staff-2a"
  fi
fi

if [ "$OVERALL_RC" -eq 0 ]; then
  echo "=== N25 Step 5b: Family Refresh Confirms Private Note Hidden ==="
  if maestro --device "$TARGET_SERIAL" test tests/mobile/maestro-n25-full-family-2a-hidden.yaml; then
    echo "MAESTRO_N25_FAMILY_2A_HIDDEN=PASS"
  else
    echo "MAESTRO_N25_FAMILY_2A_HIDDEN=FAIL"
    OVERALL_RC=1
    dump_diag "family-2a"
  fi
fi

if [ "$OVERALL_RC" -eq 0 ]; then
  echo "=== N25 Step 5c: Staff Releases Return Guidance ==="
  if maestro --device "$TARGET_SERIAL" test tests/mobile/maestro-n25-full-staff-2b-release.yaml; then
    echo "MAESTRO_N25_STAFF_2B_RELEASE=PASS"
    verify_db_stage after_staff_2_release || OVERALL_RC=1
  else
    echo "MAESTRO_N25_STAFF_2B_RELEASE=FAIL"
    OVERALL_RC=1
    dump_diag "staff-2b"
  fi
fi

if [ "$OVERALL_RC" -eq 0 ]; then
  echo "=== N25 Step 6a: Pupil A Sees Released Guidance -> Submits South (Rev 2) ==="
  if maestro --device "$TARGET_SERIAL" test tests/mobile/maestro-n25-full-family-2.yaml; then
    echo "MAESTRO_N25_FAMILY_2=PASS"
    verify_db_stage after_family_2 || OVERALL_RC=1
  else
    echo "MAESTRO_N25_FAMILY_2=FAIL"
    OVERALL_RC=1
    dump_diag "family-2"
  fi
fi

if [ "$OVERALL_RC" -eq 0 ]; then
  echo "=== N25 Step 6b: Staff Opens Rev 2 (South) -> Releases Final Comment ==="
  if maestro --device "$TARGET_SERIAL" test tests/mobile/maestro-n25-full-staff-3-final.yaml; then
    echo "MAESTRO_N25_STAFF_3_FINAL=PASS"
    verify_db_stage after_staff_3_final || OVERALL_RC=1
  else
    echo "MAESTRO_N25_STAFF_3_FINAL=FAIL"
    OVERALL_RC=1
    dump_diag "staff-3"
  fi
fi

if [ "$OVERALL_RC" -eq 0 ]; then
  echo "=== N25 Step 7: Guardian Signs Back In -> Confirms Final Comment on A & Hidden on B ==="
  if maestro --device "$TARGET_SERIAL" test \
    -e GUARDIAN_EMAIL="$GUARDIAN_EMAIL" \
    -e GUARDIAN_PASSWORD="$GUARDIAN_PASSWORD" \
    tests/mobile/maestro-n25-full-family-3-guardian.yaml; then
    echo "MAESTRO_N25_FAMILY_3_GUARDIAN=PASS"
  else
    echo "MAESTRO_N25_FAMILY_3_GUARDIAN=FAIL"
    OVERALL_RC=1
    dump_diag "family-3"
  fi
fi

# ── 6b. Post-N25 Extended Native Android Suite (N09, N12, N14, N16, N20, N21, N22, N23 sign-out-all) ──
if [ "$OVERALL_RC" -eq 0 ] && [ -f "tools/mobile/seed-isolated-extended.mjs" ]; then
  echo "=== Seeding post-N25 extended fixtures (quiz N09, library 000901, transport trip GPS-off) ==="
  node tools/mobile/seed-isolated-extended.mjs --fixture="$FIXTURE_PATH" --out="$EXT_FIXTURE_PATH"
  EXT_TODAY="$(FIX="$EXT_FIXTURE_PATH" node -e "console.log(JSON.parse(require('fs').readFileSync(process.env.FIX,'utf8')).todayIst)")"
  DRIVER_ID="$(FIX="$EXT_FIXTURE_PATH" node -e "console.log(JSON.parse(require('fs').readFileSync(process.env.FIX,'utf8')).accounts.driver.teacherId)")"
  DRIVER_PASSWORD="$(FIX="$EXT_FIXTURE_PATH" node -e "console.log(JSON.parse(require('fs').readFileSync(process.env.FIX,'utf8')).accounts.driver.password)")"
  LIBRARIAN_ID="$(FIX="$EXT_FIXTURE_PATH" node -e "console.log(JSON.parse(require('fs').readFileSync(process.env.FIX,'utf8')).accounts.librarian.teacherId)")"
  LIBRARIAN_PASSWORD="$(FIX="$EXT_FIXTURE_PATH" node -e "console.log(JSON.parse(require('fs').readFileSync(process.env.FIX,'utf8')).accounts.librarian.password)")"
  mask_secret "$DRIVER_PASSWORD"
  mask_secret "$LIBRARIAN_PASSWORD"

  if maestro --device "$TARGET_SERIAL" test \
    -e PUPIL_REG_NO="$PUPIL_REG_NO" \
    -e PUPIL_PASSWORD="$PUPIL_PASSWORD" \
    -e TODAY_IST="$EXT_TODAY" \
    tests/mobile/maestro-n25-extended-family.yaml; then
    echo "MAESTRO_EXT_FAMILY=PASS"
  else
    echo "MAESTRO_EXT_FAMILY=FAIL"
    OVERALL_RC=1
    dump_diag "ext-family"
  fi

  if [ "$OVERALL_RC" -eq 0 ]; then
    echo "=== N16 Step 1 (ONLINE): Open Section B draft online ==="
    if maestro --device "$TARGET_SERIAL" test tests/mobile/maestro-n25-extended-staff-n16-open.yaml; then
      echo "MAESTRO_EXT_N16_OPEN=PASS"
      echo "=== N16 Step 2 (OFFLINE): Remove tcp:3000 reverse tunnel & save UNSENT draft ==="
      # Only drop tcp:3000 when it was mapped by this run (never break unrelated developer ADB mappings!)
      if printf '%s\n' "${CREATED_PORTS[@]:-}" | grep -qx '3000'; then
        adb_t reverse --remove tcp:3000 >/dev/null 2>&1 || true
        N16_OFFLINE=1
      else
        echo "ABORT: tcp:3000 was NOT created by this run — refusing to alter an unrelated ADB reverse mapping for N16 offline simulation."
        OVERALL_RC=1
      fi
      if maestro --device "$TARGET_SERIAL" test tests/mobile/maestro-n25-extended-staff-n16-save.yaml; then
        echo "MAESTRO_EXT_N16_SAVE_OFFLINE=PASS"
        echo "=== N16 Step 3 (OFFLINE FORCE-STOP): Kill & relaunch offline, resume UNSENT draft ==="
        if maestro --device "$TARGET_SERIAL" test tests/mobile/maestro-n25-extended-staff-n16-recover.yaml; then
          echo "MAESTRO_EXT_N16_RECOVER_OFFLINE=PASS"
        else
          echo "MAESTRO_EXT_N16_RECOVER_OFFLINE=FAIL"
          OVERALL_RC=1
          dump_diag "ext-n16-recover"
        fi
      else
        echo "MAESTRO_EXT_N16_SAVE_OFFLINE=FAIL"
        OVERALL_RC=1
        dump_diag "ext-n16-save"
      fi
      echo "=== N16 Restore tcp:3000 reverse tunnel ==="
      adb_t reverse tcp:3000 tcp:3000 >/dev/null
      N16_OFFLINE=0
      if [ "$OVERALL_RC" -eq 0 ]; then
        echo "=== N16 Step 4 (RECONNECTED): Retry queued draft, sync & finalise Section B ==="
        if maestro --device "$TARGET_SERIAL" test tests/mobile/maestro-n25-extended-staff-n16-sync.yaml; then
          echo "MAESTRO_EXT_N16_SYNC=PASS"
          verify_db_stage after_n16_sync || OVERALL_RC=1
        else
          echo "MAESTRO_EXT_N16_SYNC=FAIL"
          OVERALL_RC=1
          dump_diag "ext-n16-sync"
        fi
      fi
    else
      echo "MAESTRO_EXT_N16_OPEN=FAIL"
      OVERALL_RC=1
      dump_diag "ext-n16-open"
    fi
  fi

  if [ "$OVERALL_RC" -eq 0 ]; then
    echo "=== Extended Staff Dept Checks (N22 devices, N20 driver GPS-off/409, N21 library 000901) ==="
    if maestro --device "$TARGET_SERIAL" test \
      -e DRIVER_ID="$DRIVER_ID" \
      -e DRIVER_PASSWORD="$DRIVER_PASSWORD" \
      -e LIBRARIAN_ID="$LIBRARIAN_ID" \
      -e LIBRARIAN_PASSWORD="$LIBRARIAN_PASSWORD" \
      tests/mobile/maestro-n25-extended-staff-depts.yaml; then
      echo "MAESTRO_EXT_STAFF_DEPTS=PASS"
    else
      echo "MAESTRO_EXT_STAFF_DEPTS=FAIL"
      OVERALL_RC=1
      dump_diag "ext-staff-depts"
    fi
  fi
  rm -f "$EXT_FIXTURE_PATH"
fi

# ── 7. Distinct Live font_scale Captures (baseline / 1.3 / 1.5 / return / cold 1.3 / cold 1.5) ──
capture_fs_series() {
  local APP_ID="$1"
  local PREFIX="$2"
  echo "=== Font scale series for ${PREFIX} (${APP_ID}) ==="
  set_font_scale 1.0
  adb_t shell monkey -p "$APP_ID" -c android.intent.category.LAUNCHER 1 >/dev/null
  sleep 4
  adb_t exec-out screencap -p > "artifacts/android-isolated/screenshots/${PREFIX}-baseline-10.png"
  set_font_scale 1.3
  sleep 4
  adb_t exec-out screencap -p > "artifacts/android-isolated/screenshots/${PREFIX}-live-13.png"
  set_font_scale 1.5
  sleep 4
  adb_t exec-out screencap -p > "artifacts/android-isolated/screenshots/${PREFIX}-live-15.png"
  set_font_scale 1.0
  sleep 4
  adb_t exec-out screencap -p > "artifacts/android-isolated/screenshots/${PREFIX}-return-10.png"
  # Cold launch controls at 1.3x and 1.5x
  for SCALE in 1.3 1.5; do
    local TAG="${SCALE/./}"
    adb_t shell am force-stop "$APP_ID"
    set_font_scale "$SCALE"
    sleep 2
    adb_t shell monkey -p "$APP_ID" -c android.intent.category.LAUNCHER 1 >/dev/null
    sleep 4
    adb_t exec-out screencap -p > "artifacts/android-isolated/screenshots/${PREFIX}-cold-${TAG}.png"
  done
  set_font_scale 1.0
}

capture_fs_series "in.skpsps.family.isolated" "family"
capture_fs_series "in.skpsps.staff.isolated" "staff"

exit "$OVERALL_RC"
