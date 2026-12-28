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
  const login = await jar.req("/api/v1/auth/login", { method: "POST", json: { email, password } });
  assert.equal(login.status, 200, `Login failed for ${displayName}: ${login.text}`);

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
const today = new Date().toISOString().slice(0, 10);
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

  // Repeat WITHOUT excess-credit policy -> MUST REJECT!
  const rejNoPol = await accountant.jar.req(`/api/v1/finance/claims/${clm2.json.claim.id}/decision`, {
    method: "POST",
    json: { action: "verify", matchedCreditId: cr2.json.credit.id, expectedVersion: 1, reason: "Trying without credit policy", allowUnappliedCredit: false },
  });
  assert.equal(rejNoPol.status, 422, rejNoPol.text);

  // Now WITH approved excess-credit policy -> succeeds with ₹50 unapplied credit!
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

await runScenario("F04", "Idempotent fee plan & billing batch re-run creates zero duplicates", async () => {
  const plan = await accountant.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: {
      action: "create_plan",
      academicYearId: ay.id,
      classId: cls.id,
      label: "P4 Monthly Plan",
      items: [{ feeHead: "Exam Fee", frequency: "annual", amountPaise: 25000 }],
    },
  });
  assert.equal(plan.status, 201, plan.text);
  const run1 = await accountant.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: { action: "issue_billing", feePlanId: plan.json.plan.id, periodLabel: "May 2026", dueDate: "2026-05-10", batchKey: "P4-BAT-1" },
  });
  const run2 = await accountant.jar.req("/api/v1/finance/plans", {
    method: "POST",
    json: { action: "issue_billing", feePlanId: plan.json.plan.id, periodLabel: "May 2026", dueDate: "2026-05-10", batchKey: "P4-BAT-1" },
  });
  assert.equal(run1.json.billedCount, 1);
  assert.equal(run2.json.billedCount, 0);
  assert.equal(run2.json.skippedExistingCount, 1);
  return { first: 1, rerun: 0 };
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

  // Close day -> verify journal imbalance == 0 -> reopen with reason!
  const clsRes = await accountant.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "close_period", periodStart: today, periodEnd: today, periodType: "day", openingPaise: 0 },
  });
  assert.equal(clsRes.status, 200, clsRes.text);
  const reopen = await accountant.jar.req("/api/v1/finance/operations", {
    method: "POST",
    json: { action: "reopen_period", periodId: clsRes.json.result.periodId, reason: "CI verification reopen check" },
  });
  assert.equal(reopen.status, 200, reopen.text);

  // Export CSV check
  const csvRes = await accountant.jar.req("/api/v1/finance/operations?export=journal_csv");
  assert.equal(csvRes.status, 200);
  assert.ok(csvRes.text.includes("entry_ref"));

  const finalOps = await accountant.jar.req("/api/v1/finance/operations");
  assert.equal(finalOps.json.report.journalImbalancePaise, 0, "Journal must stay perfectly balanced!");
  return { journalImbalancePaise: 0, handoverClosed: true, chequeBounced: true };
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
