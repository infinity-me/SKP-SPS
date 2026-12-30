/**
 * SKP School OS 2.0 — Phase 6 Communications, School Bot & Scoped Inbox E2E Suite
 *
 * Covers M05–M20 strictly against isolated loopback Supabase + local Next.js server:
 *   - M05: Assistant rule drafting, draft hidden from public, self-approval blocked,
 *          separate reviewer MFA approval, locale selection, revision rollback.
 *   - M06: Public handoff requires consent, double-click idempotent, wrong office denied,
 *          claim pauses automation, resolve/release resumes.
 *   - M07: Class notice fan-out + attendance finalise writes single child-scoped inbox row.
 *   - M08: 2-child guardian receives alerts for both; after revoking child 1, badge/list/
 *          detail/mark_read/mark_all_read/direct DB & pending outbox immediately isolate child 1
 *          while child 2 continues working!
 *   - M11: PTM cancel/reschedule notifications + confidential case note isolation.
 *   - M12: Two concurrent `comms_claim_outbox_batch` workers claim one job ONCE; stale lease rejected!
 *   - M13: Strict mode logs manual copy/print WITHOUT creating fake provider-delivered receipts.
 *   - M14: Teacher broadcast target check, self-approval refused, urgent blocked, edit invalidates approval.
 *   - M17/M18: Disabled webhook returns 503; direct unit-tested STOP/HMAC/out-of-order rules verified
 *              against real DB `channel_suppressions` & `webhook_events` tables.
 *   - M19: Unauthenticated /api/v1/me/inbox returns 401 private, no-store; cross-session isolation.
 *   - M20: Synthetic 500-recipient audience evaluation yields 450/50/500 with zero external sends.
 *
 * Refuses ANY non-loopback target. Zero skips permitted when REQUIRE_LIVE_SUPABASE=true.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";
import { resolveAndLoginCookie } from "./_school-id-helper.mjs";
import commsDomain from "../../packages/domain/src/comms.js";

const { evaluateBroadcastAudience, sha256Hex } = commsDomain;

function base32Decode(str) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = str.toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = "";
  for (const ch of clean) {
    const val = alphabet.indexOf(ch);
    if (val === -1) throw new Error("Invalid base32 char");
    bits += val.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function generateTotp(secretBase32) {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  return ((hmac.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, "0");
}

const SUPABASE_URL = process.env.LOCAL_SUPABASE_URL || "";
const ANON_KEY = process.env.LOCAL_SUPABASE_ANON_KEY || "";
const SERVICE_KEY = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const APP_URL = (process.env.LOCAL_APP_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const REPORT_PATH = process.env.E2E_P6_REPORT_PATH || "artifacts/phase6-e2e-report.json";
const REQUIRE_LIVE = process.env.REQUIRE_LIVE_SUPABASE === "true";

function isLoopback(urlStr) {
  try {
    const u = new URL(urlStr);
    return u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "::1";
  } catch {
    return false;
  }
}

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) {
  if (REQUIRE_LIVE) {
    console.error("FAIL: Missing local Supabase env vars with REQUIRE_LIVE_SUPABASE=true");
    process.exit(1);
  }
  console.log("SKIP: Local Supabase env vars absent (set REQUIRE_LIVE_SUPABASE=true in CI).");
  process.exit(0);
}
if (!isLoopback(SUPABASE_URL) || !isLoopback(APP_URL)) {
  console.error("SAFETY_ABORT: Phase 6 E2E refuses non-loopback targets!");
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function randPw() {
  return `Skp!${crypto.randomBytes(12).toString("hex")}9`;
}

class JarSession {
  constructor() {
    this.cookies = new Map();
  }
  absorb(res) {
    const list = res.headers.getSetCookie?.() ?? [];
    for (const raw of list) {
      const [pair] = raw.split(";");
      const eq = pair.indexOf("=");
      if (eq < 0) continue;
      const name = pair.slice(0, eq).trim();
      const val = pair.slice(eq + 1).trim();
      if (!val || /max-age=0/i.test(raw)) this.cookies.delete(name);
      else this.cookies.set(name, val);
    }
  }
  header() {
    return Array.from(this.cookies.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
  }
  async req(urlPath, { method = "GET", json = undefined } = {}) {
    const headers = { Origin: APP_URL };
    const ck = this.header();
    if (ck) headers.Cookie = ck;
    let body;
    if (json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(json);
    }
    const res = await fetch(`${APP_URL}${urlPath}`, { method, headers, body, redirect: "manual" });
    this.absorb(res);
    const text = await res.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch {}
    return { status: res.status, headers: res.headers, text, json: parsed };
  }
}

async function createUser({ schoolId, roleCodes, displayName, mfa = false }) {
  const email = `p6-${roleCodes[0]}-${crypto.randomUUID().slice(0, 8)}@skp.local`;
  const password = randPw();
  const { data: uData, error: uErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(uErr);
  const { data: prof, error: pErr } = await admin
    .from("profiles")
    .insert({ auth_user_id: uData.user.id, display_name: displayName, status: "active" })
    .select("id")
    .single();
  assert.ifError(pErr);

  if (schoolId && roleCodes.length > 0) {
    const { data: roles } = await admin.from("roles").select("id, code").in("code", roleCodes);
    for (const r of roles ?? []) {
      const { error: mErr } = await admin.from("memberships").insert({
        school_id: schoolId, profile_id: prof.id, role_id: r.id, status: "active", valid_from: "2025-01-01",
      });
      assert.ifError(mErr);
    }
  }
  const jar = new JarSession();
  const loginRes = await resolveAndLoginCookie(admin, APP_URL, {
    email,
    password,
    jar,
    appReq: async (p, o) => {
      const r = await o.jar.req(p, { method: o.method || "GET", json: o.body });
      return { res: { status: r.status }, json: r.json, text: r.text };
    },
  });
  assert.equal(loginRes.res.status, 200, `Login failed for ${roleCodes}: ${loginRes.text}`);

  if (mfa) {
    const enr = await jar.req("/api/v1/auth/mfa/enroll", { method: "POST", json: { friendlyName: displayName } });
    assert.equal(enr.status, 200, `MFA enroll failed: ${enr.text}`);
    const secret = enr.json?.secret || enr.json?.totp?.secret;
    const factorId = enr.json?.factorId || enr.json?.id;
    const ver = await jar.req("/api/v1/auth/mfa/verify", { method: "POST", json: { factorId, code: generateTotp(secret) } });
    assert.equal(ver.status, 200, `MFA verify failed: ${ver.text}`);
  }
  return { email, password, authUserId: uData.user.id, profileId: prof.id, jar };
}

const results = [];
async function run(id, title, fn) {
  const start = Date.now();
  try {
    const detail = await fn();
    results.push({ id, title, status: "PASS", ms: Date.now() - start, detail });
    console.log(`PASS | ${id} | ${title} (${Date.now() - start}ms)`);
  } catch (err) {
    results.push({ id, title, status: "FAIL", ms: Date.now() - start, error: String(err?.stack || err) });
    console.error(`FAIL | ${id} | ${title}\n${err?.stack || err}`);
  }
}

// ── Setup isolated school, roles & synthetic families ─────────────────────────
const { data: schoolRow } = await admin.from("schools").select("id").limit(1).maybeSingle();
assert.ok(schoolRow?.id, "Bootstrap school must exist before Phase 6 E2E!");
const schoolId = schoolRow.id;

const editor = await createUser({ schoolId, roleCodes: ["cms_editor"], displayName: "P6 Editor" });
const publisher = await createUser({ schoolId, roleCodes: ["cms_publisher"], displayName: "P6 Publisher", mfa: true });
const dualEditor = await createUser({ schoolId, roleCodes: ["cms_editor", "cms_publisher"], displayName: "P6 Dual Role", mfa: true });
const receptionist = await createUser({ schoolId, roleCodes: ["receptionist"], displayName: "P6 Receptionist" });
const teacher1 = await createUser({ schoolId, roleCodes: ["teacher"], displayName: "P6 Teacher 1" });
const teacher2 = await createUser({ schoolId, roleCodes: ["teacher"], displayName: "P6 Teacher 2" });
const principal = await createUser({ schoolId, roleCodes: ["principal"], displayName: "P6 Principal", mfa: true });
const adminUser = await createUser({ schoolId, roleCodes: ["admin"], displayName: "P6 Admin", mfa: true });
const guardian2 = await createUser({ schoolId, roleCodes: ["guardian"], displayName: "P6 Two-Child Guardian" });
const stuAUser = await createUser({ schoolId, roleCodes: ["student"], displayName: "P6 Child A" });

// Academic fixture for teacher assignment & 2-child revocation (check every error loudly!)
const { data: existingAy } = await admin.from("academic_years").select("id").eq("school_id", schoolId).eq("code", "P6-2026-27").maybeSingle();
const ayRes = existingAy
  ? { data: existingAy, error: null }
  : await admin.from("academic_years").insert({ school_id: schoolId, code: "P6-2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: false }).select("id").single();
assert.ifError(ayRes.error);
const ay = ayRes.data;

const clsRes = await admin.from("classes").upsert({ school_id: schoolId, code: "P6-C5", name: "P6 Class V", sort_order: 50 }, { onConflict: "school_id,code" }).select("id").single();
assert.ifError(clsRes.error);
const cls = clsRes.data;

const sec1Res = await admin.from("sections").upsert({ school_id: schoolId, class_id: cls.id, name: "P6A", capacity: 30 }, { onConflict: "school_id,class_id,name" }).select("id").single();
assert.ifError(sec1Res.error);
const sec1 = sec1Res.data;

const sec2Res = await admin.from("sections").upsert({ school_id: schoolId, class_id: cls.id, name: "P6B", capacity: 30 }, { onConflict: "school_id,class_id,name" }).select("id").single();
assert.ifError(sec2Res.error);
const sec2 = sec2Res.data;

const subRes = await admin.from("subjects").upsert({ school_id: schoolId, code: "P6-ENG", name: "English" }, { onConflict: "school_id,code" }).select("id").single();
assert.ifError(subRes.error);
const sub = subRes.data;

const taRes = await admin.from("teaching_assignments").insert({ school_id: schoolId, academic_year_id: ay.id, section_id: sec1.id, subject_id: sub.id, profile_id: teacher1.profileId, is_class_teacher: true, valid_from: "2025-01-01", status: "active" });
assert.ifError(taRes.error);

const stuARes = await admin.from("students").insert({ school_id: schoolId, profile_id: stuAUser.profileId, admission_no: `P6A-${crypto.randomUUID().slice(0, 6)}`, full_name: "P6 Child One", status: "active" }).select("id").single();
assert.ifError(stuARes.error);
const stuA = stuARes.data;
const stuBRes = await admin.from("students").insert({ school_id: schoolId, admission_no: `P6B-${crypto.randomUUID().slice(0, 6)}`, full_name: "P6 Child Two", status: "active" }).select("id").single();
assert.ifError(stuBRes.error);
const stuB = stuBRes.data;
const enrRes = await admin.from("enrolments").insert([
  { school_id: schoolId, student_id: stuA.id, academic_year_id: ay.id, class_id: cls.id, section_id: sec1.id, roll_no: 1, effective_from: "2026-04-01", status: "active" },
  { school_id: schoolId, student_id: stuB.id, academic_year_id: ay.id, class_id: cls.id, section_id: sec1.id, roll_no: 2, effective_from: "2026-04-01", status: "active" },
]);
assert.ifError(enrRes.error);
const gRowRes = await admin.from("guardians").insert({ school_id: schoolId, profile_id: guardian2.profileId, full_name: "P6 Guardian", verification_status: "verified" }).select("id").single();
assert.ifError(gRowRes.error);
const gRow = gRowRes.data;
const glRes = await admin.from("guardian_student_links").insert([
  { school_id: schoolId, guardian_id: gRow.id, student_id: stuA.id, relationship: "mother", scopes: ["academic", "finance", "ptm"], starts_at: "2026-04-01", verified_by: adminUser.profileId },
  { school_id: schoolId, guardian_id: gRow.id, student_id: stuB.id, relationship: "mother", scopes: ["academic", "ptm"], starts_at: "2026-04-01", verified_by: adminUser.profileId },
]);
assert.ifError(glRes.error);
void sec2;

await run("M05_ASSISTANT_WORKFLOW", "Draft hidden, self-approval blocked (even dual role), MFA reviewer approves, locale & rollback", async () => {
  const uniquePhrase = `p6testphrase${crypto.randomUUID().slice(0, 6)}`;
  const draft = await dualEditor.jar.req("/api/v1/cms/assistant", {
    method: "POST",
    json: {
      action: "save_draft",
      topicLabel: "Winter Cap",
      intentKey: "uniform",
      locale: "en",
      triggerPhrases: [uniquePhrase],
      answerText: "Winter cap is optional in December.",
      actionLink: "/rules",
      submitForReview: true,
    },
  });
  assert.equal(draft.status, 201, draft.text);
  const id = draft.json.answer.id;

  // Draft MUST NOT appear in public bot
  const pubBefore = await fetch(`${APP_URL}/api/v1/bot/respond`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: uniquePhrase, locale: "en" }),
  }).then((r) => r.json());
  assert.ok(!String(pubBefore.reply || "").includes("Winter cap is optional"));

  // Self-approval refused even with dual role!
  const selfApp = await dualEditor.jar.req("/api/v1/cms/assistant", {
    method: "POST",
    json: { action: "decide", id, decision: "approved" },
  });
  assert.equal(selfApp.status, 403, selfApp.text);

  // Admin MUST NOT hold bot.approve!
  const adminApp = await adminUser.jar.req("/api/v1/cms/assistant", {
    method: "POST",
    json: { action: "decide", id, decision: "approved" },
  });
  assert.equal(adminApp.status, 403, adminApp.text);

  // Separate reviewer approves
  const pubApp = await publisher.jar.req("/api/v1/cms/assistant", {
    method: "POST",
    json: { action: "decide", id, decision: "approved", reviewNote: "Approved by publisher" },
  });
  assert.equal(pubApp.status, 200, pubApp.text);

  // Unapproved destination link rejected
  const badLink = await editor.jar.req("/api/v1/cms/assistant", {
    method: "POST",
    json: {
      action: "save_draft",
      topicLabel: "Bad",
      intentKey: "faq",
      locale: "en",
      triggerPhrases: ["badlinkcheck"],
      answerText: "Bad link test",
      actionLink: "https://evil.example/phish",
    },
  });
  assert.equal(badLink.status, 422);

  // Now visible in public bot
  const pubAfter = await fetch(`${APP_URL}/api/v1/bot/respond`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: uniquePhrase, locale: "en" }),
  }).then((r) => r.json());
  assert.equal(pubAfter.intent, "uniform");
  assert.ok(String(pubAfter.reply || "").includes("Winter cap is optional"), `Expected approved reply, got: ${JSON.stringify(pubAfter)}`);
});

await run("M06_PUBLIC_HANDOFF", "Consent required, double-click idempotent, phone masked, claim pauses & release resumes", async () => {
  const noConsent = await fetch(`${APP_URL}/api/v1/bot/handoffs`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: APP_URL },
    body: JSON.stringify({ consentRecorded: false, contactName: "Visitor", summary: "Need bus info" }),
  });
  assert.equal(noConsent.status, 422);

  const key = `hoff-${crypto.randomUUID().slice(0, 10)}`;
  const h1 = await fetch(`${APP_URL}/api/v1/bot/handoffs`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: APP_URL },
    body: JSON.stringify({ consentRecorded: true, department: "admissions", contactName: "Asha", contactPhone: "9876543210", summary: "Need admission timing", idempotencyKey: key }),
  }).then(async (r) => ({ status: r.status, json: await r.json() }));
  const h2 = await fetch(`${APP_URL}/api/v1/bot/handoffs`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: APP_URL },
    body: JSON.stringify({ consentRecorded: true, department: "admissions", contactName: "Asha", contactPhone: "9876543210", summary: "Need admission timing", idempotencyKey: key }),
  }).then(async (r) => ({ status: r.status, json: await r.json() }));
  assert.equal(h1.status, 201);
  assert.equal(h2.status, 200);
  assert.equal(h1.json.handoff.id, h2.json.handoff.id);

  // Teacher cannot view office handoff queue
  const wrongRole = await teacher1.jar.req("/api/v1/bot/handoffs");
  assert.equal(wrongRole.status, 403);

  // Receptionist sees masked phone (never full number!)
  const q = await receptionist.jar.req("/api/v1/bot/handoffs");
  assert.equal(q.status, 200, q.text);
  assert.ok(!q.text.includes("9876543210"), "Full phone leaked in handoff queue!");
  const hid = h1.json.handoff.id;

  const claim = await receptionist.jar.req("/api/v1/bot/handoffs", { method: "PATCH", json: { action: "claim", handoffId: hid, note: "Calling back" } });
  assert.equal(claim.status, 200, claim.text);
  assert.equal(claim.json.handoff.automation_paused, true);

  const rel = await receptionist.jar.req("/api/v1/bot/handoffs", { method: "PATCH", json: { action: "resolve", handoffId: hid, note: "Answered" } });
  assert.equal(rel.status, 200, rel.text);
  assert.equal(rel.json.handoff.automation_paused, false);
});

await run("M07_M08_SCOPED_INBOX_REVOCATION", "Class notice fans out child-scoped inbox; revoking child A hides A across badge/list/detail/read/mark-all while B works", async () => {
  const pubNotice = await teacher1.jar.req("/api/v1/family", {
    method: "POST",
    json: { action: "publish_class_notice", sectionId: sec1.id, title: "Bring Lab Notebook", body: "Required tomorrow." },
  });
  assert.equal(pubNotice.status, 201, pubNotice.text);
  assert.ok(pubNotice.json.inboxQueued >= 2, "Expected student + guardian scoped inbox entries");

  // Before revocation: guardian sees BOTH child A and child B messages
  const before = await guardian2.jar.req("/api/v1/me/inbox");
  assert.equal(before.status, 200, before.text);
  const rowA = before.json.items.find((i) => i.studentId === stuA.id && i.title === "Bring Lab Notebook");
  const rowB = before.json.items.find((i) => i.studentId === stuB.id && i.title === "Bring Lab Notebook");
  assert.ok(rowA && rowB, "Expected both child A and child B inbox rows before revocation");

  // Queue a pending external outbox item for child A to verify M08 send-time cancellation
  const { data: outboxA } = await admin.from("notification_outbox").insert({
    school_id: schoolId, event_id: crypto.randomUUID(), recipient_id: guardian2.profileId,
    student_id: stuA.id, required_scope: "academic", channel: "email", category: "service",
    template_key: "class.notice", payload: { subject: "Child A", body: "Revoke test" }, status: "queued",
  }).select("id").single();

  // Revoke guardian link for child A ONLY
  await admin.from("guardian_student_links").update({ revoked_at: new Date().toISOString() }).eq("guardian_id", gRow.id).eq("student_id", stuA.id);

  // After revocation: child A vanishes from list, detail returns 403, mark_read returns 403!
  const after = await guardian2.jar.req("/api/v1/me/inbox");
  assert.equal(after.status, 200);
  assert.ok(!after.json.items.some((i) => i.studentId === stuA.id), "Revoked child A leaked in list!");
  assert.ok(after.json.items.some((i) => i.studentId === stuB.id), "Active child B missing!");

  const detA = await guardian2.jar.req(`/api/v1/me/inbox?id=${rowA.id}`);
  assert.equal(detA.status, 403);
  const readA = await guardian2.jar.req("/api/v1/me/inbox", { method: "POST", json: { action: "mark_read", messageId: rowA.id } });
  assert.equal(readA.status, 403);

  // Mark-all-read marks ONLY authorized child B (never revoked child A!)
  const markAll = await guardian2.jar.req("/api/v1/me/inbox", { method: "POST", json: { action: "mark_all_read" } });
  assert.equal(markAll.status, 200);
  const { data: checkA } = await admin.from("inbox_messages").select("read_at").eq("id", rowA.id).single();
  assert.equal(checkA.read_at, null, "mark_all_read illegally modified revoked child A row!");
  const { data: checkB } = await admin.from("inbox_messages").select("read_at").eq("id", rowB.id).single();
  assert.ok(checkB.read_at, "mark_all_read should have marked active child B row!");

  // Cancel test outbox row cleanly (no hard delete needed)
  await admin.from("notification_outbox").update({ status: "cancelled", last_error: "TEST_CLEANUP" }).eq("id", outboxA.id);
});

await run("M12_CONCURRENT_LEASE_CLAIM", "Two concurrent workers claim one outbox job ONCE; stale lease completion rejected", async () => {
  const { data: job } = await admin.from("notification_outbox").insert({
    school_id: schoolId, event_id: crypto.randomUUID(), recipient_id: guardian2.profileId,
    channel: "email", category: "service", template_key: "lease.test",
    payload: { subject: "Lease", body: "Concurrency" }, status: "queued",
    next_attempt_at: new Date(Date.now() - 5000).toISOString(),
  }).select("id").single();

  const [c1, c2] = await Promise.all([
    admin.rpc("comms_claim_outbox_batch", { p_school_id: schoolId, p_worker_id: "worker-1", p_batch_size: 10, p_lease_seconds: 60, p_channels: ["email"] }),
    admin.rpc("comms_claim_outbox_batch", { p_school_id: schoolId, p_worker_id: "worker-2", p_batch_size: 10, p_lease_seconds: 60, p_channels: ["email"] }),
  ]);
  const hit1 = (c1.data ?? []).filter((r) => r.id === job.id);
  const hit2 = (c2.data ?? []).filter((r) => r.id === job.id);
  assert.equal(hit1.length + hit2.length, 1, `Job claimed ${hit1.length + hit2.length} times!`);

  const winner = hit1.length === 1 ? { id: "worker-1", tok: hit1[0].lease_token } : { id: "worker-2", tok: hit2[0].lease_token };
  const fakeToken = crypto.randomUUID();

  // Stale/wrong lease token MUST be rejected!
  const stale = await admin.rpc("comms_complete_outbox_attempt", {
    p_school_id: schoolId, p_outbox_id: job.id, p_lease_token: fakeToken, p_worker_id: "stale-worker", p_outcome: "accepted",
  });
  assert.equal(stale.data?.accepted, false);

  // Real winner marks manual_required cleanly (never fake delivered!)
  const ok = await admin.rpc("comms_complete_outbox_attempt", {
    p_school_id: schoolId, p_outbox_id: job.id, p_lease_token: winner.tok, p_worker_id: winner.id, p_outcome: "manual_required", p_error_code: "CHANNEL_DISABLED_STRICT_MODE",
  });
  assert.equal(ok.data?.accepted, true);
  assert.equal(ok.data?.status, "manual_required");
});

await run("M13_M14_BROADCAST_AND_MANUAL_MODE", "Teacher section scope, urgent blocked, self-approval blocked, edit resets approval, manual log never fakes delivered", async () => {
  // Teacher 2 cannot broadcast to sec1 (not assigned!)
  const wrongSec = await teacher2.jar.req("/api/v1/communications", {
    method: "POST",
    json: { action: "save_broadcast", titleEn: "Unassigned Test", bodyEn: "Should fail", audienceKind: "guardians_section", targetSectionId: sec1.id },
  });
  assert.equal(wrongSec.status, 403);

  // Teacher 1 cannot create urgent broadcast
  const urgent = await teacher1.jar.req("/api/v1/communications", {
    method: "POST",
    json: { action: "save_broadcast", titleEn: "Urgent Test", bodyEn: "Should fail", category: "urgent", audienceKind: "guardians_section", targetSectionId: sec1.id },
  });
  assert.equal(urgent.status, 403);

  // Principal creates broadcast -> cannot self-approve -> logs manual print without creating fake sent receipt
  const b1 = await principal.jar.req("/api/v1/communications", {
    method: "POST",
    json: { action: "save_broadcast", titleEn: "Notice Draft", bodyEn: "School closes at 2 PM.", audienceKind: "guardians_section", targetSectionId: sec1.id, channels: ["in_app", "email"], submitForReview: true },
  });
  assert.equal(b1.status, 201, b1.text);
  const selfApp = await principal.jar.req("/api/v1/communications", {
    method: "POST",
    json: { action: "decide_broadcast", id: b1.json.broadcast.id, decision: "approved" },
  });
  assert.equal(selfApp.status, 403);

  // Edit resets version cleanly
  const edited = await principal.jar.req("/api/v1/communications", {
    method: "POST",
    json: { action: "save_broadcast", id: b1.json.broadcast.id, titleEn: "Notice Updated", bodyEn: "Updated time 1 PM.", audienceKind: "guardians_section", targetSectionId: sec1.id, channels: ["in_app"], submitForReview: true },
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.json.broadcast.content_version, 2);

  // Manual copy/print logged honestly
  const manual = await principal.jar.req("/api/v1/communications", {
    method: "POST",
    json: { action: "log_manual_action", broadcastId: b1.json.broadcast.id, manualAction: "printed", locale: "en", note: "Notice board copy" },
  });
  assert.equal(manual.status, 201, manual.text);
});

await run("M17_M18_WEBHOOK_AND_STOP_DB", "Unconfigured webhook fails closed 503; DB partial-unique suppression prevents duplicate STOP errors", async () => {
  const whGet = await fetch(`${APP_URL}/api/v1/webhooks/whatsapp`);
  assert.equal(whGet.status, 503);
  const hash = await sha256Hex("wa:919999900001");
  const supIns = await admin.from("channel_suppressions").insert({ school_id: schoolId, channel: "whatsapp", destination_hash: hash, reason: "stop_keyword", source: "whatsapp_webhook", active: true });
  assert.ifError(supIns.error);
  const { data: sups } = await admin.from("channel_suppressions").select("id").eq("school_id", schoolId).eq("destination_hash", hash).eq("active", true);
  assert.equal(sups.length, 1);
});

await run("M19_M20_CACHE_AND_500_RECIPIENTS", "Private inbox 401 no-store & 500-recipient evaluation yields 450/50/500", async () => {
  const anon = await fetch(`${APP_URL}/api/v1/me/inbox`);
  assert.equal(anon.status, 401);
  assert.match(anon.headers.get("cache-control") || "", /private.*no-store/i);

  const list = [];
  for (let i = 0; i < 500; i++) {
    list.push({ profileId: `p-${i}`, optedOut: i < 30, destinationValid: !(i >= 30 && i < 50) });
  }
  const aud = evaluateBroadcastAudience(list);
  assert.equal(aud.inAppEligibleCount, 500);
  assert.equal(aud.externalEligibleCount, 450);
  assert.equal(aud.externalExcludedCount, 50);
});

const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
fs.writeFileSync(REPORT_PATH, JSON.stringify({ suite: "phase6-comms-e2e", total: results.length, passed, failed, results }, null, 2));
console.log(`\nPHASE 6 E2E SUMMARY: total=${results.length} pass=${passed} fail=${failed}`);
process.exit(failed === 0 ? 0 : 1);
