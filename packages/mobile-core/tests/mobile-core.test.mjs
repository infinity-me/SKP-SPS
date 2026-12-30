import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AttendanceDraftQueue,
  MemoryKeyValueStore,
  ScopedSubjectCache,
  SkpApiClient,
  SkpMobileSession,
  buildCacheKey,
  diffAttendanceDraftConflict,
} from "../src/index.ts";

test("P8-D: ScopedSubjectCache isolates siblings and cancels stale generation tokens", () => {
  const cache = new ScopedSubjectCache();
  const k1 = buildCacheKey({ app: "family", accountId: "acc1", schoolId: "s1", roleCode: "guardian", studentId: "stuA", sessionId: "2026", resource: "fees" });
  const k2 = buildCacheKey({ app: "family", accountId: "acc1", schoolId: "s1", roleCode: "guardian", studentId: "stuB", sessionId: "2026", resource: "fees" });
  assert.notEqual(k1, k2);
  cache.set(k1, { due: 650 });
  cache.set(k2, { due: 300 });
  const g1 = cache.nextGeneration();
  const g2 = cache.nextGeneration();
  assert.equal(cache.isCurrentGeneration(g1), false);
  assert.equal(cache.isCurrentGeneration(g2), true);
  cache.purgeByStudent("stuA");
  assert.equal(cache.get(k1), null);
  assert.deepEqual(cache.get(k2), { due: 300 });
  cache.clearAll();
  assert.equal(cache.get(k2), null);
});

test("P8-I: diffAttendanceDraftConflict highlights exact pupil differences without silent overwrite", () => {
  const diffs = diffAttendanceDraftConflict(
    { e1: "present", e2: "absent", e3: "present" },
    [{ enrolmentId: "e1", status: "present" }, { enrolmentId: "e2", status: "present" }, { enrolmentId: "e4", status: "leave" }]
  );
  assert.deepEqual(diffs, [
    { enrolmentId: "e2", localStatus: "absent", serverStatus: "present" },
    { enrolmentId: "e3", localStatus: "present", serverStatus: null },
    { enrolmentId: "e4", localStatus: null, serverStatus: "leave" },
  ]);
});

test("P8-I: AttendanceDraftQueue survives reload, transitions unsent->conflict on 409, never overwrites", async () => {
  const store = new MemoryKeyValueStore();
  const session = new SkpMobileSession({
    appKind: "staff",
    store,
    supabaseUrl: "http://127.0.0.1:54321",
    supabaseAnonKey: "anon-key",
  });
  await session.save({
    accessToken: "mock.access.token.1234567890",
    refreshToken: "mock.refresh.token",
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    userId: "u1",
    email: "teacher@test.local",
  });

  const q = new AttendanceDraftQueue(store, "prof-1");
  await q.upsert({
    operationId: "op-test-001",
    actorProfileId: "prof-1",
    schoolId: "s1",
    branchId: "b1",
    sectionId: "sec1",
    sessionId: "sess1",
    sessionDate: "2026-06-10",
    period: null,
    baseVersion: 1,
    rosterRevision: "a".repeat(64),
    entries: { e1: "present" },
    state: "unsent",
    savedAtIso: new Date().toISOString(),
    expiresAtIso: new Date(Date.now() + 86400_000).toISOString(),
  });

  // Reload queue instance from persistent store
  const q2 = new AttendanceDraftQueue(store, "prof-1");
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ success: false, code: "STALE_VERSION", message: "Updated by colleague.", conflict: { currentVersion: 2, serverEntries: [{ enrolmentId: "e1", status: "absent", version: 2 }] } }), { status: 409 });
    const api = new SkpApiClient({ baseUrl: "http://127.0.0.1:3000", appVersion: "0.1.0", session });
    const result = await q2.syncDraft(api, "op-test-001");
    assert.equal(result?.state, "conflict");
    assert.equal(result?.conflictDetail?.serverVersion, 2);

    // Revoked assignment (403) cancels draft safely instead of retrying forever
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ success: false, code: "FORBIDDEN", message: "Assignment removed." }), { status: 403 });
    const res403 = await q2.syncDraft(api, "op-test-001");
    assert.equal(res403?.state, "cancelled");
  } finally {
    globalThis.fetch = origFetch;
  }

  // Logout wipes local session immediately
  const out = await session.signOut();
  assert.equal(out.localCleared, true);
  assert.equal(await session.load(), null);
});

test("P8.1: AttendanceDraftQueue distinguishes validation_failed (422) from offline unsent (0) and preserves operationId", async () => {
  const store = new MemoryKeyValueStore();
  const session = new SkpMobileSession({
    appKind: "staff",
    store,
    supabaseUrl: "http://127.0.0.1:54321",
    supabaseAnonKey: "anon-key",
  });
  await session.save({
    accessToken: "mock.access.token.1234567890",
    refreshToken: "mock.refresh.token",
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    userId: "u1",
    email: "teacher@test.local",
  });

  const q = new AttendanceDraftQueue(store, "prof-2");
  await q.upsert({
    operationId: "op-stable-id-999",
    actorProfileId: "prof-2",
    schoolId: "s1",
    branchId: null,
    sectionId: "sec1",
    sectionLabel: "Class 6 - A",
    sessionId: "sess1",
    sessionDate: "2026-12-30",
    period: null,
    baseVersion: 1,
    rosterRevision: "b".repeat(64),
    entries: { e1: "present" },
    state: "unsent",
    savedAtIso: new Date().toISOString(),
    expiresAtIso: new Date(Date.now() + 86400_000).toISOString(),
  });

  const seenOpIds = [];
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (_u, init) => {
      seenOpIds.push(JSON.parse(init.body).operationId);
      return new Response(JSON.stringify({ success: false, code: "VALIDATION_FAILED", message: "Invalid status." }), { status: 422 });
    };
    const api = new SkpApiClient({ baseUrl: "http://127.0.0.1:3000", appVersion: "0.1.1", session });
    const bad = await q.syncDraft(api, "op-stable-id-999");
    assert.equal(bad?.state, "validation_failed");
    assert.equal(bad?.attemptCount, 1);

    globalThis.fetch = async (_u, init) => {
      seenOpIds.push(JSON.parse(init.body).operationId);
      throw new TypeError("Network unreachable");
    };
    const off = await q.syncDraft(api, "op-stable-id-999");
    assert.equal(off?.state, "unsent");
    assert.equal(off?.attemptCount, 2);

    assert.deepEqual(seenOpIds, ["op-stable-id-999", "op-stable-id-999"]);
  } finally {
    globalThis.fetch = origFetch;
  }

  // Native MFA rejects malformed non-6-digit codes before hitting network
  const badMfa = await session.challengeAndVerifyTotp("factor-1", "12ab");
  assert.equal(badMfa.ok, false);
  assert.equal(badMfa.code, "INVALID_TOTP_FORMAT");

  // Global logout sends scope=global and wipes local session
  let logoutUrl = "";
  globalThis.fetch = async (url) => {
    logoutUrl = String(url);
    return new Response("{}", { status: 200 });
  };
  try {
    const out = await session.signOut("global");
    assert.equal(out.localCleared, true);
    assert.equal(out.serverRevoked, true);
    assert.match(logoutUrl, /scope=global/);
  } finally {
    globalThis.fetch = origFetch;
  }
});
