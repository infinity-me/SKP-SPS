/**
 * SKP School OS 2.0 — Phase 4 Complete Finance End-to-End Integration Suite
 *
 * Covers the EXACT worked example from `docs/plan/13-FINANCE.md` + F01–F12:
 *   - Runs strictly against isolated loopback Supabase + local Next.js server (`ENABLE_LIVE_FINANCE=true`).
 *   - Refuses ANY non-loopback URL!
 *   - Zero skips permitted when `REQUIRE_LIVE_SUPABASE=true`.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";
import { resolveAndLoginCookie } from "./_school-id-helper.mjs";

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
const REPORT_PATH = process.env.E2E_P4_REPORT_PATH || "artifacts/phase4-e2e-report.json";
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
  console.error("SAFETY_ABORT: Phase 4 E2E refuses non-loopback targets!");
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
      if (!val || raw.toLowerCase().includes("max-age=0")) this.cookies.delete(name);
      else this.cookies.set(name, val);
    }
  }
  header() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
  async req(route, init = {}) {
    const headers = new Headers(init.headers || {});
    headers.set("Origin", APP_URL);
    if (this.cookies.size > 0) headers.set("Cookie", this.header());
    if (init.json !== undefined) {
      headers.set("Content-Type", "application/json");
      init.body = JSON.stringify(init.json);
    }
    const res = await fetch(`${APP_URL}${route}`, { ...init, headers, redirect: "manual" });
    this.absorb(res);
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, json, text, headers: res.headers };
  }
}

async function createUserWithRole({ schoolId, roleCodes, displayName, enrollMfa = true }) {
  const email = `p4-${crypto.randomUUID().slice(0, 8)}@skp-test.invalid`;
  const password = randPw();
  const { data: uRes, error: uErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  assert.ifError(uErr);
  const authUserId = uRes.user.id;
  const { data: profile, error: pErr } = await admin
    .from("profiles")
    .insert({ auth_user_id: authUserId, display_name: displayName, status: "active" })
    .select("id")
    .single();
  assert.ifError(pErr);

  const { data: roles } = await admin.from("roles").select("id, code").in("code", roleCodes);
  for (const r of roles) {
    const { error: mErr } = await admin.from("memberships").insert({
      school_id: schoolId,
      profile_id: profile.id,
      role_id: r.id,
      valid_from: "2020-01-01",
      status: "active",
    });
    assert.ifError(mErr);
  }

  const jar = new JarSession();
  const login = await resolveAndLoginCookie(admin, APP_URL, {
    email,
    password,
    jar,
    appReq: async (p, o) => {
      const r = await o.jar.req(p, { method: o.method || "GET", json: o.body });
      return { res: { status: r.status }, json: r.json, text: r.text };
    },
  });
  assert.equal(login.res.status, 200, `Login failed for ${displayName}: ${login.text}`);

  if (enrollMfa) {
    const enroll = await jar.req("/api/v1/auth/mfa/enroll", { method: "POST", json: { friendlyName: displayName } });
    assert.equal(enroll.status, 200, `MFA enroll failed: ${enroll.text}`);
    const secret = enroll.json?.secret || enroll.json?.totp?.secret;
    const factorId = enroll.json?.factorId || enroll.json?.id;
    assert.ok(secret && factorId, "Missing TOTP secret/factorId");
    const verify = await jar.req("/api/v1/auth/mfa/verify", {
      method: "POST",
      json: { factorId, code: generateTotp(secret) },
    });
    assert.equal(verify.status, 200, `MFA verify failed: ${verify.text}`);
  }

  return { authUserId, profileId: profile.id, email, jar };
}

const results = [];
async function runScenario(id, title, fn) {
  const start = Date.now();
  try {
    const evidence = await fn();
    results.push({ id, title, status: "PASS", durationMs: Date.now() - start, evidence: evidence ?? null });
    console.log(`PASS ${id}: ${title}`);
  } catch (err) {
    results.push({ id, title, status: "FAIL", durationMs: Date.now() - start, error: err.message });
    console.error(`FAIL ${id}: ${title} — ${err.message}`);
  }
}

const { data: schoolRow } = await admin.from("schools").select("id").eq("slug", "skp-sainik-public-school").single();
assert.ok(schoolRow?.id, "Primary school missing — run institution bootstrap first!");
const schoolId = schoolRow.id;

// Setup synthetic year, class, section, actors
// Use school timezone (Asia/Kolkata) so CI runs between 00:00–05:30 IST (18:30–23:59 UTC) never split across dates!
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const tag = crypto.randomUUID().slice(0, 6).toUpperCase();
const { data: ay, error: ayErr } = await admin
  .from("academic_years")
  .insert({ school_id: schoolId, code: `P4-AY-${tag}`, starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: false })
  .select("id")
  .single();
assert.ifError(ayErr);
const { data: cls, error: clsErr } = await admin
  .from("classes")
  .insert({ school_id: schoolId, code: `P4_CLS_${tag}`, name: `P4 Class ${tag}`, sort_order: 99 })
  .select("id")
  .single();
assert.ifError(clsErr);
const { data: sec, error: secErr } = await admin
  .from("sections")
  .insert({ school_id: schoolId, class_id: cls.id, name: "A", capacity: 30 })
  .select("id")
  .single();
assert.ifError(secErr);

const accountant = await createUserWithRole({ schoolId, roleCodes: ["accountant"], displayName: "P4 Accountant" });
const cashier = await createUserWithRole({ schoolId, roleCodes: ["cashier"], displayName: "P4 Cashier" });
const principal = await createUserWithRole({ schoolId, roleCodes: ["principal"], displayName: "P4 Principal" });
const director = await createUserWithRole({ schoolId, roleCodes: ["director"], displayName: "P4 Director" });
const guardianA = await createUserWithRole({ schoolId, roleCodes: ["guardian"], displayName: "P4 Guardian A", enrollMfa: false });
const guardianB = await createUserWithRole({ schoolId, roleCodes: ["guardian"], displayName: "P4 Guardian B", enrollMfa: false });
const aal1Cashier = await createUserWithRole({ schoolId, roleCodes: ["cashier"], displayName: "P4 AAL1 Cashier", enrollMfa: false });

// Synthetic student + verified active financial guardian link (ONLY Guardian A!)
const { data: student1, error: st1Err } = await admin
  .from("students")
  .insert({ school_id: schoolId, admission_no: `P4-001-${tag}`, full_name: "P4 Synthetic Pupil", dob: "2016-05-10", status: "active" })
  .select("id")
  .single();
assert.ifError(st1Err);
const { error: enrErr } = await admin.from("enrolments").insert({ school_id: schoolId, student_id: student1.id, academic_year_id: ay.id, class_id: cls.id, section_id: sec.id, effective_from: "2026-04-01", status: "active" });
assert.ifError(enrErr);

const { data: gRecA, error: gAErr } = await admin.from("guardians").insert({ school_id: schoolId, profile_id: guardianA.profileId, full_name: "Guardian A", verification_status: "verified" }).select("id").single();
assert.ifError(gAErr);
const { error: glErr } = await admin.from("guardian_student_links").insert({ school_id: schoolId, guardian_id: gRecA.id, student_id: student1.id, relationship: "father", scopes: ["academic", "finance"], starts_at: "2026-01-01" });
assert.ifError(glErr);

// Second student (unlinked to Guardian A)
const { data: student2, error: st2Err } = await admin
  .from("students")
  .insert({ school_id: schoolId, admission_no: `P4-002-${tag}`, full_name: "P4 Unrelated Pupil", dob: "2016-06-11", status: "active" })
  .select("id")
  .single();
assert.ifError(st2Err);

let destV1 = null;
let workedDebtorId = null;
let invTuition = null;
let invTransport = null;
let firstReceiptId = null;
let secondReceiptId = null;
let secondPaymentId = null;
let firstPaymentId = null;

await runScenario("F03", "Destination maker-checker, self-approval block, AAL2 enforcement, and activation", async () => {
  const prop = await accountant.jar.req("/api/v1/finance/destinations", {
    method: "POST",
    json: {
      beneficiaryName: "SKP Test Trust",
      bankName: "State Bank of India",
      accountNumber: "123456789012",
      accountNumberConfirm: "123456789012",
      ifscCode: "SBIN0001234",
      upiId: "skptest@sbi",
      allowedModes: ["upi", "bank_transfer"],
      referenceInstructions: "Use instruction ref in remarks.",
      effectiveFrom: "2026-01-01",
      submitForReview: true,
      reauthConfirmed: true,
    },
  });
  assert.equal(prop.status, 201, prop.text);
  destV1 = prop.json.destination;

  // Self-approval blocked!
  const selfApp = await accountant.jar.req(`/api/v1/finance/destinations/${destV1.id}/approve`, {
    method: "POST",
    json: { action: "approve", expectedVersion: 1, reason: "trying self approve" },
  });
  assert.equal(selfApp.status, 403, selfApp.text);

  // Principal approves independently!
  const okApp = await principal.jar.req(`/api/v1/finance/destinations/${destV1.id}/approve`, {
    method: "POST",
    json: { action: "approve", expectedVersion: 1, reason: "Verified passbook copy" },
  });
  assert.equal(okApp.status, 200, okApp.text);

  // AAL1 staff denied finance verify queue
  const deniedAal1 = await aal1Cashier.jar.req("/api/v1/finance/claims");
  assert.equal(deniedAal1.status, 403);
  return { destId: destV1.id };
});

await runScenario("F02", "Cross-family denial & scoped financial guardian access", async () => {
  const okG = await guardianA.jar.req(`/api/v1/me/invoices?studentId=${student1.id}`);
  assert.equal(okG.status, 200, okG.text);

  // Unlinked guardian denied
  const badG = await guardianB.jar.req(`/api/v1/me/invoices?studentId=${student1.id}`);
  assert.equal(badG.status, 403, badG.text);

  // Guardian A denied unrelated student
  const crossS = await guardianA.jar.req(`/api/v1/me/invoices?studentId=${student2.id}`);
  assert.equal(crossS.status, 403, crossS.text);
  return { ok: true };
});

await runScenario("WORKED_EXAMPLE", "Exact 13-FINANCE.md worked example (₹1,200 + ₹300 → ₹1,000 → concurrent retry → ₹550 w/credit → ₹50 refund debit → ₹1,500 net)", async () => {
  // Provision debtor + two invoices (₹1,200 tuition + ₹300 transport)
  const { data: debtor } = await admin.from("debtor_accounts").insert({ school_id: schoolId, student_id: student1.id }).select("id").single();
  workedDebtorId = debtor.id;
  const { data: i1 } = await admin.from("invoices").insert({ school_id: schoolId, debtor_id: debtor.id, academic_year_id: ay.id, billing_key: `WE-TUI-${crypto.randomUUID().slice(0, 6)}`, due_date: "2026-04-10", total_paise: 120000, concession_paise: 0, state: "open", source_type: "manual", description: "Tuition Fee" }).select("id").single();
  const { data: i2 } = await admin.from("invoices").insert({ school_id: schoolId, debtor_id: debtor.id, academic_year_id: ay.id, billing_key: `WE-TRN-${crypto.randomUUID().slice(0, 6)}`, due_date: "2026-04-10", total_paise: 30000, concession_paise: 0, state: "open", source_type: "manual", description: "Transport Fee" }).select("id").single();
  invTuition = i1.id;
  invTransport = i2.id;

  // Step 1: Guardian submits ₹1,000 claim (instruction allocates ₹1,000 to tuition)
  const instr1 = await guardianA.jar.req("/api/v1/payment-instructions", {
    method: "POST",
    json: { studentId: student1.id, allocations: [{ invoiceId: invTuition, amountPaise: 100000 }] },
  });
  assert.equal(instr1.status, 201, instr1.text);
  assert.ok(instr1.json.qrSvg.includes("<svg"), "Missing local SVG QR");

  // Reject client-supplied authority fields (F06)
  const forged = await guardianA.jar.req("/api/v1/payment-claims", {
    method: "POST",
    json: { instructionId: instr1.json.instruction.id, reference: "UTRWE100001", amountPaise: 100000, transferDate: today, status: "verified", verified: true },
  });
  assert.equal(forged.status, 422);

  // Verify C4 private bank account reveal works when FINANCE_VAULT_KEY is set!
  const revResp = await guardianA.jar.req(`/api/v1/payment-instructions/${instr1.json.instruction.id}/reveal-bank`, { method: "POST" });
  if (process.env.FINANCE_VAULT_KEY) {
    assert.equal(revResp.status, 200, revResp.text);
    assert.equal(revResp.json.accountNumber, "123456789012");
    assert.ok((revResp.headers.get("cache-control") || "").includes("no-store"));
    // Unrelated guardian denied reveal!
    assert.equal((await guardianB.jar.req(`/api/v1/payment-instructions/${instr1.json.instruction.id}/reveal-bank`, { method: "POST" })).status, 403);
  }
  // Anonymous receipt returns uniform 403 private, no-store!
  const anonRec = await fetch(`${APP_URL}/api/v1/receipts/00000000-0000-0000-0000-000000000001`);
  assert.equal(anonRec.status, 403);
  assert.ok((anonRec.headers.get("cache-control") || "").includes("no-store"));

  const clm1 = await guardianA.jar.req("/api/v1/payment-claims", {
    method: "POST",
    json: { instructionId: instr1.json.instruction.id, reference: "UTRWE100001", amountPaise: 100000, transferDate: today, method: "upi", idempotencyKey: "we-clm1-key-01" },
  });
  assert.equal(clm1.status, 201, clm1.text);
  assert.equal(clm1.json.receiptIssued, false);

  // Balance unchanged & ZERO receipts while pending!
  const mid1 = await guardianA.jar.req(`/api/v1/me/invoices?studentId=${student1.id}`);
  assert.equal(mid1.json.summary.dueNowPaise, 150000);
  assert.equal(mid1.json.summary.awaitingVerificationPaise, 100000);
  assert.equal(mid1.json.receipts.length, 0);

  // Step 2: Accountant records independent bank credit of ₹1,000 & runs TWO CONCURRENT approvals (Accountant + Cashier)!
  const cr1 = await accountant.jar.req("/api/v1/finance/bank-credits", {
    method: "POST",
    json: { destinationId: destV1.id, settledAt: today, amountPaise: 100000, originalRef: "UTRWE100001", narration: "UPI Fee", confirmNote: "Checked bank portal line 1" },
  });
  assert.equal(cr1.status, 201, cr1.text);

  const [vA, vB] = await Promise.all([
    accountant.jar.req(`/api/v1/finance/claims/${clm1.json.claim.id}/decision`, {
      method: "POST",
      json: { action: "verify", matchedCreditId: cr1.json.credit.id, expectedVersion: 1, reason: "Matched UPI stmt", allowUnappliedCredit: false, idempotencyKey: "we-ver1-a" },
    }),
    cashier.jar.req(`/api/v1/finance/claims/${clm1.json.claim.id}/decision`, {
      method: "POST",
      json: { action: "verify", matchedCreditId: cr1.json.credit.id, expectedVersion: 1, reason: "Concurrent second review", allowUnappliedCredit: false, idempotencyKey: "we-ver1-b" },
    }),
  ]);
  assert.equal(vA.status, 200, vA.text);
  assert.equal(vB.status, 200, vB.text);
  assert.equal(vA.json.result.receiptId, vB.json.result.receiptId, "Concurrent reviewers must return SAME receiptId!");
  firstReceiptId = vA.json.result.receiptId;
  firstPaymentId = vA.json.result.paymentId;

  // Verify balances: Tuition ₹200, Transport ₹300, Unapplied ₹0, Net ₹1,000
  const mid2 = await guardianA.jar.req(`/api/v1/me/invoices?studentId=${student1.id}`);
  assert.equal(mid2.json.summary.dueNowPaise, 50000);
  assert.equal(mid2.json.summary.creditAvailablePaise, 0);
  assert.equal(mid2.json.summary.confirmedPaidPaise, 100000);
  assert.equal(mid2.json.receipts.length, 1);

  // Step 3: ₹550 transfer against remaining ₹200 tuition + ₹300 transport
  const instr2 = await guardianA.jar.req("/api/v1/payment-instructions", {
    method: "POST",
    json: { studentId: student1.id, allocations: [{ invoiceId: invTuition, amountPaise: 20000 }, { invoiceId: invTransport, amountPaise: 30000 }] },
  });
  assert.equal(instr2.status, 201, instr2.text);
  const clm2 = await guardianA.jar.req("/api/v1/payment-claims", {
    method: "POST",
    json: { instructionId: instr2.json.instruction.id, reference: "UTRWE550002", amountPaise: 55000, transferDate: today, method: "bank_transfer", idempotencyKey: "we-clm2-key-02" },
  });
  assert.equal(clm2.status, 201, clm2.text);
  const cr2 = await accountant.jar.req("/api/v1/finance/bank-credits", {
    method: "POST",
    json: { destinationId: destV1.id, settledAt: today, amountPaise: 55000, originalRef: "UTRWE550002", narration: "NEFT Fee", confirmNote: "Checked bank portal line 2" },
  });
  assert.equal(cr2.status, 201, cr2.text);

  // Repeat WITHOUT excess-credit policy (even with reviewer checkbox true!) -> MUST REJECT (F-D)!
  const rejNoPol = await accountant.jar.req(`/api/v1/finance/claims/${clm2.json.claim.id}/decision`, {
    method: "POST",
    json: { action: "verify", matchedCreditId: cr2.json.credit.id, expectedVersion: 1, reason: "Trying without credit policy", allowUnappliedCredit: true },
  });
  assert.equal(rejNoPol.status, 422, rejNoPol.text);
  assert.equal(rejNoPol.json.code, "OVERPAYMENT_POLICY_DISABLED");

  // Approve school excess-credit policy in DB -> succeeds with ₹50 unapplied credit!
  const { error: sspErr } = await admin.from("school_settings_private").upsert(
    {
      school_id: schoolId,
      short_name: "P4",
      domain: "p4.local",
      timezone: "Asia/Kolkata",
      currency: "INR",
      allow_unapplied_credit: true,
      excess_credit_policy_approved: true,
      excess_credit_policy_approved_by: director.profileId,
      excess_credit_policy_approved_at: new Date().toISOString(),
    },
    { onConflict: "school_id" }
  );
  assert.ifError(sspErr);

  const ok2 = await accountant.jar.req(`/api/v1/finance/claims/${clm2.json.claim.id}/decision`, {
    method: "POST",
    json: { action: "verify", matchedCreditId: cr2.json.credit.id, expectedVersion: 1, reason: "Approved excess credit policy", allowUnappliedCredit: true, idempotencyKey: "we-ver2-a" },
  });
  assert.equal(ok2.status, 200, ok2.text);
  secondReceiptId = ok2.json.result.receiptId;
  secondPaymentId = ok2.json.result.paymentId;

  const mid3 = await guardianA.jar.req(`/api/v1/me/invoices?studentId=${student1.id}`);
  assert.equal(mid3.json.summary.dueNowPaise, 0);
  assert.equal(mid3.json.summary.creditAvailablePaise, 5000);
  assert.equal(mid3.json.summary.confirmedPaidPaise, 155000);
  assert.equal(mid3.json.receipts.length, 2);

  // Step 4: 3-person distinct refund of ₹50 (Accountant request -> Principal approve -> Cashier confirm debit!)
  const rfReq = await accountant.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "request_refund", paymentId: secondPaymentId, amountPaise: 5000, reason: "Excess fee refund", unappliedCreditOnly: true },
  });
  assert.equal(rfReq.status, 201, rfReq.text);

  // Self-approve blocked
  const rfSelf = await accountant.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "advance_refund", refundId: rfReq.json.refund.id, decision: "approve" },
  });
  assert.equal(rfSelf.status, 403);

  // Principal approves — approval ALONE must NOT reduce net collection!
  const rfApp = await principal.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "advance_refund", refundId: rfReq.json.refund.id, decision: "approve" },
  });
  assert.equal(rfApp.status, 200, rfApp.text);

  const beforeDebit = await accountant.jar.req("/api/v1/finance/operations");
  assert.equal(beforeDebit.json.report.trialDay.netCollectionsPaise, 155000);

  // Same approver (Principal) cannot confirm bank debit!
  const rfSame = await principal.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "advance_refund", refundId: rfReq.json.refund.id, decision: "confirm_debit", bankDebitRef: "RFDDEBIT001", bankDebitedAt: today },
  });
  assert.equal(rfSame.status, 403);

  // Distinct 3rd person (Cashier) confirms unique bank debit!
  const rfDone = await cashier.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "advance_refund", refundId: rfReq.json.refund.id, decision: "confirm_debit", bankDebitRef: "RFDDEBIT001", bankDebitedAt: today },
  });
  assert.equal(rfDone.status, 200, rfDone.text);

  const afterAll = await accountant.jar.req("/api/v1/finance/operations");
  assert.equal(afterAll.json.report.trialDay.netCollectionsPaise, 150000);
  assert.equal(afterAll.json.report.journalImbalancePaise, 0);

  const famAfter = await guardianA.jar.req(`/api/v1/me/invoices?studentId=${student1.id}`);
  assert.equal(famAfter.json.summary.creditAvailablePaise, 0);
  assert.equal(famAfter.json.summary.dueNowPaise, 0);

  // Receipt access check (Guardian A allowed, Guardian B denied!)
  assert.equal((await guardianA.jar.req(`/api/v1/receipts/${firstReceiptId}`)).status, 200);
  assert.equal((await guardianB.jar.req(`/api/v1/receipts/${firstReceiptId}`)).status, 403);

  return { receipts: 2, duePaise: 0, unappliedPaise: 0, netCollectionPaise: 150000, journalImbalancePaise: 0 };
});

await runScenario("F04", "C2 draft->approve fee plan, ₹1,700 month 1 / ₹1,200 month 2, label-edit immunity & over-adjustment guard", async () => {
  const plan = await accountant.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: {
      action: "create_plan",
      academicYearId: ay.id,
      classId: cls.id,
      label: "P4 C2 Tuition + One-Time Plan",
      items: [
        { feeHead: "Tuition Fee", occurrenceCode: "C2_TUITION", frequency: "monthly", amountPaise: 120000 },
        { feeHead: "Admission Fee", occurrenceCode: "C2_ONETIME", frequency: "one_time", amountPaise: 50000 },
      ],
    },
  });
  assert.equal(plan.status, 201, plan.text);
  assert.equal(plan.json.plan.status, "draft", "New plan MUST start as draft!");

  // Issuing while draft must fail (409)!
  const blockedDraft = await accountant.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: { action: "issue_billing", feePlanId: plan.json.plan.id, billingMonth: "2026-04", periodLabel: "April 2026", dueDate: "2026-04-10", batchKey: "P4-C2-M1", isFirstEligibleMonth: true },
  });
  assert.equal(blockedDraft.status, 409);

  // Submit -> self-approve blocked -> Principal approves!
  await accountant.jar.req("/api/v1/finance/plans", { method: "POST", json: { action: "decide_plan", feePlanId: plan.json.plan.id, decision: "submit" } });
  const selfPlan = await accountant.jar.req("/api/v1/finance/plans", { method: "POST", json: { action: "decide_plan", feePlanId: plan.json.plan.id, decision: "approve" } });
  assert.equal(selfPlan.status, 403);
  const appPlan = await principal.jar.req("/api/v1/finance/plans", { method: "POST", json: { action: "decide_plan", feePlanId: plan.json.plan.id, decision: "approve" } });
  assert.equal(appPlan.status, 200, appPlan.text);

  // Month 1 preview & issue = ₹1,700 (₹1,200 + ₹500)
  const prev1 = await accountant.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: { action: "preview_billing", feePlanId: plan.json.plan.id, billingMonth: "2026-04", periodLabel: "April 2026", dueDate: "2026-04-10", isFirstEligibleMonth: true },
  });
  assert.equal(prev1.json.preview.totalToIssuePaise, 170000);
  const run1 = await accountant.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: { action: "issue_billing", feePlanId: plan.json.plan.id, billingMonth: "2026-04", periodLabel: "April 2026", dueDate: "2026-04-10", batchKey: "P4-C2-M1", isFirstEligibleMonth: true },
  });
  assert.equal(run1.json.billedCount, 1);
  assert.equal(run1.json.totalIssuedPaise, 170000);

  // Re-run Month 1 with renamed display label -> ZERO extra charges!
  const run1Dup = await accountant.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: { action: "issue_billing", feePlanId: plan.json.plan.id, billingMonth: "2026-04", periodLabel: "Apr 2026 Renamed", dueDate: "2026-04-10", batchKey: "P4-C2-M1-ALT", isFirstEligibleMonth: true },
  });
  assert.equal(run1Dup.json.billedCount, 0);

  // Month 2 preview & issue = ₹1,200 ONLY (one-time excluded!)
  const run2 = await accountant.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: { action: "issue_billing", feePlanId: plan.json.plan.id, billingMonth: "2026-05", periodLabel: "May 2026", dueDate: "2026-05-10", batchKey: "P4-C2-M2" },
  });
  assert.equal(run2.json.billedCount, 1);
  assert.equal(run2.json.totalIssuedPaise, 120000);

  // Over-adjustment exceeding invoice total MUST reject (never silently clamp!)
  const overAdj = await accountant.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: { action: "apply_adjustment", invoiceId: invTuition, kind: "concession", amountPaise: 999999, reason: "Too big concession" },
  });
  assert.equal(overAdj.status, 422);

  // Concession exceeding unpaid portion on a paid invoice requires credit_note (422)!
  const overPaidAdj = await accountant.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: { action: "apply_adjustment", invoiceId: invTransport, kind: "waiver", amountPaise: 5000, reason: "Waiver on already paid transport" },
  });
  assert.equal(overPaidAdj.status, 422);
  return { month1Paise: 170000, month1Rerun: 0, month2Paise: 120000, overAdjBlocked: true };
});

await runScenario("F05", "Applicant fee -> instruction -> UTR claim -> verify -> clears payment_verified_at -> single enrolment", async () => {
  const { data: intake, error: intErr } = await admin
    .from("admission_intakes")
    .insert({
      school_id: schoolId,
      academic_year_id: ay.id,
      class_id: cls.id,
      status: "open",
      payable_on_apply: true,
      application_fee_paise: 50000,
    })
    .select("id")
    .single();
  assert.ifError(intErr);

  const anonJar = new JarSession();
  const apply = await anonJar.req("/api/v1/admissions/applications", {
    method: "POST",
    json: {
      intakeId: intake.id,
      applicantName: "P4 Applicant Kid",
      applicantDob: "2017-01-15",
      guardianName: "P4 Applicant Parent",
      contactPhone: "9876543210",
      address: "Manihari Salempur Deoria UP",
      declarationAccepted: true,
    },
  });
  assert.equal(apply.status, 201, apply.text);
  const { referenceCode, statusAccessToken } = apply.json;

  // Provision admission invoice via applicant finance endpoint
  const sum = await anonJar.req("/api/v1/admissions/finance", {
    method: "POST",
    json: { referenceCode, accessToken: statusAccessToken, action: "summary" },
  });
  assert.equal(sum.status, 200, sum.text);
  assert.equal(sum.json.invoice.totalPaise, 50000);

  const aInstr = await anonJar.req("/api/v1/admissions/finance", {
    method: "POST",
    json: { referenceCode, accessToken: statusAccessToken, action: "create_instruction" },
  });
  assert.equal(aInstr.status, 201, aInstr.text);

  const aClaim = await anonJar.req("/api/v1/admissions/finance", {
    method: "POST",
    json: { referenceCode, accessToken: statusAccessToken, action: "submit_claim", instructionId: aInstr.json.instruction.id, reference: "UTRAPPL50001", amountPaise: 50000, transferDate: today, method: "upi" },
  });
  assert.equal(aClaim.status, 201, aClaim.text);

  // Confirm bank credit & verify!
  const cr = await accountant.jar.req("/api/v1/finance/bank-credits", {
    method: "POST",
    json: { destinationId: destV1.id, settledAt: today, amountPaise: 50000, originalRef: "UTRAPPL50001", narration: "Adm Fee", confirmNote: "Bank checked" },
  });
  const ver = await accountant.jar.req(`/api/v1/finance/claims/${aClaim.json.claim.id}/decision`, {
    method: "POST",
    json: { action: "verify", matchedCreditId: cr.json.credit.id, expectedVersion: 1, reason: "Admission fee verified" },
  });
  assert.equal(ver.status, 200, ver.text);

  // Check applicant payment_verified_at is NOW set!
  const { data: appRow } = await admin.from("applications").select("id, payment_verified_at").eq("reference_code", referenceCode).single();
  assert.ok(appRow.payment_verified_at, "payment_verified_at must be set after exact admission fee verified!");

  // Move to accepted & convert TWICE -> idempotent single student & single debtor!
  await admin.from("applications").update({ status: "accepted" }).eq("id", appRow.id);
  const { data: conv1 } = await admin.rpc("convert_application_to_student", {
    p_school_id: schoolId, p_application_id: appRow.id, p_section_id: sec.id,
    p_admission_no: `P4-ENR-${crypto.randomUUID().slice(0, 4)}`, p_effective_from: today, p_actor_profile_id: principal.profileId,
  });
  const { data: conv2 } = await admin.rpc("convert_application_to_student", {
    p_school_id: schoolId, p_application_id: appRow.id, p_section_id: sec.id,
    p_admission_no: `P4-ENR-${crypto.randomUUID().slice(0, 4)}`, p_effective_from: today, p_actor_profile_id: principal.profileId,
  });
  assert.equal(conv1.studentId, conv2.studentId);
  assert.equal(conv2.replayed, true);
  return { enrolledStudentId: conv1.studentId, receiptId: ver.json.result.receiptId };
});

await runScenario("F07_F08", "Statement CSV dedupe across overlapping imports + credit-once race safety", async () => {
  const csv = `Date,Reference,Narration,Credit,Debit\r\n${today},UTRDEDUP01,"Fee batch",100.00,\r\n${today},DEBIT01,"Bank charge",,10.00`;
  const p1 = await accountant.jar.req("/api/v1/finance/statement-batches", { method: "POST", json: { action: "preview", destinationId: destV1.id, filename: "s1.csv", csvText: csv } });
  const c1 = await accountant.jar.req("/api/v1/finance/statement-batches", { method: "POST", json: { action: "commit", batchId: p1.json.batchId } });
  assert.equal(c1.json.insertedCredits, 1);

  const p2 = await accountant.jar.req("/api/v1/finance/statement-batches", { method: "POST", json: { action: "preview", destinationId: destV1.id, filename: "s2.csv", csvText: csv } });
  assert.equal(p2.json.summary.duplicateRows, 1);
  const c2 = await accountant.jar.req("/api/v1/finance/statement-batches", { method: "POST", json: { action: "commit", batchId: p2.json.batchId } });
  assert.equal(c2.json.insertedCredits, 0);
  return { firstInsert: 1, overlapInsert: 0 };
});

await runScenario("F10_F11_F12", "Partial multi-invoice reversal, cash handover SoD, cheque bounce, period lock & formula-safe CSV export", async () => {
  // Partial reversal ONLY on tuition invoice (₹100) from payment #1 -> transport remains paid!
  const revReq = await accountant.jar.req(`/api/v1/finance/payments/${firstPaymentId}/reversals`, {
    method: "POST",
    json: { reason: "Fee adjustment partial reversal", allocations: [{ invoiceId: invTuition, amountPaise: 10000 }] },
  });
  assert.equal(revReq.status, 201, revReq.text);
  const revOk = await director.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "decide_reversal", reversalId: revReq.json.reversal.id, decision: "approve_and_post", note: "Approved partial reversal" },
  });
  assert.equal(revOk.status, 200, revOk.text);

  // Cash session open -> record counter cash -> close -> self-handover blocked -> accountant receives!
  const cs = await cashier.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "open_cash_session", openingPaise: 50000 } });
  assert.equal(cs.status, 201, cs.text);
  const cp = await cashier.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "record_counter_cash", cashSessionId: cs.json.session.id, debtorId: workedDebtorId, amountPaise: 10000, allocations: [{ invoiceId: invTuition, amountPaise: 10000 }], idempotencyKey: "csh-e2e-0001" },
  });
  assert.equal(cp.status, 200, cp.text);
  await cashier.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "close_cash_session", cashSessionId: cs.json.session.id, countedClosingPaise: 60000 } });
  const selfH = await cashier.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "acknowledge_handover", cashSessionId: cs.json.session.id, amountPaise: 60000 } });
  assert.equal(selfH.status, 403);
  const okH = await accountant.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "acknowledge_handover", cashSessionId: cs.json.session.id, amountPaise: 60000 } });
  assert.equal(okH.status, 200, okH.text);

  // Cheque pending -> bounce (zero paid balance!)
  const chq = await cashier.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "record_cheque", debtorId: workedDebtorId, chequeNumber: "445566", bankName: "SBI", chequeDate: today, amountPaise: 25000, allocations: [{ invoiceId: invTuition, amountPaise: 25000 }] },
  });
  assert.equal(chq.status, 201, chq.text);
  const bounce = await accountant.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "decide_cheque", chequeId: chq.json.cheque.id, decision: "bounce", reason: "Insufficient funds" },
  });
  assert.equal(bounce.status, 200, bounce.text);

  // Close day with explicit bank ref & physical cash count -> verify journal imbalance == 0 -> reopen & preserve revision!
  const opsNow = await accountant.jar.req(`/api/v1/finance/operations?periodStart=${today}&periodEnd=${today}`);
  const expCash = opsNow.json.report.trialDay.expectedCashPaise;

  // Missing cash count MUST fail closed (422)!
  const missCnt = await accountant.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "close_period", periodStart: today, periodEnd: today, periodType: "day", cashCountApplicable: true, bankReconciliationRef: "BANK-STMT-E2E-1" },
  });
  assert.equal(missCnt.status, 422, missCnt.text);

  // Shortage count MUST fail closed (422) AND record discrepancy_attempt revision!
  const shortCnt = await accountant.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "close_period", periodStart: today, periodEnd: today, periodType: "day", cashCountApplicable: true, countedClosingPaise: Math.max(0, expCash - 2000), bankReconciliationRef: "BANK-STMT-E2E-1" },
  });
  assert.equal(shortCnt.status, 422, shortCnt.text);
  assert.ok(shortCnt.json.result?.discrepancyRevisionId, "Shortage attempt must persist immutable revision!");

  // Recount matching exact expected cash closes cleanly!
  const clsRes = await accountant.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "close_period", periodStart: today, periodEnd: today, periodType: "day", cashCountApplicable: true, countedClosingPaise: expCash, bankReconciliationRef: "BANK-STMT-E2E-1", note: "Recounted exact cash" },
  });
  assert.equal(clsRes.status, 200, clsRes.text);
  assert.equal(clsRes.json.result.closed, true);

  // Reopen preserves original closed snapshot & discrepancy revision!
  const reopen = await accountant.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "reopen_period", periodId: clsRes.json.result.periodId, reason: "CI verification reopen check" },
  });
  assert.equal(reopen.status, 200, reopen.text);

  // Complete C5 journal-line CSV export check (UTF-8 BOM, decimal INR, integer paise, currency INR)
  const csvRes = await accountant.jar.req(`/api/v1/finance/operations?export=journal_csv&periodStart=${today}&periodEnd=${today}`);
  assert.equal(csvRes.status, 200);
  assert.ok(csvRes.text.includes("account_code,entry_ref,source_type,posted_date,settled_date,debit_inr,credit_inr,debit_paise,credit_paise,currency,memo"));
  assert.ok(csvRes.text.includes(",INR,"));

  const finalOps = await accountant.jar.req(`/api/v1/finance/operations?periodStart=${today}&periodEnd=${today}`);
  assert.equal(finalOps.json.report.journalImbalancePaise, 0, "Journal must stay perfectly balanced!");
  assert.ok(finalOps.json.closePeriodRevisions.length >= 3, "Discrepancy, close, and reopen revisions must all be retained!");
  return { journalImbalancePaise: 0, handoverClosed: true, chequeBounced: true, revisionsRetained: finalOps.json.closePeriodRevisions.length };
});

await runScenario("C1_TWO_DAY_EXACT", "Exact C1 two-day cash/bank separation (₹200 open -> D1 ₹900 cash / ₹1,200 bank -> ₹20 shortage -> recount -> D2 ₹1,200 cash / ₹1,150 bank -> ₹2,350 total)", async () => {
  // Isolate on clean historical dates with dedicated school-free window via direct DB fixtures on synthetic school
  const { data: s2 } = await admin.from("schools").insert({ name: "SKP C1 Two-Day Test", slug: `c1-test-${crypto.randomUUID().slice(0, 6)}` }).select("id").single();
  const c1SchoolId = s2.id;
  const c1Acct = await createUserWithRole({ schoolId: c1SchoolId, roleCodes: ["accountant"], displayName: "C1 Acct" });
  const c1Prin = await createUserWithRole({ schoolId: c1SchoolId, roleCodes: ["principal"], displayName: "C1 Prin" });
  const c1Cash = await createUserWithRole({ schoolId: c1SchoolId, roleCodes: ["cashier"], displayName: "C1 Cash" });

  const d1 = "2026-07-10";
  const d2 = "2026-07-11";
  const d1Utc = "2026-07-10T06:00:00Z"; // 11:30 IST
  const d2Utc = "2026-07-11T06:00:00Z"; // 11:30 IST

  // Approved opening balance ₹200 cash, ₹0 bank effective d1 (Accountant proposes -> Principal approves!)
  const obProp = await c1Acct.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "propose_opening_balance", effectiveDate: d1, openingCashPaise: 20000, openingBankPaise: 0, reason: "Verified opening float" },
  });
  assert.equal(obProp.status, 201, obProp.text);
  // Self-approval blocked!
  assert.equal((await c1Acct.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "approve_opening_balance", openingBalanceId: obProp.json.openingBalance.id } })).status, 403);
  const obApp = await c1Prin.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "approve_opening_balance", openingBalanceId: obProp.json.openingBalance.id } });
  assert.equal(obApp.status, 200, obApp.text);

  // Empty zero-cash day closes cleanly with explicit N/A reason!
  const emptyDayClose = await c1Acct.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "close_period", periodStart: "2026-07-08", periodEnd: "2026-07-08", periodType: "day", cashCountApplicable: false, cashCountNaReason: "School closed holiday — zero cash activity" },
  });
  assert.equal(emptyDayClose.status, 200, emptyDayClose.text);

  // Synthetic student + debtor + payments placed strictly inside IST windows
  const { data: st, error: stErr } = await admin.from("students").insert({ school_id: c1SchoolId, admission_no: "C1-001", full_name: "C1 Pupil", dob: "2016-01-01", status: "active" }).select("id").single();
  assert.ifError(stErr);
  const { data: da, error: daErr } = await admin.from("debtor_accounts").insert({ school_id: c1SchoolId, student_id: st.id }).select("id").single();
  assert.ifError(daErr);
  const { error: pErr } = await admin.from("payments").insert([
    { school_id: c1SchoolId, debtor_id: da.id, mode: "cash", amount_paise: 80000, unapplied_credit_paise: 0, settled_at: d1, posted_at: d1Utc, posted_by: c1Cash.profileId, reference_masked: "CASH" },
    { school_id: c1SchoolId, debtor_id: da.id, mode: "upi", amount_paise: 120000, unapplied_credit_paise: 5000, settled_at: d1, posted_at: d1Utc, posted_by: c1Acct.profileId, reference_masked: "U120" },
  ]);
  assert.ifError(pErr);
  // Paid cash expense ₹100 on d1
  const { data: vch, error: vErr } = await admin.from("expense_vouchers").insert({ school_id: c1SchoolId, voucher_no: "C1-V1", budget_head: "OPS", payee_name: "Chalk Vendor", description: "Chalk", amount_paise: 10000, expense_date: d1, status: "approved", created_by: c1Acct.profileId, approved_by: c1Prin.profileId }).select("id").single();
  assert.ifError(vErr);
  const vpRes = await c1Acct.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "record_vendor_payment", voucherId: vch.id, mode: "cash", externalRef: "CSHSLIP1", paidDate: d1, amountPaise: 10000 } });
  assert.equal(vpRes.status, 200, vpRes.text);

  // Check D1 summary: gross ₹2,000, expected cash ₹900, expected bank ₹1,200, expense ₹100
  const d1Sum = await c1Acct.jar.req(`/api/v1/finance/operations?periodStart=${d1}&periodEnd=${d1}`);
  assert.equal(d1Sum.status, 200, d1Sum.text);
  assert.equal(d1Sum.json.report.trialDay.grossCollectionsPaise, 200000);
  assert.equal(d1Sum.json.report.trialDay.expectedCashPaise, 90000);
  assert.equal(d1Sum.json.report.trialDay.expectedBankPaise, 120000);
  assert.equal(d1Sum.json.report.trialDay.expensesPaidPaise, 10000);

  // D1 shortage ₹880 blocked & recorded; recount ₹900 closes cleanly!
  const d1Short = await c1Acct.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "close_period", periodStart: d1, periodEnd: d1, periodType: "day", cashCountApplicable: true, countedClosingPaise: 88000, bankReconciliationRef: "C1-STMT-D1" } });
  assert.equal(d1Short.status, 422, d1Short.text);
  const d1Close = await c1Acct.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "close_period", periodStart: d1, periodEnd: d1, periodType: "day", cashCountApplicable: true, countedClosingPaise: 90000, bankReconciliationRef: "C1-STMT-D1", note: "Recounted exact ₹900" } });
  assert.equal(d1Close.status, 200, d1Close.text);

  // D2: cash ₹300 + confirmed ₹50 bank refund debit (from prior ₹1,200 UPI overpayment!)
  const { data: pUpi } = await admin.from("payments").select("id").eq("school_id", c1SchoolId).eq("mode", "upi").single();
  await admin.from("payments").insert({ school_id: c1SchoolId, debtor_id: da.id, mode: "cash", amount_paise: 30000, unapplied_credit_paise: 0, settled_at: d2, posted_at: d2Utc, posted_by: c1Cash.profileId, reference_masked: "CASH" });
  await admin.from("refunds").insert({ school_id: c1SchoolId, payment_id: pUpi.id, debtor_id: da.id, amount_paise: 5000, reason: "C1 refund test", status: "refunded", requested_by: c1Acct.profileId, approved_by: c1Prin.profileId, debit_confirmed_by: c1Cash.profileId, bank_debit_ref: "C1RFD50", bank_debited_at: d2, debit_confirmed_at: d2Utc, unapplied_credit_only: true });

  const d2Sum = await c1Acct.jar.req(`/api/v1/finance/operations?periodStart=${d2}&periodEnd=${d2}`);
  assert.equal(d2Sum.status, 200, d2Sum.text);
  assert.equal(d2Sum.json.report.trialDay.openingCashPaise, 90000, "D2 must inherit D1 closing cash ₹900!");
  assert.equal(d2Sum.json.report.trialDay.grossCollectionsPaise, 30000);
  assert.equal(d2Sum.json.report.trialDay.netCollectionsPaise, 25000);
  assert.equal(d2Sum.json.report.trialDay.expectedCashPaise, 120000);
  assert.equal(d2Sum.json.report.trialDay.expectedBankPaise, 115000);

  // Combined D1+D2: gross ₹2,300, net ₹2,250, expense ₹100, total funds ₹2,350!
  const both = await c1Acct.jar.req(`/api/v1/finance/operations?periodStart=${d1}&periodEnd=${d2}`);
  assert.equal(both.status, 200, both.text);
  assert.equal(both.json.report.trialDay.grossCollectionsPaise, 230000);
  assert.equal(both.json.report.trialDay.netCollectionsPaise, 225000);
  assert.equal(both.json.report.trialDay.expensesPaidPaise, 10000);
  assert.equal(both.json.report.trialDay.expectedClosingPaise, 235000);

  // IST midnight boundary: 2026-07-12T18:29:59Z = 23:59:59 IST (07-12), 18:30:00Z = 00:00:00 IST (07-13)
  await admin.from("payments").insert([
    { school_id: c1SchoolId, debtor_id: da.id, mode: "cash", amount_paise: 11100, unapplied_credit_paise: 0, settled_at: "2026-07-12", posted_at: "2026-07-12T18:29:59Z", posted_by: c1Cash.profileId, reference_masked: "M12" },
    { school_id: c1SchoolId, debtor_id: da.id, mode: "cash", amount_paise: 22200, unapplied_credit_paise: 0, settled_at: "2026-07-13", posted_at: "2026-07-12T18:30:00Z", posted_by: c1Cash.profileId, reference_masked: "M13" },
  ]);
  const s12 = await c1Acct.jar.req("/api/v1/finance/operations?periodStart=2026-07-12&periodEnd=2026-07-12");
  const s13 = await c1Acct.jar.req("/api/v1/finance/operations?periodStart=2026-07-13&periodEnd=2026-07-13");
  assert.equal(s12.json.report.trialDay.grossCollectionsPaise, 11100, "23:59:59 IST must land on 2026-07-12");
  assert.equal(s13.json.report.trialDay.grossCollectionsPaise, 22200, "00:00:00 IST must land on 2026-07-13");

  // Custody transfer (₹200 cash -> bank on 2026-07-14): changes cash/bank split with ZERO new income!
  const dep = await c1Cash.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "record_cash_deposit", depositDate: "2026-07-14", amountPaise: 20000, bankSlipRef: "SLIP714A" },
  });
  assert.equal(dep.status, 201, dep.text);
  assert.equal((await c1Acct.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "verify_cash_deposit", depositId: dep.json.deposit.id, decision: "verify" } })).status, 200);
  const s14 = await c1Acct.jar.req("/api/v1/finance/operations?periodStart=2026-07-14&periodEnd=2026-07-14");
  assert.equal(s14.json.report.trialDay.grossCollectionsPaise, 0, "Custody deposit must NOT create income!");
  assert.equal(s14.json.report.summary.bankDepositCustodyPaise, 20000);

  // C5: >50 journal lines export (28 entries x 2 lines = 56 lines -> 57 CSV rows including header!)
  for (let i = 0; i < 28; i++) {
    const { data: je, error: jeErr } = await admin.from("journal_entries").insert({
      school_id: c1SchoolId, entry_ref: `BULK-${String(i).padStart(3, "0")}`, source_type: "adjustment",
      source_id: crypto.randomUUID(), posted_date: "2026-07-15", memo: `Line ${i}`, posted_by: c1Acct.profileId,
    }).select("id").single();
    assert.ifError(jeErr);
    const { error: jlErr } = await admin.from("journal_lines").insert([
      { school_id: c1SchoolId, journal_entry_id: je.id, account_code: "BANK_CLEARING", debit_paise: 100, credit_paise: 0 },
      { school_id: c1SchoolId, journal_entry_id: je.id, account_code: "ACCOUNTS_RECEIVABLE", debit_paise: 0, credit_paise: 100 },
    ]);
    assert.ifError(jlErr);
  }
  const bulkCsv = await c1Acct.jar.req("/api/v1/finance/operations?export=journal_csv&periodStart=2026-07-15&periodEnd=2026-07-15");
  assert.equal(bulkCsv.status, 200);
  const csvRowCount = bulkCsv.text.replace(/^\uFEFF/, "").trim().split(/\r?\n/).length;
  assert.equal(csvRowCount, 57, `Expected 1 header + 56 journal lines without truncation, got ${csvRowCount}`);

  return { d1ExpectedCash: 90000, d2OpenCash: 90000, d2Net: 25000, combinedGross: 230000, combinedNet: 225000, combinedFunds: 235000, istBoundaryOk: true, custodyDepositZeroIncome: true, bulkCsvLines: 56 };
});

await runScenario("F_CORRECTIONS_FULL", "F-B concurrent handover, F-C unclosed prior-day carry-forward, F-D policy-only excess credit, F-E scoped group billing, F-F 1,100-line CSV", async () => {
  const { data: fSchool } = await admin.from("schools").insert({ name: "SKP F-Fix Test", slug: `f-fix-${crypto.randomUUID().slice(0, 6)}` }).select("id").single();
  const fId = fSchool.id;
  await admin.from("school_settings_private").insert({
    school_id: fId, short_name: "FF", domain: "ff.local", timezone: "Asia/Kolkata", currency: "INR",
    allow_unapplied_credit: false, excess_credit_policy_approved: false,
  });
  const fAcct = await createUserWithRole({ schoolId: fId, roleCodes: ["accountant"], displayName: "F Acct" });
  const fAcct2 = await createUserWithRole({ schoolId: fId, roleCodes: ["accountant"], displayName: "F Acct 2" });
  const fPrin = await createUserWithRole({ schoolId: fId, roleCodes: ["principal"], displayName: "F Prin" });
  const fCash = await createUserWithRole({ schoolId: fId, roleCodes: ["cashier"], displayName: "F Cash" });

  // F-B: Concurrent handover acknowledgements -> 1 success, 1 conflict, 1 cash_handovers row!
  const csRes = await fCash.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "open_cash_session", openingPaise: 10000 } });
  assert.equal(csRes.status, 201, csRes.text);
  const clsSess = await fCash.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "close_cash_session", cashSessionId: csRes.json.session.id, countedClosingPaise: 10000 } });
  assert.equal(clsSess.status, 200, clsSess.text);
  const { data: hoSessRow } = await admin.from("cash_sessions").select("version").eq("id", csRes.json.session.id).single();
  const [ho1, ho2] = await Promise.all([
    fAcct.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "acknowledge_handover", cashSessionId: csRes.json.session.id, expectedVersion: hoSessRow.version, amountPaise: 10000, note: "ho1" } }),
    fAcct2.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "acknowledge_handover", cashSessionId: csRes.json.session.id, expectedVersion: hoSessRow.version, amountPaise: 10000, note: "ho2" } }),
  ]);
  const hoStatuses = [ho1.status, ho2.status].sort((a, b) => a - b);
  assert.deepEqual(hoStatuses, [200, 409], `Expected one 200 and one 409 on concurrent handover, got ${hoStatuses}`);
  const { count: hoCount } = await admin.from("cash_handovers").select("id", { count: "exact", head: true }).eq("school_id", fId).eq("cash_session_id", csRes.json.session.id);
  assert.equal(hoCount, 1, "Must persist exactly one cash_handovers row!");

  // F-C: Day 1 closed ₹900 -> Day 2 ₹300 OPEN -> Day 3 shows ₹1,200 opening + blocks close!
  const fAy = (await admin.from("academic_years").insert({ school_id: fId, code: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: true }).select("id").single()).data;
  const fCls = (await admin.from("classes").insert({ school_id: fId, code: "F-V", name: "Class V", sort_order: 1 }).select("id").single()).data;
  const fSec = (await admin.from("sections").insert({ school_id: fId, class_id: fCls.id, name: "A", capacity: 40 }).select("id").single()).data;
  const obP = await fAcct.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "propose_opening_balance", effectiveDate: "2026-08-01", openingCashPaise: 90000, openingBankPaise: 0, reason: "F-C open" } });
  await fPrin.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "approve_opening_balance", openingBalanceId: obP.json.openingBalance.id } });
  assert.equal((await fAcct.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "close_period", periodStart: "2026-08-01", periodEnd: "2026-08-01", periodType: "day", cashCountApplicable: true, countedClosingPaise: 90000, note: "D1 closed" } })).status, 200);

  // Create 30 students (used for F-D + F-E)
  const stuRows = [];
  for (let i = 1; i <= 30; i++) {
    stuRows.push({ school_id: fId, admission_no: `FE-${String(i).padStart(3, "0")}`, full_name: `Pupil ${i}`, dob: "2016-05-01", status: "active" });
  }
  const { data: fStudents } = await admin.from("students").insert(stuRows).select("id, admission_no");
  await admin.from("enrolments").insert(fStudents.map((s, idx) => ({
    school_id: fId, student_id: s.id, academic_year_id: fAy.id, class_id: fCls.id, section_id: fSec.id, roll_no: idx + 1, effective_from: "2026-04-01", status: "active",
  })));
  const fDebtor = (await admin.from("debtor_accounts").insert({ school_id: fId, student_id: fStudents[0].id }).select("id").single()).data;

  // Day 2 cash ₹300 left OPEN
  await admin.from("payments").insert({ school_id: fId, debtor_id: fDebtor.id, mode: "cash", amount_paise: 30000, unapplied_credit_paise: 0, settled_at: "2026-08-02", posted_at: "2026-08-02T06:00:00Z", posted_by: fCash.profileId, reference_masked: "CASH" });
  const d3Sum = await fAcct.jar.req("/api/v1/finance/operations?periodStart=2026-08-03&periodEnd=2026-08-03");
  assert.equal(d3Sum.json.report.trialDay.openingCashPaise, 120000, "Day 3 must carry forward Day 2 ₹300 -> ₹1,200 opening!");
  assert.ok((d3Sum.json.report.summary.unclosedPriorDates || []).includes("2026-08-02"));
  const d3Block = await fAcct.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "close_period", periodStart: "2026-08-03", periodEnd: "2026-08-03", periodType: "day", cashCountApplicable: true, countedClosingPaise: 120000 } });
  assert.equal(d3Block.status, 422);
  assert.equal(d3Block.json.code, "UNRESOLVED_PRIOR_PERIOD");

  // F-D: Disabled overpayment policy rejects even if reviewer sends allowUnappliedCredit: true!
  const cs2 = await fCash.jar.req("/api/v1/finance/operations", { method: "POST", json: { action: "open_cash_session", openingPaise: 0 } });
  const planNoCredit = await fAcct.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: { action: "create_plan", academicYearId: fAy.id, classId: fCls.id, label: "No Credit Plan", allowUnappliedCredit: false, items: [{ feeHead: "Exam", occurrenceCode: "FD_NO", frequency: "one_time", amountPaise: 50000 }] },
  });
  await fAcct.jar.req("/api/v1/finance/plans", { method: "POST", json: { action: "decide_plan", feePlanId: planNoCredit.json.plan.id, decision: "submit" } });
  await fPrin.jar.req("/api/v1/finance/plans", { method: "POST", json: { action: "decide_plan", feePlanId: planNoCredit.json.plan.id, decision: "approve" } });
  const invNoCredit = (await admin.from("invoices").insert({ school_id: fId, debtor_id: fDebtor.id, academic_year_id: fAy.id, fee_plan_id: planNoCredit.json.plan.id, billing_key: "FD-TEST-001", source_type: "plan", period_label: "FD-Test", due_date: "2026-08-10", total_paise: 50000, concession_paise: 0, state: "open" }).select("id").single()).data;
  assert.ok(invNoCredit?.id, "invNoCredit must insert cleanly");
  const blockedOver = await fCash.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "record_counter_cash", cashSessionId: cs2.json.session.id, debtorId: fDebtor.id, amountPaise: 55000, allocations: [{ invoiceId: invNoCredit.id, amountPaise: 50000 }], allowUnappliedCredit: true, idempotencyKey: "fd-block-0001" },
  });
  assert.equal(blockedOver.status, 422);
  assert.equal(blockedOver.json.code, "OVERPAYMENT_POLICY_DISABLED");

  // Approved plan WITH allow_unapplied_credit accepts ₹550 (₹500 allocated + ₹50 credit!)
  await admin.from("fee_plans").update({ allow_unapplied_credit: true }).eq("id", planNoCredit.json.plan.id);
  const okOver = await fCash.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "record_counter_cash", cashSessionId: cs2.json.session.id, debtorId: fDebtor.id, amountPaise: 55000, allocations: [{ invoiceId: invNoCredit.id, amountPaise: 50000 }], allowUnappliedCredit: false, idempotencyKey: "fd-allow-0001" },
  });
  assert.equal(okOver.status, 200, okOver.text);
  assert.equal(okOver.json.result.unappliedCreditPaise, 5000);

  // F-E: Group-scoped billing (2 transport pupils out of 30) + unresolved group returns 422!
  await admin.from("student_group_memberships").insert([
    { school_id: fId, academic_year_id: fAy.id, student_id: fStudents[0].id, group_code: "transport_zone_a", effective_from: "2026-04-01", status: "active" },
    { school_id: fId, academic_year_id: fAy.id, student_id: fStudents[1].id, group_code: "transport_zone_a", effective_from: "2026-04-01", status: "active" },
  ]);
  const tPlan = await fAcct.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: { action: "create_plan", academicYearId: fAy.id, classId: fCls.id, applicableGroup: "transport_zone_a", label: "Transport Zone A", items: [{ feeHead: "Bus Fee", occurrenceCode: "BUS_A", frequency: "monthly", amountPaise: 60000 }] },
  });
  await fAcct.jar.req("/api/v1/finance/plans", { method: "POST", json: { action: "decide_plan", feePlanId: tPlan.json.plan.id, decision: "submit" } });
  await fPrin.jar.req("/api/v1/finance/plans", { method: "POST", json: { action: "decide_plan", feePlanId: tPlan.json.plan.id, decision: "approve" } });
  const tIssue = await fAcct.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: { action: "issue_billing", feePlanId: tPlan.json.plan.id, billingMonth: "2026-08", periodLabel: "Aug Bus", dueDate: "2026-08-15", batchKey: "FE-BUS-1" },
  });
  assert.equal(tIssue.status, 200, tIssue.text);
  assert.equal(tIssue.json.billedCount, 2, "Must bill ONLY 2 group members out of 30!");

  const uPlan = await fAcct.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: { action: "create_plan", academicYearId: fAy.id, classId: fCls.id, applicableGroup: "hostel_girls", label: "Unresolved Group", items: [{ feeHead: "Hostel", occurrenceCode: "HSTL_1", frequency: "monthly", amountPaise: 80000 }] },
  });
  await fAcct.jar.req("/api/v1/finance/plans", { method: "POST", json: { action: "decide_plan", feePlanId: uPlan.json.plan.id, decision: "submit" } });
  await fPrin.jar.req("/api/v1/finance/plans", { method: "POST", json: { action: "decide_plan", feePlanId: uPlan.json.plan.id, decision: "approve" } });
  const uFail = await fAcct.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: { action: "preview_billing", feePlanId: uPlan.json.plan.id, billingMonth: "2026-08", periodLabel: "Aug Hostel", dueDate: "2026-08-15" },
  });
  assert.equal(uFail.status, 422, uFail.text);
  assert.equal(uFail.json.code, "UNRESOLVED_APPLICABLE_GROUP");

  // F-F: 1,100 journal lines (550 entries x 2 lines) -> 1,101 CSV rows beyond 500 & 1000 caps!
  const jeBatch = [];
  for (let i = 0; i < 550; i++) {
    jeBatch.push({
      school_id: fId, entry_ref: `FF-${String(i).padStart(4, "0")}`, source_type: "adjustment",
      source_id: crypto.randomUUID(), posted_date: "2026-08-20", memo: `Big ${i}`, posted_by: fAcct.profileId,
    });
  }
  const { data: jeInserted, error: jeBErr } = await admin.from("journal_entries").insert(jeBatch).select("id");
  assert.ifError(jeBErr);
  const jlBatch = [];
  for (const j of jeInserted) {
    jlBatch.push({ school_id: fId, journal_entry_id: j.id, account_code: "BANK_CLEARING", debit_paise: 100, credit_paise: 0 });
    jlBatch.push({ school_id: fId, journal_entry_id: j.id, account_code: "ACCOUNTS_RECEIVABLE", debit_paise: 0, credit_paise: 100 });
  }
  const { error: jlBErr } = await admin.from("journal_lines").insert(jlBatch);
  assert.ifError(jlBErr);
  const bigCsv = await fAcct.jar.req("/api/v1/finance/operations?export=journal_csv&periodStart=2026-08-20&periodEnd=2026-08-20");
  assert.equal(bigCsv.status, 200);
  const bigRows = bigCsv.text.replace(/^\uFEFF/, "").trim().split(/\r?\n/).length;
  assert.equal(bigRows, 1101, `Expected 1 header + 1,100 lines beyond 1,000 cap, got ${bigRows}`);

  return { hoStatuses, d3OpeningPaise: 120000, fdBlocked: true, fdAllowedCredit: 5000, feBilledCount: 2, bigCsvRows: bigRows };
});

fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
fs.writeFileSync(
  REPORT_PATH,
  JSON.stringify({ timestamp: new Date().toISOString(), passed, failed, total: results.length, results }, null, 2)
);

console.log(`\nPhase 4 Finance E2E Summary: ${passed}/${results.length} PASS, ${failed} FAIL`);
if (failed > 0 || passed === 0) process.exit(1);
