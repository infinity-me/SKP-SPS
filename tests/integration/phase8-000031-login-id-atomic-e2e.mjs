#!/usr/bin/env node
/**
 * Migration A (000031) Atomic Login-ID Integrity, Epoch Revocation & Audit E2E
 * (`tests/integration/phase8-000031-login-id-atomic-e2e.mjs`).
 *
 * Strictly loopback-only! Covers every row of Section 4's verification matrix:
 *   A01: Assign, suspend, reactivate & issue -> exactly one durable audit row per action
 *   A02: Deliberate audit insert failure rolls back the entire DB mutation (zero partial commit)
 *   A03: Old code -> suspend -> reactivate -> retry old code stays INVALID; fresh code works once
 *   A04: Ambiguous NULL-epoch pre-000031 recovery token rejected; leading zeros/hyphens preserved
 *   A05: Concurrent issue / redeem / suspend race -> zero double redemption, zero surviving code
 *   A06: Wrong school/branch, expired membership, mismatched linked source, admin profile, AAL1/role denied
 *   A07: Active web/Bearer teacher_id denied immediately on suspend (even refreshed JWT); dual-role guardian_email preserved; reactivation does not revive old session
 *   A08: Legacy un-audited 000030 RPCs fail closed with DEPRECATED_USE_ATOMIC_RPC & zero client grants
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createClient } from "../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

const SB_URL = process.env.LOCAL_SUPABASE_URL || "";
const SB_ANON = process.env.LOCAL_SUPABASE_ANON_KEY || "";
const SB_SR = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || "";
const DB_URL = process.env.LOCAL_DB_URL || "";
const APP_URL = (process.env.LOCAL_APP_URL || "http://127.0.0.1:3000").replace(/\/$/, "");

function isLoopback(u) {
  try {
    const h = new URL(u).hostname;
    return h === "127.0.0.1" || h === "localhost" || h === "::1";
  } catch {
    return false;
  }
}

if (!SB_URL || !SB_ANON || !SB_SR || !DB_URL || !isLoopback(SB_URL) || !isLoopback(APP_URL)) {
  console.error("SAFETY_ABORT: Requires loopback Supabase env vars, LOCAL_DB_URL, and LOCAL_APP_URL.");
  process.exit(1);
}

const admin = createClient(SB_URL, SB_SR, { auth: { persistSession: false, autoRefreshToken: false } });
const stamp = crypto.randomBytes(4).toString("hex");
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const psql = (sql) => execFileSync("psql", [DB_URL, "--no-password", "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql], { encoding: "utf8" }).trim();

function base32Decode(str) {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = String(str).toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = "";
  for (const ch of clean) bits += alpha.indexOf(ch).toString(2).padStart(5, "0");
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
function totp(secret) {
  const key = base32Decode(secret);
  const c = Math.floor(Date.now() / 1000 / 30);
  const b = Buffer.alloc(8);
  b.writeUInt32BE(Math.floor(c / 0x100000000), 0);
  b.writeUInt32BE(c >>> 0, 4);
  const h = crypto.createHmac("sha1", key).update(b).digest();
  const o = h[h.length - 1] & 0x0f;
  return ((h.readUInt32BE(o) & 0x7fffffff) % 1000000).toString().padStart(6, "0");
}
const waitNextWindow = () => new Promise((r) => setTimeout(r, (30 - (Math.floor(Date.now() / 1000) % 30) + 1) * 1000));

const createdUsers = [];
let schoolBId = null;
const results = [];
const pass = (id, detail = "") => {
  results.push({ id, detail });
  console.log(`PASS | ${id}${detail ? ` | ${detail}` : ""}`);
};

async function makeUser(schoolId, roleCodes, opts = {}) {
  const email = `m31-${roleCodes.join("-")}-${crypto.randomBytes(3).toString("hex")}@local.test`;
  const password = opts.password || `M31!${stamp}Pass99aA`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(ue);
  createdUsers.push(u.user.id);
  const { data: prof, error: pe } = await admin
    .from("profiles")
    .insert({ auth_user_id: u.user.id, display_name: `M31 ${roleCodes[0]}`, status: "active" })
    .select("id")
    .single();
  assert.ifError(pe);
  for (const rc of roleCodes) {
    const { data: r, error: re } = await admin.from("roles").select("id").eq("code", rc).single();
    assert.ifError(re);
    const { error: me } = await admin.from("memberships").insert({
      school_id: schoolId,
      profile_id: prof.id,
      role_id: r.id,
      status: "active",
      valid_from: opts.validFrom || "2025-01-01",
      valid_to: opts.validTo || null,
    });
    assert.ifError(me);
  }
  let totpSecret = null;
  if (opts.mfa) {
    const cli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: se } = await cli.auth.signInWithPassword({ email, password });
    assert.ifError(se);
    const { data: en, error: ene } = await cli.auth.mfa.enroll({ factorType: "totp", friendlyName: `m31-${stamp}` });
    assert.ifError(ene);
    totpSecret = en.totp.secret;
    const { data: ch } = await cli.auth.mfa.challenge({ factorId: en.id });
    let { error: ve } = await cli.auth.mfa.verify({ factorId: en.id, challengeId: ch.id, code: totp(totpSecret) });
    if (ve) {
      await waitNextWindow();
      const { data: ch2 } = await cli.auth.mfa.challenge({ factorId: en.id });
      ({ error: ve } = await cli.auth.mfa.verify({ factorId: en.id, challengeId: ch2.id, code: totp(totpSecret) }));
    }
    assert.ifError(ve);
  }
  return { userId: u.user.id, profileId: prof.id, email, password, totpSecret };
}

async function signInAdminBearer(acc, upgradeAal2 = true) {
  const cli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: si, error: se } = await cli.auth.signInWithPassword({ email: acc.email, password: acc.password });
  assert.ifError(se);
  let tok = si.session.access_token;
  if (upgradeAal2 && acc.totpSecret) {
    const { data: fl } = await cli.auth.mfa.listFactors();
    const fid = fl.totp[0].id;
    const { data: ch } = await cli.auth.mfa.challenge({ factorId: fid });
    let { data: v, error: ve } = await cli.auth.mfa.verify({ factorId: fid, challengeId: ch.id, code: totp(acc.totpSecret) });
    if (ve) {
      await waitNextWindow();
      const { data: ch2 } = await cli.auth.mfa.challenge({ factorId: fid });
      ({ data: v, error: ve } = await cli.auth.mfa.verify({ factorId: fid, challengeId: ch2.id, code: totp(acc.totpSecret) }));
    }
    assert.ifError(ve);
    tok = v.access_token;
  }
  const sid = JSON.parse(Buffer.from(tok.split(".")[1], "base64url").toString("utf8")).session_id;
  await admin.rpc("p8_record_session_entry", { p_session_id: sid, p_auth_user_id: acc.userId, p_school_id: schoolAId, p_entry_mode: "admin_email" });
  return tok;
}

let schoolAId = null;
try {
  const { data: sch } = await admin.from("schools").select("id").limit(1).single();
  schoolAId = sch.id;
  const { data: schB, error: sbErr } = await admin.from("schools").insert({ slug: `m31-b-${stamp}`, name: `M31 School B ${stamp}`, timezone: "Asia/Kolkata" }).select("id").single();
  assert.ifError(sbErr);
  schoolBId = schB.id;

  const [adm, dualEmp, assignTarget, student, expiredStaff] = await Promise.all([
    makeUser(schoolAId, ["admin"], { mfa: true }),
    makeUser(schoolAId, ["teacher", "guardian"]),
    makeUser(schoolAId, ["teacher"]),
    makeUser(schoolAId, ["student"]),
    makeUser(schoolAId, ["teacher"], { validFrom: "2024-01-01", validTo: "2024-12-31" }),
  ]);
  const admTok = await signInAdminBearer(adm, true);
  const aal1Tok = await signInAdminBearer(adm, false);

  const staffId = `TH-00${stamp.slice(0, 2)}`;
  const stuId = `000${stamp.slice(0, 3)}`;

  const callAdmin = async (body, tok = admTok) => {
    const r = await fetch(`${APP_URL}/api/v1/admin/login-identifiers`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}` },
      body: JSON.stringify(body),
    });
    return { status: r.status, json: await r.json() };
  };

  // A01 + leading zeros/hyphens
  const asgStaff = await callAdmin({ action: "assign", profileId: dualEmp.profileId, category: "staff", identifier: staffId, sourceKind: "manual_school_id" });
  assert.equal(asgStaff.status, 201, JSON.stringify(asgStaff));
  assert.equal(asgStaff.json.auditRecorded, true);
  assert.equal(asgStaff.json.item.identifier_raw, staffId);
  const staffLiId = asgStaff.json.item.id;

  const asgStu = await callAdmin({ action: "assign", profileId: student.profileId, category: "student", identifier: stuId, sourceKind: "manual_school_id" });
  assert.equal(asgStu.status, 201, JSON.stringify(asgStu));
  assert.equal(asgStu.json.item.identifier_raw, stuId);

  const issOld = await callAdmin({ action: "issue_recovery_token", identifierId: staffLiId, expiresInHours: 12 });
  assert.equal(issOld.status, 201);
  const oldCode = issOld.json.recoveryToken;

  const rev1 = await callAdmin({ action: "revoke", identifierId: staffLiId, reason: "Suspension audit test" });
  assert.equal(rev1.status, 200);
  assert.equal(rev1.json.item.recovery_epoch, 2);
  assert.equal(rev1.json.recoveryTokensRevoked, 1);

  const react1 = await callAdmin({ action: "reactivate", identifierId: staffLiId, reason: "Verified return to duty" });
  assert.equal(react1.status, 200);
  assert.equal(react1.json.item.recovery_epoch, 2, "Reactivation must NEVER reset recovery_epoch!");

  const auditCnt = Number(psql(`SELECT count(*) FROM app_private.audit_events WHERE entity_id = '${staffLiId}' AND action IN ('auth.login_id_assigned','auth.recovery_token_issued','auth.login_id_revoked','auth.login_id_reactivated');`));
  assert.equal(auditCnt, 4, `Expected exactly 4 durable audit rows, got ${auditCnt}`);
  pass("A01 assign/issue/suspend/reactivate durable audit & leading zeros", `auditRows=${auditCnt}, ids=${staffId}/${stuId}`);

  // A03: old pre-suspension recovery code stays invalid AFTER reactivation; fresh code works once
  const newPw = `M31!New${stamp}99xY`;
  const retryOld = await fetch(`${APP_URL}/api/v1/auth/school-id-recover`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: APP_URL },
    body: JSON.stringify({ category: "staff", identifier: staffId, recoveryToken: oldCode, newPassword: newPw }),
  });
  assert.equal(retryOld.status, 401, `Pre-suspension code unexpectedly succeeded: ${retryOld.status}`);

  const issFresh = await callAdmin({ action: "issue_recovery_token", identifierId: staffLiId, expiresInHours: 12 });
  assert.equal(issFresh.status, 201);
  const freshCode = issFresh.json.recoveryToken;
  const okRec = await fetch(`${APP_URL}/api/v1/auth/school-id-recover`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: APP_URL },
    body: JSON.stringify({ category: "staff", identifier: staffId, recoveryToken: freshCode, newPassword: newPw }),
  });
  assert.equal(okRec.status, 200);
  const dupRec = await fetch(`${APP_URL}/api/v1/auth/school-id-recover`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: APP_URL },
    body: JSON.stringify({ category: "staff", identifier: staffId, recoveryToken: freshCode, newPassword: `${newPw}Z` }),
  });
  assert.equal(dupRec.status, 401, "Consumed code must fail second time!");
  dualEmp.password = newPw;
  pass("A03 pre-suspension code permanently dead after reactivate; fresh code single-use", "epoch=2");

  // A04: ambiguous NULL-epoch pre-000031 recovery token rejected
  const nullTok = crypto.randomBytes(24).toString("hex");
  psql(`INSERT INTO app_private.id_recovery_tokens (school_id, login_identifier_id, profile_id, token_hash, issued_by, expires_at, login_identifier_epoch) VALUES ('${schoolAId}', '${staffLiId}', '${dualEmp.profileId}', '${sha256(nullTok)}', '${adm.profileId}', now() + interval '1 day', NULL);`);
  const nullRes = await fetch(`${APP_URL}/api/v1/auth/school-id-recover`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: APP_URL },
    body: JSON.stringify({ category: "staff", identifier: staffId, recoveryToken: nullTok, newPassword: `${newPw}Q` }),
  });
  assert.equal(nullRes.status, 401, "NULL-epoch pre-000031 token must be rejected!");
  pass("A04 NULL-epoch pre-000031 recovery token rejected", "401 INVALID_RECOVERY_TOKEN");

  // A02: deliberately failed audit insert rolls back ENTIRE DB mutation
  psql(`
    CREATE OR REPLACE FUNCTION app_private.sim_fail_audit_000031() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.request_id = 'SIM_AUDIT_FAIL_000031' THEN
        RAISE EXCEPTION 'SIMULATED_AUDIT_FAILURE';
      END IF;
      RETURN NEW;
    END $$;
    DROP TRIGGER IF EXISTS trg_sim_fail_audit_000031 ON app_private.audit_events;
    CREATE TRIGGER trg_sim_fail_audit_000031 BEFORE INSERT ON app_private.audit_events FOR EACH ROW EXECUTE FUNCTION app_private.sim_fail_audit_000031();
  `);
  try {
    const failRev = await admin.rpc("p8_revoke_login_id_atomic", {
      p_school_id: schoolAId,
      p_actor_profile_id: adm.profileId,
      p_identifier_id: staffLiId,
      p_reason: "Must rollback on audit failure",
      p_request_id: "SIM_AUDIT_FAIL_000031",
    });
    assert.ok(failRev.error && /SIMULATED_AUDIT_FAILURE/.test(failRev.error.message), `Expected revoke RPC to fail at audit trigger, got error=${failRev.error?.message} data=${JSON.stringify(failRev.data)}`);
    const statusAfter = psql(`SELECT status || ':' || recovery_epoch FROM public.login_identifiers WHERE id = '${staffLiId}';`);
    assert.equal(statusAfter, "active:2", `DB mutation was NOT rolled back: ${statusAfter}`);

    const failAsg = await admin.rpc("p8_assign_login_id_atomic", {
      p_school_id: schoolAId,
      p_actor_profile_id: adm.profileId,
      p_profile_id: assignTarget.profileId,
      p_category: "staff",
      p_identifier_raw: `FAIL-${stamp}`,
      p_source_kind: "manual_school_id",
      p_source_record_id: null,
      p_branch_id: null,
      p_has_personal_email: false,
      p_notes: null,
      p_request_id: "SIM_AUDIT_FAIL_000031",
    });
    assert.ok(failAsg.error && /SIMULATED_AUDIT_FAILURE/.test(failAsg.error.message), `Expected assign RPC to fail at audit trigger, got error=${failAsg.error?.message} data=${JSON.stringify(failAsg.data)}`);
    const ghostCnt = Number(psql(`SELECT count(*) FROM public.login_identifiers WHERE identifier_raw = 'FAIL-${stamp}';`));
    assert.equal(ghostCnt, 0, "Assign mutation leaked despite audit failure!");
  } finally {
    psql(`DROP TRIGGER IF EXISTS trg_sim_fail_audit_000031 ON app_private.audit_events; DROP FUNCTION IF EXISTS app_private.sim_fail_audit_000031();`);
  }
  pass("A02 deliberate audit insert failure rolls back mutations", "revoke & assign left zero partial writes");

  // A07: Active dual-role Bearer sessions (teacher_id + guardian_email); suspend teacher_id ONLY!
  const teacherSignIn = await fetch(`${APP_URL}/api/v1/auth/school-id-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ category: "staff", identifier: staffId, password: dualEmp.password, transport: "bearer" }),
  });
  assert.equal(teacherSignIn.status, 200);
  const teacherJson = await teacherSignIn.json();
  const teacherTok = teacherJson.session.accessToken;
  const teacherRefresh = teacherJson.session.refreshToken;

  const gCli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: gSi, error: gErr } = await gCli.auth.signInWithPassword({ email: dualEmp.email, password: dualEmp.password });
  assert.ifError(gErr);
  const guardianTok = gSi.session.access_token;
  const gSid = JSON.parse(Buffer.from(guardianTok.split(".")[1], "base64url").toString("utf8")).session_id;
  await admin.rpc("p8_record_session_entry", { p_session_id: gSid, p_auth_user_id: dualEmp.userId, p_school_id: schoolAId, p_entry_mode: "guardian_email" });

  // Before suspend: BOTH teacher_id and guardian_email work
  assert.equal((await fetch(`${APP_URL}/api/v1/me`, { headers: { Authorization: `Bearer ${teacherTok}` } })).status, 200);
  assert.equal((await fetch(`${APP_URL}/api/v1/me`, { headers: { Authorization: `Bearer ${guardianTok}` } })).status, 200);

  // Suspend staff ID while both sessions live
  const revLive = await callAdmin({ action: "revoke", identifierId: staffLiId, reason: "Employee exit check" });
  assert.equal(revLive.status, 200);

  // teacher_id session AND its refreshed token MUST lose teacher access immediately (activeRoles excludes teacher / entry mode invalid)!
  const meAfterT = await fetch(`${APP_URL}/api/v1/me`, { headers: { Authorization: `Bearer ${teacherTok}` } });
  const meAfterTJson = await meAfterT.json();
  assert.equal((meAfterTJson.activeRoles || []).includes("teacher"), false, `Suspended teacher_id JWT kept teacher role: ${JSON.stringify(meAfterTJson)}`);

  const rfCli = createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: rfData } = await rfCli.auth.refreshSession({ refresh_token: teacherRefresh });
  if (rfData?.session?.access_token) {
    const meRf = await (await fetch(`${APP_URL}/api/v1/me`, { headers: { Authorization: `Bearer ${rfData.session.access_token}` } })).json();
    assert.equal((meRf.activeRoles || []).includes("teacher"), false, "Refreshed suspended teacher_id JWT revived teacher role!");
  }

  // Dual-role guardian_email session MUST STAY ALIVE with guardian role!
  const meAfterG = await fetch(`${APP_URL}/api/v1/me`, { headers: { Authorization: `Bearer ${guardianTok}` } });
  assert.equal(meAfterG.status, 200);
  const meAfterGJson = await meAfterG.json();
  assert.ok((meAfterGJson.activeRoles || []).includes("guardian"), "Dual-role employee lost legitimate guardian_email access on staff ID suspend!");

  // Reactivate staff ID -> old suspended teacher_id session STILL must NOT revive!
  assert.equal((await callAdmin({ action: "reactivate", identifierId: staffLiId, reason: "Rehire test" })).status, 200);
  const meRevive = await (await fetch(`${APP_URL}/api/v1/me`, { headers: { Authorization: `Bearer ${teacherTok}` } })).json();
  assert.equal((meRevive.activeRoles || []).includes("teacher"), false, "Reactivation revived old suspended teacher_id session!");
  pass("A07 dual-role suspend/refresh/reactivate session isolation", "teacher_id stripped (incl. refresh & post-reactivate), guardian_email preserved");

  // A05: Concurrent issue + redeem + redeem + suspend race
  const issRace = await callAdmin({ action: "issue_recovery_token", identifierId: staffLiId, expiresInHours: 12 });
  assert.equal(issRace.status, 201);
  const raceCode = issRace.json.recoveryToken;
  const raceRes = await Promise.all([
    fetch(`${APP_URL}/api/v1/auth/school-id-recover`, { method: "POST", headers: { "Content-Type": "application/json", Origin: APP_URL }, body: JSON.stringify({ category: "staff", identifier: staffId, recoveryToken: raceCode, newPassword: `${newPw}R1` }) }),
    fetch(`${APP_URL}/api/v1/auth/school-id-recover`, { method: "POST", headers: { "Content-Type": "application/json", Origin: APP_URL }, body: JSON.stringify({ category: "staff", identifier: staffId, recoveryToken: raceCode, newPassword: `${newPw}R2` }) }),
    callAdmin({ action: "issue_recovery_token", identifierId: staffLiId, expiresInHours: 12 }),
    callAdmin({ action: "revoke", identifierId: staffLiId, reason: "Concurrent suspend race" }),
  ]);
  const recOkCount = [raceRes[0].status, raceRes[1].status].filter((s) => s === 200).length;
  assert.ok(recOkCount <= 1, `Double redemption occurred! statuses=${raceRes[0].status},${raceRes[1].status}`);
  assert.equal(raceRes[3].status, 200, `Concurrent suspend should succeed: ${JSON.stringify(raceRes[3])}`);
  const finalTokState = psql(`SELECT COALESCE(revoked_at::text,'') || '|' || COALESCE(used_at::text,'') FROM app_private.id_recovery_tokens WHERE token_hash = '${sha256(raceCode)}';`);
  assert.notEqual(finalTokState, "|", "Token survived concurrent suspend un-revoked and un-used!");
  const raceIssuedCode = raceRes[2].status === 201 ? raceRes[2].json.recoveryToken : null;
  if (raceIssuedCode) {
    // If concurrent issue ran before suspend, suspend MUST have invalidated it!
    const retryRaceIssued = await fetch(`${APP_URL}/api/v1/auth/school-id-recover`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: APP_URL },
      body: JSON.stringify({ category: "staff", identifier: staffId, recoveryToken: raceIssuedCode, newPassword: `${newPw}R3` }),
    });
    assert.equal(retryRaceIssued.status, 401, "Concurrently issued recovery code survived suspend!");
  }
  const survivingUsable = Number(psql(`SELECT count(*) FROM app_private.id_recovery_tokens WHERE login_identifier_id = '${staffLiId}' AND used_at IS NULL AND revoked_at IS NULL;`));
  assert.equal(survivingUsable, 0, `Expected 0 usable recovery tokens after suspend, found ${survivingUsable}`);
  pass("A05 concurrent issue/redeem/redeem/suspend race", `recOk=${recOkCount} (<=1), issueStatus=${raceRes[2].status}, surviving=0`);

  // A06: Wrong school/branch, mismatched linked source, expired membership, admin profile, AAL1 denied
  assert.equal((await callAdmin({ action: "assign", profileId: adm.profileId, category: "staff", identifier: `ADM-${stamp}`, sourceKind: "manual_school_id" })).status, 403);
  assert.equal((await callAdmin({ action: "assign", profileId: expiredStaff.profileId, category: "staff", identifier: `EXP-${stamp}`, sourceKind: "manual_school_id" })).status, 422);
  assert.equal((await callAdmin({ action: "assign", profileId: student.profileId, category: "student", identifier: `BR-${stamp}`, sourceKind: "manual_school_id", branchId: crypto.randomUUID() })).status, 422);
  assert.equal((await callAdmin({ action: "assign", profileId: student.profileId, category: "student", identifier: `SRC-${stamp}`, sourceKind: "student_admission_no", sourceRecordId: crypto.randomUUID() })).status, 422);
  assert.equal((await callAdmin({ action: "assign", profileId: student.profileId, category: "student", identifier: `X-${stamp}`, sourceKind: "manual_school_id" }, aal1Tok)).status, 403);
  const wrongSchool = await admin.rpc("p8_revoke_login_id_atomic", { p_school_id: schoolBId, p_actor_profile_id: adm.profileId, p_identifier_id: staffLiId, p_reason: "Cross school probe", p_request_id: "cross" });
  assert.equal(wrongSchool.data?.ok, false);
  assert.equal(wrongSchool.data?.code, "NOT_FOUND");
  pass("A06 admin/expired/branch/source/aal1/cross-school rejected", "zero unauthorized writes");

  // A08: Deprecated 000030 un-audited helpers fail closed + zero client execute grants
  const depIss = await admin.rpc("p8_issue_id_recovery_token", { p_school_id: schoolAId, p_login_identifier_id: staffLiId, p_profile_id: dualEmp.profileId, p_token_hash: sha256("x"), p_issued_by: adm.profileId, p_expires_at: new Date(Date.now() + 60000).toISOString() });
  assert.ok(depIss.error && /DEPRECATED_USE_ATOMIC_RPC/.test(depIss.error.message), `Expected DEPRECATED_USE_ATOMIC_RPC, got ${depIss.error?.message}`);
  const depUse = await admin.rpc("p8_mark_id_recovery_token_used", { p_token_id: crypto.randomUUID() });
  assert.ok(depUse.error && /DEPRECATED_USE_ATOMIC_RPC/.test(depUse.error.message), `Expected DEPRECATED_USE_ATOMIC_RPC, got ${depUse.error?.message}`);
  const rpcAudit = psql(`SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'p8_%' AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'));`);
  assert.equal(rpcAudit, "0");
  pass("A08 deprecated 000030 RPCs locked & zero client grants", "anon/auth p8_* EXECUTE=0");

  console.log(`PHASE8_000031_ATOMIC_PASS: ${results.length}/${results.length}`);
} finally {
  for (const uid of createdUsers) {
    try { await admin.auth.admin.deleteUser(uid); } catch { /* ignore */ }
  }
  if (schoolBId) {
    try { await admin.from("schools").delete().eq("id", schoolBId); } catch { /* ignore */ }
  }
}
