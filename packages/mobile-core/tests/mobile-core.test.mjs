import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AttendanceDraftQueue,
  FinaliseOperationStore,
  HomeworkSubmissionQueue,
  MemoryKeyValueStore,
  ScopedSubjectCache,
  SkpApiClient,
  SkpMobileSession,
  buildCacheKey,
  diffAttendanceDraftConflict,
  validateResumeDraft,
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

test("v0.1.2: HomeworkSubmissionQueue reuses durable ID on retry, rotates on North->South, preserves in-flight edits & omits answer text from keys", async () => {
  const store = new MemoryKeyValueStore();
  const session = new SkpMobileSession({
    appKind: "family",
    store,
    supabaseUrl: "http://127.0.0.1:54321",
    supabaseAnonKey: "anon-key",
  });
  await session.save({
    accessToken: "mock.access.token.hw",
    refreshToken: "mock.refresh.token.hw",
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    userId: "stu-u1",
    email: "student@test.local",
  });
  const api = new SkpApiClient({ baseUrl: "http://127.0.0.1:3000", appVersion: "0.1.2", session });
  const hq = new HomeworkSubmissionQueue(store, "stu-prof-1");
  const seen = [];
  const origFetch = globalThis.fetch;

  try {
    // 1. North drops ack -> state unsent, key preserved in storage (NO answer text in key!)
    globalThis.fetch = async (_u, init) => {
      const b = JSON.parse(init.body);
      seen.push({ key: b.idempotencyKey, text: b.textBody });
      throw new TypeError("Simulated ack drop");
    };
    const r1 = await hq.submit(api, { schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-1", text: "North" });
    assert.equal(r1.state, "unsent");
    assert.ok(r1.operationId?.startsWith("hwop-"));
    for (const k of store.dumpKeys()) assert.equal(k.includes("North"), false);

    // 2. Retry North -> MUST reuse exact same operationId!
    globalThis.fetch = async (_u, init) => {
      const b = JSON.parse(init.body);
      seen.push({ key: b.idempotencyKey, text: b.textBody });
      return new Response(JSON.stringify({ success: true, replayed: true, submission: { id: "sub-1", revision_no: 1 } }), { status: 200 });
    };
    const r2 = await hq.submit(api, { schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-1", text: "North" });
    assert.equal(r2.state, "confirmed");
    assert.equal(r2.replayed, true);
    assert.equal(seen[0].key, seen[1].key, "Retry of North must reuse exact operationId");

    // 3. Resubmit South (same 5-char length!) -> MUST generate fresh operationId!
    globalThis.fetch = async (_u, init) => {
      const b = JSON.parse(init.body);
      seen.push({ key: b.idempotencyKey, text: b.textBody });
      return new Response(JSON.stringify({ success: true, replayed: false, submission: { id: "sub-2", revision_no: 2 } }), { status: 201 });
    };
    const r3 = await hq.submit(api, { schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-1", text: "South" });
    assert.equal(r3.state, "confirmed");
    assert.equal(r3.lastConfirmedRevisionNo, 2);
    assert.notEqual(seen[2].key, seen[0].key, "South must never collide with North key!");

    // 4. In-flight edit preservation: typing "South+extra" while "South2" is uploading preserves draftText!
    globalThis.fetch = async () => {
      await hq.saveDraft({ schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-1", text: "South+extra" });
      return new Response(JSON.stringify({ success: true, replayed: false, submission: { id: "sub-3", revision_no: 3 } }), { status: 201 });
    };
    const r4 = await hq.submit(api, { schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-1", text: "South2" });
    assert.equal(r4.state, "draft");
    assert.equal(r4.draftText, "South+extra");
    assert.equal(r4.lastConfirmedRevisionNo, 3);

    // 5. 409 conflict & 403 rejected mapped distinctly
    globalThis.fetch = async () => new Response(JSON.stringify({ success: false, code: "IDEMPOTENCY_KEY_CONFLICT", message: "Key mismatch." }), { status: 409 });
    const r5 = await hq.submit(api, { schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-1", text: "Other" });
    assert.equal(r5.state, "conflict");
    globalThis.fetch = async () => new Response(JSON.stringify({ success: false, code: "FORBIDDEN", message: "Denied." }), { status: 403 });
    const r6 = await hq.submit(api, { schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-1", text: "Other" });
    assert.equal(r6.state, "rejected");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("v0.1.2: validateResumeDraft rejects wrong actor/school/corrupt drafts; FinaliseOperationStore keeps stable ID", async () => {
  const validDraft = {
    operationId: "op-abc-1234",
    actorProfileId: "t-1",
    schoolId: "sch-1",
    branchId: null,
    sectionId: "sec-b",
    sessionId: "sess-b",
    sessionDate: "2026-12-30",
    period: null,
    baseVersion: 2,
    rosterRevision: "c".repeat(64),
    entries: { e1: "absent" },
    state: "unsent",
    savedAtIso: new Date().toISOString(),
    expiresAtIso: new Date(Date.now() + 3600_000).toISOString(),
  };
  assert.equal(validateResumeDraft(validDraft, { actorProfileId: "t-1", schoolId: "sch-1" }).ok, true);
  assert.equal(validateResumeDraft(validDraft, { actorProfileId: "t-2", schoolId: "sch-1" }).ok, false);
  assert.equal(validateResumeDraft(validDraft, { actorProfileId: "t-1", schoolId: "sch-2" }).ok, false);
  assert.equal(validateResumeDraft({ ...validDraft, rosterRevision: "bad" }, {}).ok, false);
  assert.equal(validateResumeDraft({ ...validDraft, baseVersion: 0 }, {}).ok, false);

  const store = new MemoryKeyValueStore();
  const fos = new FinaliseOperationStore(store, "t-1");
  const k1 = await fos.getOrCreate({ schoolId: "sch-1", sessionId: "sess-1", expectedVersion: 1, rosterRevision: "a".repeat(64), entries: [{ enrolmentId: "e2", status: "present" }, { enrolmentId: "e1", status: "absent" }] });
  const k2 = await fos.getOrCreate({ schoolId: "sch-1", sessionId: "sess-1", expectedVersion: 1, rosterRevision: "a".repeat(64), entries: [{ enrolmentId: "e1", status: "absent" }, { enrolmentId: "e2", status: "present" }] });
  assert.equal(k1, k2, "Order-independent identical finalise payload must reuse exact operationId");
  const k3 = await fos.getOrCreate({ schoolId: "sch-1", sessionId: "sess-1", expectedVersion: 1, rosterRevision: "a".repeat(64), entries: [{ enrolmentId: "e1", status: "present" }, { enrolmentId: "e2", status: "present" }] });
  assert.notEqual(k3, k1, "Changed attendance status must mint fresh operationId");
  await fos.clear("sess-1");
  const k4 = await fos.getOrCreate({ schoolId: "sch-1", sessionId: "sess-1", expectedVersion: 1, rosterRevision: "a".repeat(64), entries: [{ enrolmentId: "e1", status: "present" }, { enrolmentId: "e2", status: "present" }] });
  assert.notEqual(k4, k3);
});

test("v0.1.3: HomeworkSubmissionQueue recovers orphaned in_flight, deduplicates double-taps & serialises rapid multi-assignment edits", async () => {
  const store = new MemoryKeyValueStore();
  const session = new SkpMobileSession({ appKind: "family", store, supabaseUrl: "http://127.0.0.1:54321", supabaseAnonKey: "anon-key" });
  await session.save({ accessToken: "mock.tok", refreshToken: "mock.ref", expiresAt: Math.floor(Date.now() / 1000) + 3600, userId: "stu-u2", email: "s@test.local" });
  const api = new SkpApiClient({ baseUrl: "http://127.0.0.1:3000", appVersion: "0.1.3", session });
  const hq = new HomeworkSubmissionQueue(store, "stu-prof-2");

  // 1. Seed an orphaned in_flight entry simulating app force-stop after submit started
  await hq.upsert({
    scopeKey: "sch-1::stu-1::asg-crash",
    schoolId: "sch-1",
    studentId: "stu-1",
    assignmentId: "asg-crash",
    operationId: "hwop-crash-keep-me",
    draftText: "North",
    inFlightText: "North",
    state: "in_flight",
    lastConfirmedSubmissionId: null,
    lastConfirmedRevisionNo: null,
    lastConfirmedAtIso: null,
    replayed: false,
    attemptCount: 1,
    lastErrorCode: null,
    lastErrorMessage: null,
    updatedAtIso: new Date().toISOString(),
  });
  assert.equal(await hq.recoverInFlight(), 1);
  const rec = await hq.get("sch-1", "stu-1", "asg-crash");
  assert.equal(rec?.state, "unsent");
  assert.equal(rec?.operationId, "hwop-crash-keep-me");
  assert.equal(rec?.inFlightText, "North");

  // 2. Rapid concurrent edits across two distinct assignments must never clobber either entry
  await Promise.all([
    hq.saveDraft({ schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-A", text: "उत्तर एक" }),
    hq.saveDraft({ schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-B", text: "उत्तर दो" }),
    hq.saveDraft({ schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-A", text: "उत्तर एक संपादित" }),
  ]);
  const a = await hq.get("sch-1", "stu-1", "asg-A");
  const b = await hq.get("sch-1", "stu-1", "asg-B");
  assert.equal(a?.draftText, "उत्तर एक संपादित");
  assert.equal(b?.draftText, "उत्तर दो");

  // 3. Double-tap submit while in flight produces exactly 1 network POST
  let postCount = 0;
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => {
      postCount += 1;
      await new Promise((r) => setTimeout(r, 30));
      return new Response(JSON.stringify({ success: true, replayed: false, submission: { id: "s1", revision_no: 1 } }), { status: 201 });
    };
    const [tap1, tap2] = await Promise.all([
      hq.submit(api, { schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-dt", text: "North" }),
      hq.submit(api, { schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-dt", text: "North" }),
    ]);
    assert.equal(postCount, 1);
    assert.equal(tap1.lastConfirmedRevisionNo, 1);
    assert.equal(tap2.lastConfirmedRevisionNo, 1);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("v0.1.5: HomeworkSubmissionQueue handles file-only/combined attachments, retry reuse, cleanup & zero blobs in SecureStore", async () => {
  const store = new MemoryKeyValueStore();
  const session = new SkpMobileSession({ appKind: "family", store, supabaseUrl: "http://127.0.0.1:54321", supabaseAnonKey: "anon-key" });
  await session.save({ accessToken: "mock.tok", refreshToken: "mock.ref", expiresAt: Math.floor(Date.now() / 1000) + 3600, userId: "stu-att", email: "s@test.local" });
  const api = new SkpApiClient({ baseUrl: "http://127.0.0.1:3000", appVersion: "0.1.5", session });
  const hq = new HomeworkSubmissionQueue(store, "stu-att-prof");
  const fileA = { localUri: "file:///priv/a.pdf", fileName: "notes.pdf", fileMime: "application/pdf", fileSize: 1200, fileSha256: "a".repeat(64) };
  const fileB = { localUri: "file:///priv/b.pdf", fileName: "notes.pdf", fileMime: "application/pdf", fileSize: 1200, fileSha256: "b".repeat(64) };
  const sent = [];
  const deleted = [];
  const origFetch = globalThis.fetch;
  try {
    // 1. File-only submit drops ack -> keeps op ID, stores NO base64 blob in KeyValueStore!
    globalThis.fetch = async (_u, init) => {
      sent.push(JSON.parse(init.body));
      throw new TypeError("ack dropped");
    };
    const r1 = await hq.submit(api, {
      schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-file", text: "", file: fileA,
      readFileBase64: async () => "JVBERi0xLjQK",
      deleteLocalFile: async (uri) => { deleted.push(uri); },
    });
    assert.equal(r1.state, "unsent");
    assert.equal(sent[0].fileName, "notes.pdf");
    const rawDump = await store.getItem("skp_hw_queue_v1_stu-att-prof");
    assert.equal(String(rawDump).includes("JVBERi0xLjQK"), false, "Base64 file bytes must NEVER sit in SecureStore!");

    // 2. Retry same file-only payload -> exact same idempotencyKey!
    globalThis.fetch = async (_u, init) => {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ success: true, replayed: true, submission: { id: "sf1", revision_no: 1 } }), { status: 200 });
    };
    const r2 = await hq.submit(api, {
      schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-file", text: "", file: fileA,
      readFileBase64: async () => "JVBERi0xLjQK",
      deleteLocalFile: async (uri) => { deleted.push(uri); },
    });
    assert.equal(r2.state, "confirmed");
    assert.equal(sent[1].idempotencyKey, sent[0].idempotencyKey);
    assert.deepEqual(deleted, ["file:///priv/a.pdf"]);

    // 3. Different bytes (SHA b..b) -> mints fresh idempotencyKey!
    globalThis.fetch = async (_u, init) => {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ success: true, replayed: false, submission: { id: "sf2", revision_no: 2 } }), { status: 201 });
    };
    const r3 = await hq.submit(api, {
      schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-file", text: "Combined", file: fileB,
      readFileBase64: async () => "JVBERi0xLjUK",
    });
    assert.equal(r3.lastConfirmedRevisionNo, 2);
    assert.notEqual(sent[2].idempotencyKey, sent[0].idempotencyKey);

    // 4. Logout cleanup invokes deleteLocalFile for staged draft attachment
    await hq.saveDraft({ schoolId: "sch-1", studentId: "stu-1", assignmentId: "asg-left", text: "", file: { ...fileB, localUri: "file:///priv/left.pdf" } });
    await hq.clearAll(async (uri) => { deleted.push(uri); });
    assert.equal(deleted.includes("file:///priv/left.pdf"), true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("v0.1.5: signInWithSchoolId rejects email, preserves leading zeros & targets /api/v1/auth/school-id-login", async () => {
  const store = new MemoryKeyValueStore();
  const session = new SkpMobileSession({ appKind: "family", store, supabaseUrl: "http://127.0.0.1:54321", supabaseAnonKey: "anon-key" });
  const badEmail = await session.signInWithSchoolId("http://127.0.0.1:3000", { category: "student", identifier: "stu@example.com", password: "secret" });
  assert.equal(badEmail.ok, false);

  const origFetch = globalThis.fetch;
  let captured = null;
  try {
    globalThis.fetch = async (url, init) => {
      captured = { url: String(url), body: JSON.parse(init.body) };
      return new Response(
        JSON.stringify({
          success: true,
          entryMode: "student_id",
          session: { accessToken: "acc.jwt.tok", refreshToken: "ref.tok", expiresAt: Math.floor(Date.now() / 1000) + 3600, userId: "u-stu" },
        }),
        { status: 200 }
      );
    };
    const ok = await session.signInWithSchoolId("http://127.0.0.1:3000", { category: "student", identifier: " 000123 ", password: "pw" });
    assert.equal(ok.ok, true);
    assert.equal(captured.url, "http://127.0.0.1:3000/api/v1/auth/school-id-login");
    assert.equal(captured.body.identifier, "000123");
    assert.equal(captured.body.category, "student");
    assert.equal(captured.body.transport, "bearer");
  } finally {
    globalThis.fetch = origFetch;
  }
});
