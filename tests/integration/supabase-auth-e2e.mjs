#!/usr/bin/env node
/**
 * Local-ONLY Authenticated Integration Test Suite — SKP School OS 2.0 (Phase 1 Final)
 *
 * SAFETY GUARD: Refuses ANY remote/non-loopback URL!
 * CI CONTRACT: When `REQUIRE_LIVE_SUPABASE=true`, exits `1` if unreachable, `<20` run, or any skip!
 * Uses pure Node `node:crypto` RFC 6238 TOTP generator to complete REAL `aal1 -> aal2` MFA
 * verification and exercise ALL 5 admin workspace screens/APIs + unauthorised role `403` denials.
 * Zero secrets, passwords, or tokens are written to stdout or the JSON report.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs';
import { ensureSchoolLoginId, resolveAndLoginCookie } from './_school-id-helper.mjs';

const LOCAL_SUPABASE_URL = process.env.LOCAL_SUPABASE_URL || 'http://127.0.0.1:54321';
const LOCAL_APP_URL = process.env.LOCAL_APP_URL || 'http://127.0.0.1:3000';
const REQUIRE_LIVE = process.env.REQUIRE_LIVE_SUPABASE === 'true';
const REPORT_PATH = process.env.E2E_REPORT_PATH || '';

function assertLocalOnly(urlStr, label) {
  const host = new URL(urlStr).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error(`SAFETY_ABORT: ${label} must point to localhost/127.0.0.1, got "${host}".`);
  }
}
assertLocalOnly(LOCAL_SUPABASE_URL, 'LOCAL_SUPABASE_URL');
assertLocalOnly(LOCAL_APP_URL, 'LOCAL_APP_URL');

// Pure RFC 6238 Base32 + TOTP generator for disposable local MFA E2E tests
function base32Decode(str) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = str.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = '';
  for (const ch of clean) {
    const val = alphabet.indexOf(ch);
    if (val === -1) throw new Error('Invalid base32 char');
    bits += val.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function generateTotp(secretBase32, nowMs = Date.now()) {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(nowMs / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
  return code;
}

function parseCookies(res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const jar = new Map();
  for (const raw of list) {
    const first = raw.split(';')[0];
    const eq = first.indexOf('=');
    if (eq > 0) jar.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
  }
  return jar;
}
function mergeCookies(jar, res) {
  for (const [k, v] of parseCookies(res)) {
    if (!v) jar.delete(k);
    else jar.set(k, v);
  }
}
function cookieHeader(jar) {
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function appReq(p, { method = 'GET', jar = null, body = null, origin = LOCAL_APP_URL } = {}) {
  const headers = {};
  if (origin !== null) headers.Origin = origin;
  if (jar && jar.size > 0) headers.Cookie = cookieHeader(jar);
  if (body !== null) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${LOCAL_APP_URL}${p}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  if (jar) mergeCookies(jar, res);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* HTML */ }
  return { res, text, json };
}

function writeReport(report) {
  if (!REPORT_PATH) return;
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + '\n', 'utf8');
}

async function main() {
  const health = await fetch(`${LOCAL_SUPABASE_URL}/auth/v1/health`).catch(() => null);
  if (!health || !health.ok) {
    const msg =
      `Local disposable Supabase is not running at ${LOCAL_SUPABASE_URL}. ` +
      'Run `.github/workflows/supabase-integration.yml` on GitHub Actions or install Docker + Supabase CLI locally.';
    if (REQUIRE_LIVE) {
      writeReport({ status: 'FAILED', reason: 'SUPABASE_UNREACHABLE', executed: 0, passed: 0, failed: 0, skipped: 24, scenarios: [] });
      console.error(`FAIL (REQUIRE_LIVE_SUPABASE=true): ${msg}`);
      process.exit(1);
    }
    console.log(`SKIPPED: ${msg}`);
    process.exit(0);
  }

  const anonKey = process.env.LOCAL_SUPABASE_ANON_KEY?.trim();
  const serviceKey = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!anonKey || !serviceKey) throw new Error('LOCAL_SUPABASE_ANON_KEY and LOCAL_SUPABASE_SERVICE_ROLE_KEY are required.');

  const adminClient = createClient(LOCAL_SUPABASE_URL, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const stamp = Date.now();
  const pw = `SkpTest!${stamp}#Aa`;
  const newPw = `SkpUpdated!${stamp}#Bb`;
  const createdUserIds = [];
  const results = [];

  async function runScenario(id, name, fn) {
    try {
      await fn();
      results.push({ id, name, status: 'pass' });
      console.log(`PASS [${id}] ${name}`);
    } catch (err) {
      results.push({ id, name, status: 'fail', error: err.message });
      console.error(`FAIL [${id}] ${name}: ${err.message}`);
    }
  }

  async function makeUser(label, { schoolId, roleCode, profileStatus = 'active', validFrom = '2025-01-01', validTo = null, secondRoleCode = null }) {
    const email = `e2e-${label}-${stamp}@local.test`;
    const { data, error } = await adminClient.auth.admin.createUser({ email, password: pw, email_confirm: true });
    if (error || !data?.user) throw new Error(`createUser ${label}: ${error?.message}`);
    createdUserIds.push(data.user.id);
    const { data: prof } = await adminClient.from('profiles').insert({ auth_user_id: data.user.id, display_name: `E2E ${label}`, status: profileStatus }).select('id').single();
    const { data: role } = await adminClient.from('roles').select('id').eq('code', roleCode).single();
    await adminClient.from('memberships').insert({ school_id: schoolId, profile_id: prof.id, role_id: role.id, valid_from: validFrom, valid_to: validTo, status: 'active' });
    if (secondRoleCode) {
      const { data: r2 } = await adminClient.from('roles').select('id').eq('code', secondRoleCode).single();
      await adminClient.from('memberships').insert({ school_id: schoolId, profile_id: prof.id, role_id: r2.id, valid_from: validFrom, valid_to: validTo, status: 'active' });
    }
    return { email, userId: data.user.id, profileId: prof.id };
  }

  const { data: schoolA } = await adminClient.from('schools').select('id').eq('slug', 'skp-sainik-public-school').single();
  if (!schoolA) throw new Error('Run institution bootstrap locally before E2E tests.');
  const { data: schoolB } = await adminClient.from('schools').insert({ slug: `e2e-other-${stamp}`, name: 'Other Isolated School', timezone: 'Asia/Kolkata', status: 'active' }).select('id').single();

  const admin = await makeUser('admin', { schoolId: schoolA.id, roleCode: 'admin' });
  const teacher = await makeUser('teacher', { schoolId: schoolA.id, roleCode: 'teacher' });
  const student1 = await makeUser('student1', { schoolId: schoolA.id, roleCode: 'student' });
  const student2 = await makeUser('student2', { schoolId: schoolA.id, roleCode: 'student' });
  const guardian = await makeUser('guardian', { schoolId: schoolA.id, roleCode: 'guardian' });
  const guardianRev = await makeUser('guardian-rev', { schoolId: schoolA.id, roleCode: 'guardian' });
  const accountant = await makeUser('accountant', { schoolId: schoolA.id, roleCode: 'accountant' });
  const suspended = await makeUser('suspended', { schoolId: schoolA.id, roleCode: 'teacher', profileStatus: 'suspended' });
  const expired = await makeUser('expired', { schoolId: schoolA.id, roleCode: 'teacher', validFrom: '2024-01-01', validTo: '2024-12-31' });
  const multi = await makeUser('multi', { schoolId: schoolA.id, roleCode: 'guardian', secondRoleCode: 'accountant' });

  const { data: s1Row } = await adminClient.from('students').insert({ school_id: schoolA.id, profile_id: student1.profileId, admission_no: `E2E-1-${stamp}`, full_name: 'E2E One' }).select('id').single();
  const { data: s2Row } = await adminClient.from('students').insert({ school_id: schoolA.id, profile_id: student2.profileId, admission_no: `E2E-2-${stamp}`, full_name: 'E2E Two' }).select('id').single();
  const { data: gRow } = await adminClient.from('guardians').insert({ school_id: schoolA.id, profile_id: guardian.profileId, full_name: 'E2E Guardian', verification_status: 'verified' }).select('id').single();
  const { data: gRevRow } = await adminClient.from('guardians').insert({ school_id: schoolA.id, profile_id: guardianRev.profileId, full_name: 'E2E Revoked', verification_status: 'verified' }).select('id').single();
  await adminClient.from('guardian_student_links').insert([
    { school_id: schoolA.id, guardian_id: gRow.id, student_id: s1Row.id, relationship: 'mother', scopes: ['academic', 'finance'], starts_at: '2025-01-01' },
    { school_id: schoolA.id, guardian_id: gRow.id, student_id: s2Row.id, relationship: 'mother', scopes: ['academic'], starts_at: '2025-01-01' },
    { school_id: schoolA.id, guardian_id: gRevRow.id, student_id: s1Row.id, relationship: 'father', scopes: ['academic'], starts_at: '2025-01-01', revoked_at: new Date().toISOString() },
  ]);

  const adminJar = new Map();
  let enrolledFactorId = null;
  let enrolledSecret = null;

  // Non-secret diagnostic preflight (never prints keys, passwords, cookies, or tokens)
  const preHealth = await appReq('/api/v1/health');
  const directCheckClient = createClient(LOCAL_SUPABASE_URL, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const directSignIn = await directCheckClient.auth.signInWithPassword({ email: admin.email, password: pw });
  console.log('PREFLIGHT health:', preHealth.res.status, JSON.stringify(preHealth.json));
  console.log('PREFLIGHT directSignIn:', directSignIn.error ? `ERR:${directSignIn.error.status}:${directSignIn.error.code || directSignIn.error.message}` : `OK:hasSession=${Boolean(directSignIn.data?.session)}`);
  if (directSignIn.data?.session) {
    const directUser = await directCheckClient.auth.getUser(directSignIn.data.session.access_token);
    console.log('PREFLIGHT directGetUser:', directUser.error ? `ERR:${directUser.error.message}` : `OK:hasUser=${Boolean(directUser.data?.user)}`);
    const { data: profCheck, error: profErr } = await directCheckClient.from('profiles').select('id,status').eq('auth_user_id', admin.userId).maybeSingle();
    console.log('PREFLIGHT directProfile:', profErr ? `ERR:${profErr.code}:${profErr.message}` : `OK:status=${profCheck?.status ?? 'null'}`);
    await directCheckClient.auth.signOut({ scope: 'local' });
  }

  await runScenario(1, 'Valid administrator login sets HttpOnly cookie, admin role, MFA required, private no-store', async () => {
    const r = await appReq('/api/v1/auth/login', { method: 'POST', jar: adminJar, body: { email: admin.email, password: pw } });
    const setCookies = r.res.headers.getSetCookie?.() || [];
    const cookieFlags = setCookies.map((c) => c.split(';').slice(1).map((x) => x.trim().split('=')[0]).join(','));
    assert(
      r.res.status === 200 && r.json?.activeRoles?.includes('admin'),
      `got ${r.res.status} code=${r.json?.code || r.json?.error?.code || 'none'} msg=${r.json?.message || r.json?.error?.message || 'none'} cookies=${setCookies.length} flags=[${cookieFlags.join('|')}]`
    );
    assert(r.json?.mfa?.mfaRequired === true && r.json?.mfa?.satisfied === false, 'Admin must start at aal1');
    assert(/HttpOnly/i.test(setCookies.join('\n')), 'Missing HttpOnly');
    assert(/private/i.test(r.res.headers.get('cache-control') || ''), 'Missing private Cache-Control');
  });

  const teacherJar = new Map();
  await runScenario(2, 'Teacher login via Teacher ID resolves /teacher and receives 403 on admin endpoints', async () => {
    const r = await resolveAndLoginCookie(adminClient, LOCAL_APP_URL, { email: teacher.email, password: pw, jar: teacherJar, appReq, preferredEntry: 'staff' });
    assert(r.res.status === 200 && r.json?.dashboardRoute === '/teacher', `Teacher login failed: ${r.res.status}`);
    const adm = await appReq('/api/v1/admin/overview', { jar: teacherJar });
    assert(adm.res.status === 403 && adm.json?.code === 'FORBIDDEN', `Expected 403 FORBIDDEN, got ${adm.res.status}`);
  });

  await runScenario(3, 'Student login via Registration Number resolves /student and cannot access admin APIs', async () => {
    const jar = new Map();
    const r = await resolveAndLoginCookie(adminClient, LOCAL_APP_URL, { email: student1.email, password: pw, jar, appReq, preferredEntry: 'student' });
    assert(r.res.status === 200 && r.json?.dashboardRoute === '/student', `Student login failed: ${r.res.status}`);
    const adm = await appReq('/api/v1/admin/institution', { method: 'PATCH', jar, body: { school_name: 'Hacked' } });
    assert(adm.res.status === 403, 'Student patched institution!');
  });

  const gJar = new Map();
  await runScenario(4, 'Guardian login resolves /parent target route', async () => {
    const r = await appReq('/api/v1/auth/login', { method: 'POST', jar: gJar, body: { entry: 'guardian', email: guardian.email, password: pw } });
    assert(r.res.status === 200 && r.json?.targetPortal === '/parent', 'Guardian login failed');
  });

  await runScenario(5, 'Suspended school-ID account denied generically (401) and zero cookie issued', async () => {
    const jar = new Map();
    const suspTid = await ensureSchoolLoginId(adminClient, { schoolId: schoolA.id, profileId: suspended.profileId, category: 'staff', identifier: `TCH-SUSP${stamp.slice(0, 4).toUpperCase()}` });
    const r = await appReq('/api/v1/auth/school-id-login', { method: 'POST', jar, body: { category: 'staff', identifier: suspTid, password: pw } });
    assert(r.res.status === 401, `got ${r.res.status}`);
    const me = await appReq('/api/v1/me', { jar });
    assert(me.res.status === 401, 'Suspended cookie unexpectedly set');
  });

  await runScenario(6, 'Expired membership yields zero active roles / denied login', async () => {
    const jar = new Map();
    const expTid = await ensureSchoolLoginId(adminClient, { schoolId: schoolA.id, profileId: expired.profileId, category: 'staff', identifier: `TCH-EXP${stamp.slice(0, 4).toUpperCase()}` });
    const r = await appReq('/api/v1/auth/school-id-login', { method: 'POST', jar, body: { category: 'staff', identifier: expTid, password: pw } });
    assert(r.res.status === 401 || r.res.status === 403, `Expired login unexpectedly succeeded: ${r.res.status}`);
    const me = await appReq('/api/v1/me', { jar });
    assert(me.res.status === 401 || me.json?.activeRoles?.length === 0, 'Expired membership leaked role');
  });

  await runScenario(7, 'Multi-role account strictly separates Guardian Email vs Staff Teacher ID sessions', async () => {
    const gMJar = new Map();
    const rG = await appReq('/api/v1/auth/login', { method: 'POST', jar: gMJar, body: { entry: 'guardian', email: multi.email, password: pw } });
    assert(rG.res.status === 200 && rG.json?.activeRoles?.includes('guardian') && !rG.json?.activeRoles?.includes('accountant'), 'Guardian session leaked staff role');
    const sMJar = new Map();
    const rS = await resolveAndLoginCookie(adminClient, LOCAL_APP_URL, { email: multi.email, password: pw, jar: sMJar, appReq, preferredEntry: 'staff' });
    assert(rS.res.status === 200 && rS.json?.activeRoles?.includes('accountant') && !rS.json?.activeRoles?.includes('guardian') && rS.json?.mfa?.mfaRequired === true, 'Staff Teacher ID session isolation mismatch');
  });

  await runScenario(8, 'Accountant holds fees.verify without finance.destination.approve (SoD)', async () => {
    const jar = new Map();
    await resolveAndLoginCookie(adminClient, LOCAL_APP_URL, { email: accountant.email, password: pw, jar, appReq, preferredEntry: 'staff' });
    const p = await appReq('/api/v1/me/permissions', { jar });
    const codes = p.json?.bySchool?.[0]?.codes || [];
    assert(codes.includes('fees.verify') && !codes.includes('finance.destination.approve'), 'Accountant SoD broken');
  });

  await runScenario(9, 'CSRF blocks cross-origin and headerless cookie mutations', async () => {
    const c = await appReq('/api/v1/auth/logout', { method: 'POST', jar: adminJar, origin: 'https://evil.example' });
    const n = await appReq('/api/v1/auth/logout', { method: 'POST', jar: adminJar, origin: null });
    assert(c.res.status === 403 && n.res.status === 403, 'CSRF not enforced');
  });

  await runScenario(10, 'Guardian with 2 verified children gets 2 scoped entries', async () => {
    const c = await appReq('/api/v1/me/children', { jar: gJar });
    assert(c.res.status === 200 && c.json?.items?.length === 2, `got ${c.json?.items?.length}`);
    const one = c.json.items.find((x) => x.studentId === s1Row.id);
    const two = c.json.items.find((x) => x.studentId === s2Row.id);
    assert(one?.scopes.includes('finance') && !two?.scopes.includes('finance'), 'Scope leak');
  });

  await runScenario(11, 'Revoked guardian link returns 0 children immediately', async () => {
    const jar = new Map();
    await appReq('/api/v1/auth/login', { method: 'POST', jar, body: { email: guardianRev.email, password: pw } });
    const c = await appReq('/api/v1/me/children', { jar });
    assert(c.res.status === 200 && c.json?.items?.length === 0, 'Revoked guardian saw child');
  });

  await runScenario(12, 'Signed-out private endpoints return 401 with private, no-store', async () => {
    for (const ep of ['/api/v1/me', '/api/v1/me/permissions', '/api/v1/me/children', '/api/v1/auth/mfa', '/api/v1/admin/overview']) {
      const r = await appReq(ep);
      const cc = r.res.headers.get('cache-control') || '';
      assert(r.res.status === 401 && /private/i.test(cc) && /no-store/i.test(cc), `${ep} failed`);
    }
  });

  await runScenario(13, 'Admin API rejects AAL1 caller with 403 MFA_AAL2_REQUIRED', async () => {
    const r = await appReq('/api/v1/admin/overview', { jar: adminJar });
    assert(r.res.status === 403 && r.json?.code === 'MFA_AAL2_REQUIRED', `got ${r.res.status} ${r.json?.code}`);
  });

  await runScenario(14, 'Cross-school isolation denies School B rows', async () => {
    const c = createClient(LOCAL_SUPABASE_URL, anonKey, { auth: { persistSession: false } });
    const { error: sErr } = await c.auth.signInWithPassword({ email: admin.email, password: pw });
    assert(!sErr, `direct signIn failed: ${sErr?.message}`);
    const { data } = await c.from('schools').select('id').eq('id', schoolB.id);
    assert((data || []).length === 0, 'Cross-school leak');
  });

  await runScenario(15, 'Session persists across repeated requests', async () => {
    const a = await appReq('/api/v1/me', { jar: gJar });
    const b = await appReq('/api/v1/me', { jar: gJar });
    assert(a.res.status === 200 && b.res.status === 200 && a.json.user.id === b.json.user.id, 'Session dropped');
  });

  await runScenario(16, 'Two independent sessions: local logout spares session 2, global kills both', async () => {
    const s1 = new Map();
    const s2 = new Map();
    await resolveAndLoginCookie(adminClient, LOCAL_APP_URL, { email: teacher.email, password: pw, jar: s1, appReq, preferredEntry: 'staff' });
    await resolveAndLoginCookie(adminClient, LOCAL_APP_URL, { email: teacher.email, password: pw, jar: s2, appReq, preferredEntry: 'staff' });
    await appReq('/api/v1/auth/logout?scope=local', { method: 'POST', jar: s1 });
    assert((await appReq('/api/v1/me', { jar: s1 })).res.status === 401, 's1 survived local logout');
    assert((await appReq('/api/v1/me', { jar: s2 })).res.status === 200, 's2 unexpectedly killed by local logout');
    await appReq('/api/v1/auth/logout?scope=global', { method: 'POST', jar: s2 });
    assert((await appReq('/api/v1/me', { jar: s2 })).res.status === 401, 's2 survived global logout');
  });

  await runScenario(17, 'Password recovery endpoint returns generic anti-enumeration 200', async () => {
    const r = await appReq('/api/v1/auth/forgot-password', { method: 'POST', body: { email: 'nonexistent-check@local.test' } });
    assert(r.res.status === 200 && r.json?.success === true, 'Enumeration risk');
  });

  await runScenario(18, 'Password update enforces min 12 chars and accepts strong update', async () => {
    const jar = new Map();
    await resolveAndLoginCookie(adminClient, LOCAL_APP_URL, { email: student2.email, password: pw, jar, appReq, preferredEntry: 'student' });
    assert((await appReq('/api/v1/auth/update-password', { method: 'POST', jar, body: { password: 'short' } })).res.status === 422, 'Short password allowed');
    assert((await appReq('/api/v1/auth/update-password', { method: 'POST', jar, body: { password: newPw } })).res.status === 200, 'Valid password failed');
  });

  await runScenario(19, 'MFA enrollment + RFC 6238 TOTP verify upgrades HttpOnly cookie to AAL2', async () => {
    const en = await appReq('/api/v1/auth/mfa/enroll', { method: 'POST', jar: adminJar });
    if (en.res.status !== 200 || !en.json?.factorId || !en.json?.secret) {
      let directErr = 'n/a';
      try {
        const dc = createClient(LOCAL_SUPABASE_URL, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
        await dc.auth.signInWithPassword({ email: admin.email, password: pw });
        const dr = await dc.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'E2E Diag' });
        directErr = dr.error ? `${dr.error.status}:${dr.error.code || dr.error.message}` : `OK(hasSecret=${Boolean(dr.data?.totp?.secret)})`;
        if (dr.data?.id) await dc.auth.mfa.unenroll({ factorId: dr.data.id });
        await dc.auth.signOut({ scope: 'local' });
      } catch (e) {
        directErr = e.message;
      }
      throw new Error(`Enroll failed: status=${en.res.status} code=${en.json?.code || 'none'} hasFactorId=${Boolean(en.json?.factorId)} hasSecret=${Boolean(en.json?.secret)} direct=${directErr}`);
    }
    enrolledFactorId = en.json.factorId;
    enrolledSecret = en.json.secret;
    const code = generateTotp(enrolledSecret);
    const ver = await appReq('/api/v1/auth/mfa/verify', { method: 'POST', jar: adminJar, body: { factorId: enrolledFactorId, code } });
    assert(ver.res.status === 200 && ver.json?.mfa?.currentLevel === 'aal2', `Verify failed: status=${ver.res.status} code=${ver.json?.code || 'none'} aal=${ver.json?.mfa?.currentLevel || 'none'}`);
  });

  await runScenario(20, 'Account switching on shared cookie jar leaves zero stale identity bleed', async () => {
    const jar = new Map();
    await resolveAndLoginCookie(adminClient, LOCAL_APP_URL, { email: student1.email, password: pw, jar, appReq, preferredEntry: 'student' });
    await appReq('/api/v1/auth/logout', { method: 'POST', jar });
    await appReq('/api/v1/auth/login', { method: 'POST', jar, body: { entry: 'guardian', email: guardian.email, password: pw } });
    const me = await appReq('/api/v1/me', { jar });
    assert(me.res.status === 200 && me.json.user.id === guardian.userId && !me.json.activeRoles.includes('student'), 'Cookie bleed');
  });

  await runScenario(21, 'Public signup disabled at BOTH /signup UI and Supabase Auth provider', async () => {
    const page = await appReq('/signup');
    assert(page.res.status === 200 && !/<form/i.test(page.text) && /invitation-only/i.test(page.text), 'Signup UI exposed form');
    const authResp = await fetch(`${LOCAL_SUPABASE_URL}/auth/v1/signup`, {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `blocked-${stamp}@local.test`, password: pw }),
    });
    assert(authResp.status >= 400, `Expected signup disabled >=400, got ${authResp.status}`);
  });

  await runScenario(22, 'AAL2 admin workspace: /admin/setup, /institution save & reload, /academics create/duplicate, /roles', async () => {
    const ov1 = await appReq('/api/v1/admin/overview', { jar: adminJar });
    assert(ov1.res.status === 200 && ov1.json?.checklist?.totalCount === 12, 'Overview failed at aal2');

    // Save approved draft update & confirm persistence
    const patch = await appReq('/api/v1/admin/institution', {
      method: 'PATCH',
      jar: adminJar,
      body: { school_name: 'SKP Sainik Public School', short_name: 'SKP SPS', domain: 'skpsps.in', village: 'Manihari', road: 'Deoria Road', block_city: 'Salempur', district: 'Deoria', state: 'Uttar Pradesh', pin_code: '274509', country: 'India', status: 'draft' },
    });
    assert(patch.res.status === 200 && patch.json?.publicSettings?.status === 'draft', 'Institution save failed');
    const pub = await appReq('/api/v1/public/school');
    assert(pub.json?.source === 'confirmed_identity_fallback', 'Draft leaked to public endpoint!');

    // Academic year + class + section + subject + duplicate check
    const yr = await appReq('/api/v1/admin/academic-years', { method: 'POST', jar: adminJar, body: { code: `E2E-${stamp}`, starts_on: '2026-04-01', ends_on: '2027-03-31', is_active: true } });
    assert(yr.res.status === 201, `Year create failed: ${yr.res.status}`);
    const dup = await appReq('/api/v1/admin/academic-years', { method: 'POST', jar: adminJar, body: { code: `E2E-${stamp}`, starts_on: '2026-04-01', ends_on: '2027-03-31' } });
    assert(dup.res.status === 400, 'Duplicate session allowed');
    const cls = await appReq('/api/v1/admin/classes', { method: 'POST', jar: adminJar, body: { kind: 'class', code: `C_${stamp}`, name: 'Class Test', sort_order: 1 } });
    assert(cls.res.status === 201, 'Class create failed');
    const sec = await appReq('/api/v1/admin/classes', { method: 'POST', jar: adminJar, body: { kind: 'section', class_id: cls.json.item.id, name: 'A', capacity: 35 } });
    assert(sec.res.status === 201, 'Section create failed');
    const subj = await appReq('/api/v1/admin/subjects', { method: 'POST', jar: adminJar, body: { code: `SUB_${stamp}`, name: 'Math Test' } });
    assert(subj.res.status === 201, 'Subject create failed');

    const roles = await appReq('/api/v1/admin/roles', { jar: adminJar });
    assert(roles.res.status === 200 && roles.json?.roleCount === 24 && roles.json?.permissionCount === 117 && roles.json?.grantCount === 303, 'Live DB role matrix mismatch');

    const ov2 = await appReq('/api/v1/admin/overview', { jar: adminJar });
    assert(ov2.json.checklist.completedCount > ov1.json.checklist.completedCount, 'Checklist did not advance from real DB rows');
  });

  await runScenario(23, 'AAL2 admin audit log contains genuine redacted events from workspace writes', async () => {
    const au = await appReq('/api/v1/admin/audit?limit=50', { jar: adminJar });
    assert(au.res.status === 200 && Array.isArray(au.json?.items) && au.json.items.length >= 4, 'Missing audit rows');
    assert(au.json.items.some((i) => i.action.startsWith('academic_years.')), 'Missing academic_years audit event');
    assert(au.json.items.some((i) => i.action.startsWith('school_settings_public.')), 'Missing settings audit event');
  });

  await runScenario(24, 'External delivery feature flags stay locked OFF when ENABLE_EXTERNAL_DELIVERY=false', async () => {
    const lock = await appReq('/api/v1/admin/settings-flags', { method: 'PATCH', jar: adminJar, body: { key: 'smtp_enabled', enabled: true } });
    assert(
      lock.res.status === 403 && lock.json?.code === 'EXTERNAL_DELIVERY_DISABLED',
      `Expected 403 EXTERNAL_DELIVERY_DISABLED, got ${lock.res.status} code=${lock.json?.code || lock.json?.error?.code || 'none'}`
    );
  });

  const passed = results.filter((x) => x.status === 'pass').length;
  const failed = results.filter((x) => x.status === 'fail').length;
  const report = {
    status: failed === 0 && results.length === 24 ? 'PASSED' : 'FAILED',
    executed: results.length,
    passed,
    failed,
    skipped: 0,
    scenarios: results,
  };
  writeReport(report);

  for (const uid of createdUserIds) {
    try { await adminClient.auth.admin.deleteUser(uid); } catch { /* ignore cleanup errors */ }
  }
  try { await adminClient.from('schools').delete().eq('id', schoolB.id); } catch { /* ignore cleanup errors */ }

  console.log(`\nSummary: executed=${results.length} passed=${passed} failed=${failed} skipped=0`);
  if (failed > 0 || results.length < 24) process.exit(1);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
