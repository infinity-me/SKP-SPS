import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_OFFLINE_CAPS_AGE_MS,
  parseCachedStaffCaps,
  serializeCachedStaffCaps,
  summarizeAttendanceMarks,
} from "../src/offline-caps.ts";

const BINDING = { appEnv: "isolated", apiBaseUrl: "http://127.0.0.1:3000" };
const SAMPLE_CAPS = {
  schoolId: "sch-1",
  schoolName: "SKP Sainik Public School",
  profileId: "prof-1",
  displayName: "Teacher Aarav",
  staffRoles: ["teacher"],
  selectedRoleCode: "teacher",
  requiresRoleSelection: false,
  permissions: ["attendance.read", "attendance.mark"],
  mfaRequired: false,
  featureFlags: { transport_enabled: true },
};

test("offline-caps enforces env, apiBaseUrl, 12h expiry and never grants MFA offline", () => {
  const savedAt = "2026-12-31T10:00:00.000Z";
  const raw = serializeCachedStaffCaps(SAMPLE_CAPS, BINDING, savedAt);

  const ok = parseCachedStaffCaps(raw, BINDING, Date.parse(savedAt) + 60_000);
  assert.ok(ok);
  assert.equal(ok.profileId, "prof-1");
  assert.equal(ok.mfaLevel, null);
  assert.equal(ok.mfaSatisfied, false);

  // Wrong env or wrong API origin MUST fail closed
  assert.equal(parseCachedStaffCaps(raw, { appEnv: "staging", apiBaseUrl: BINDING.apiBaseUrl }, Date.parse(savedAt) + 60_000), null);
  assert.equal(parseCachedStaffCaps(raw, { appEnv: "isolated", apiBaseUrl: "http://127.0.0.1:9999" }, Date.parse(savedAt) + 60_000), null);

  // Expired (> 12h) MUST fail closed
  assert.equal(parseCachedStaffCaps(raw, BINDING, Date.parse(savedAt) + MAX_OFFLINE_CAPS_AGE_MS + 1), null);
  assert.equal(parseCachedStaffCaps("{bad json", BINDING), null);
});

test("summarizeAttendanceMarks counts exact per-status totals", () => {
  const c = summarizeAttendanceMarks({
    e1: "absent",
    e2: "present",
    e3: "late",
    e4: "leave",
    e5: "present",
    e6: "invalid",
  });
  assert.deepEqual(c, { present: 2, absent: 1, late: 1, leave: 1, total: 5 });
});
