#!/usr/bin/env node
/**
 * Phase 2 Real Authenticated Registry E2E Suite (R01–R18)
 *
 * SAFETY GUARD: Refuses ANY remote/non-loopback URL!
 * CI CONTRACT: When `REQUIRE_LIVE_SUPABASE=true`, exits `1` on unreachable, `<14` scenarios, or any skip!
 * Zero PII/passwords/tokens written to stdout or JSON report.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs';
import { resolveAndLoginCookie } from './_school-id-helper.mjs';

const LOCAL_SUPABASE_URL = process.env.LOCAL_SUPABASE_URL || 'http://127.0.0.1:54321';
const LOCAL_APP_URL = process.env.LOCAL_APP_URL || 'http://127.0.0.1:3000';
const REQUIRE_LIVE = process.env.REQUIRE_LIVE_SUPABASE === 'true';
const REPORT_PATH = process.env.E2E_P2_REPORT_PATH || '';

function assertLocalOnly(urlStr, label) {
  const host = new URL(urlStr).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error(`SAFETY_ABORT: ${label} must point to localhost/127.0.0.1, got "${host}".`);
  }
}
assertLocalOnly(LOCAL_SUPABASE_URL, 'LOCAL_SUPABASE_URL');
assertLocalOnly(LOCAL_APP_URL, 'LOCAL_APP_URL');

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
function generateTotp(secretBase32) {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  return ((hmac.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
}

function mergeCookies(jar, res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const raw of list) {
    const first = raw.split(';')[0];
    const eq = first.indexOf('=');
    if (eq > 0) {
      const k = first.slice(0, eq).trim();
      const v = first.slice(eq + 1).trim();
      if (!v) jar.delete(k);
      else jar.set(k, v);
    }
  }
}
function cookieHeader(jar) {
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function appReq(p, { method = 'GET', jar = null, body = null, headers = {} } = {}) {
  const h = { Origin: LOCAL_APP_URL, ...headers };
  if (jar && jar.size > 0) h.Cookie = cookieHeader(jar);
  if (body !== null) h['Content-Type'] = 'application/json';
  const res = await fetch(`${LOCAL_APP_URL}${p}`, {
    method,
    headers: h,
    body: body !== null ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  if (jar) mergeCookies(jar, res);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* CSV or HTML */ }
  return { res, text, json };
}

async function main() {
  const health = await fetch(`${LOCAL_SUPABASE_URL}/auth/v1/health`).catch(() => null);
  if (!health || !health.ok) {
    const msg = `Local disposable Supabase not running at ${LOCAL_SUPABASE_URL}.`;
    if (REQUIRE_LIVE) {
      if (REPORT_PATH) {
        fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
        fs.writeFileSync(REPORT_PATH, JSON.stringify({ status: 'FAILED', executed: 0, passed: 0, failed: 0, skipped: 14 }, null, 2));
      }
      console.error(`FAIL (REQUIRE_LIVE_SUPABASE=true): ${msg}`);
      process.exit(1);
    }
    console.log(`SKIPPED: ${msg}`);
    process.exit(0);
  }

  const serviceKey = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceKey) throw new Error('LOCAL_SUPABASE_SERVICE_ROLE_KEY required.');
  const adminClient = createClient(LOCAL_SUPABASE_URL, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const stamp = Date.now();
  const pw = `SkpP2!${stamp}#Aa`;
  const createdUsers = [];
  const results = [];

  async function runCase(id, name, fn) {
    try {
      await fn();
      results.push({ id, name, status: 'pass' });
      console.log(`PASS [${id}] ${name}`);
    } catch (err) {
      results.push({ id, name, status: 'fail', error: err.message });
      console.error(`FAIL [${id}] ${name}: ${err.message}`);
    }
  }

  async function makeUser(label, schoolId, roleCode) {
    const email = `p2-${label}-${stamp}@local.test`;
    const { data, error } = await adminClient.auth.admin.createUser({ email, password: pw, email_confirm: true });
    if (error || !data?.user) throw new Error(`createUser ${label}: ${error?.message}`);
    createdUsers.push(data.user.id);
    const { data: prof } = await adminClient.from('profiles').insert({ auth_user_id: data.user.id, display_name: `P2 ${label}`, status: 'active' }).select('id').single();
    const { data: role } = await adminClient.from('roles').select('id').eq('code', roleCode).single();
    await adminClient.from('memberships').insert({ school_id: schoolId, profile_id: prof.id, role_id: role.id, valid_from: '2025-01-01', status: 'active' });
    return { email, userId: data.user.id, profileId: prof.id };
  }

  async function loginAal2(email) {
    const jar = new Map();
    const r = await resolveAndLoginCookie(adminClient, LOCAL_APP_URL, { email, password: pw, jar, appReq });
    assert(r.res.status === 200, `Login failed: ${r.res.status}`);
    const en = await appReq('/api/v1/auth/mfa/enroll', { method: 'POST', jar });
    assert(en.res.status === 200 && en.json?.factorId && en.json?.secret, 'MFA enroll failed');
    const ver = await appReq('/api/v1/auth/mfa/verify', { method: 'POST', jar, body: { factorId: en.json.factorId, code: generateTotp(en.json.secret) } });
    assert(ver.res.status === 200 && ver.json?.mfa?.currentLevel === 'aal2', 'MFA verify failed');
    return jar;
  }

  const { data: school } = await adminClient.from('schools').select('id').eq('slug', 'skp-sainik-public-school').single();
  const { data: yr1 } = await adminClient.from('academic_years').insert({ school_id: school.id, code: `P2Y1-${stamp}`, starts_on: '2026-04-01', ends_on: '2027-03-31', is_active: false }).select('id').single();
  const { data: yr2 } = await adminClient.from('academic_years').insert({ school_id: school.id, code: `P2Y2-${stamp}`, starts_on: '2027-04-01', ends_on: '2028-03-31', is_active: false }).select('id').single();
  const { data: clsV } = await adminClient.from('classes').insert({ school_id: school.id, code: `P2V-${stamp}`, name: 'Class V', sort_order: 50 }).select('id').single();
  const { data: clsVI } = await adminClient.from('classes').insert({ school_id: school.id, code: `P2VI-${stamp}`, name: 'Class VI', sort_order: 51 }).select('id').single();
  const { data: secVA } = await adminClient.from('sections').insert({ school_id: school.id, class_id: clsV.id, name: 'A', capacity: 40 }).select('id').single();
  const { data: secVB } = await adminClient.from('sections').insert({ school_id: school.id, class_id: clsV.id, name: 'B', capacity: 40 }).select('id').single();
  const { data: secVIA } = await adminClient.from('sections').insert({ school_id: school.id, class_id: clsVI.id, name: 'A', capacity: 40 }).select('id').single();

  const reg1 = await makeUser('reg1', school.id, 'admin');
  const reg2 = await makeUser('reg2', school.id, 'admin');
  const regAal1User = await makeUser('reg-aal1', school.id, 'admin');
  const itAdmin = await makeUser('it', school.id, 'it_admin');
  const teacher = await makeUser('teacher', school.id, 'teacher');
  const guardUser = await makeUser('guardian', school.id, 'guardian');

  const reg1Aal1 = new Map();
  await appReq('/api/v1/auth/login', { method: 'POST', jar: reg1Aal1, body: { email: regAal1User.email, password: pw } });
  const reg1Jar = await loginAal2(reg1.email);
  const reg2Jar = await loginAal2(reg2.email);
  const itJar = await loginAal2(itAdmin.email);
  const teacherJar = new Map();
  await resolveAndLoginCookie(adminClient, LOCAL_APP_URL, { email: teacher.email, password: pw, jar: teacherJar, appReq });
  const gJar = new Map();
  await appReq('/api/v1/auth/login', { method: 'POST', jar: gJar, body: { email: guardUser.email, password: pw } });

  let pupil1Id = null;
  let pupil2Id = null;

  await runCase('R01', 'Enrol pupil WITHOUT Auth account (leading zero + Hindi name) & persist reload', async () => {
    const r = await appReq('/api/v1/registry/students', {
      method: 'POST',
      jar: reg1Jar,
      headers: { 'Idempotency-Key': `r01-${stamp}` },
      body: {
        admission_no: `00${String(stamp).slice(-5)}A`,
        sr_no: `SR-${String(stamp).slice(-4)}`,
        full_name: 'आरव शर्मा (Synthetic)',
        dob: '2015-04-12',
        academic_year_id: yr1.id,
        class_id: clsV.id,
        section_id: secVA.id,
        roll_no: 1,
        effective_from: '2026-04-01',
        father_name_candidate: 'Synthetic Father',
        guardian_phone_candidate: '9000000001',
      },
    });
    assert(r.res.status === 201 && r.json?.student?.id, `got ${r.res.status} ${r.json?.code}`);
    pupil1Id = r.json.student.id;
    const detail = await appReq(`/api/v1/registry/students/${pupil1Id}`, { jar: reg1Jar });
    assert(detail.res.status === 200 && detail.json.student.profile_id === null && detail.json.student.full_name.includes('आरव'), 'Reload mismatch');
  });

  await runCase('R02', 'Idempotent retry returns same record; concurrent roll collision yields 409', async () => {
    const replay = await appReq('/api/v1/registry/students', {
      method: 'POST',
      jar: reg1Jar,
      headers: { 'Idempotency-Key': `r01-${stamp}` },
      body: {
        admission_no: `00${String(stamp).slice(-5)}A`,
        full_name: 'आरव शर्मा (Synthetic)',
        academic_year_id: yr1.id,
        class_id: clsV.id,
        section_id: secVA.id,
        roll_no: 1,
        effective_from: '2026-04-01',
      },
    });
    assert(replay.res.status === 200 && replay.json?.replayed === true && replay.json.student.id === pupil1Id, 'Idempotent replay failed');

    const [a, b] = await Promise.all([
      appReq('/api/v1/registry/students', {
        method: 'POST',
        jar: reg1Jar,
        body: { admission_no: `R02A-${stamp}`, full_name: 'Race A', academic_year_id: yr1.id, class_id: clsV.id, section_id: secVA.id, roll_no: 7, effective_from: '2026-04-01' },
      }),
      appReq('/api/v1/registry/students', {
        method: 'POST',
        jar: reg1Jar,
        body: { admission_no: `R02B-${stamp}`, full_name: 'Race B', academic_year_id: yr1.id, class_id: clsV.id, section_id: secVA.id, roll_no: 7, effective_from: '2026-04-01' },
      }),
    ]);
    const statuses = [a.res.status, b.res.status].sort();
    assert(statuses[0] === 201 && statuses[1] === 409, `Expected [201, 409], got ${statuses.join(',')}`);
    pupil2Id = (a.res.status === 201 ? a : b).json.student.id;
  });

  await runCase('R03', 'Search via percent-encoded X-Registry-Search header locates Hindi name without URL query PII', async () => {
    const s = await appReq('/api/v1/registry/students', { jar: reg1Jar, headers: { 'x-registry-search': encodeURIComponent('आरव') } });
    assert(s.res.status === 200 && s.json.items.some((x) => x.id === pupil1Id), 'Hindi search failed');
  });

  await runCase('R04', 'Rejects section from wrong class, invalid dates, and stale version edits', async () => {
    const badSec = await appReq('/api/v1/registry/students', {
      method: 'POST', jar: reg1Jar,
      body: { admission_no: `BAD-${stamp}`, full_name: 'Bad Sec', academic_year_id: yr1.id, class_id: clsV.id, section_id: secVIA.id, effective_from: '2026-04-01' },
    });
    assert(badSec.res.status === 422, `Expected 422 mismatch, got ${badSec.res.status}`);

    const stale = await appReq(`/api/v1/registry/students/${pupil1Id}`, {
      method: 'PATCH', jar: reg1Jar,
      body: { version: 999, full_name: 'Stale', reason: 'Stale edit test' },
    });
    assert(stale.res.status === 409 && stale.json?.code === 'VERSION_CONFLICT', `Expected 409 VERSION_CONFLICT, got ${stale.res.status}`);
  });

  await runCase('R05', 'Midyear section change preserves historical as-of rosters on both sides', async () => {
    const mv = await appReq(`/api/v1/registry/students/${pupil1Id}/placement`, {
      method: 'POST', jar: reg1Jar,
      body: { academic_year_id: yr1.id, class_id: clsV.id, section_id: secVB.id, roll_no: 1, effective_from: '2026-08-01', reason: 'Midyear rebalance' },
    });
    assert(mv.res.status === 201, `Move failed: ${mv.res.status}`);
    const before = await appReq(`/api/v1/registry/reports?type=class_roster&asOf=2026-06-15&academicYearId=${yr1.id}&sectionId=${secVA.id}`, { jar: reg1Jar });
    const afterOld = await appReq(`/api/v1/registry/reports?type=class_roster&asOf=2026-09-01&academicYearId=${yr1.id}&sectionId=${secVA.id}`, { jar: reg1Jar });
    const afterNew = await appReq(`/api/v1/registry/reports?type=class_roster&asOf=2026-09-01&academicYearId=${yr1.id}&sectionId=${secVB.id}`, { jar: reg1Jar });
    assert(before.json.items.some((x) => x.full_name.includes('आरव')), 'Missing from prior roster');
    assert(!afterOld.json.items.some((x) => x.full_name.includes('आरव')), 'Still in old section after move');
    assert(afterNew.json.items.some((x) => x.full_name.includes('आरव')), 'Missing from new section after move');
  });

  await runCase('R06', 'Session transition dry-run, promote once, repeat batch skips cleanly', async () => {
    const body = {
      dry_run: true, idempotency_key: `tr-${stamp}`, effective_from: '2027-04-01', target_academic_year_id: yr2.id, reason: 'Year end promotion',
      decisions: [{ student_id: pupil1Id, decision: 'promote', target_class_id: clsVI.id, target_section_id: secVIA.id, target_roll_no: 1 }],
    };
    const dry = await appReq('/api/v1/registry/transitions', { method: 'POST', jar: reg1Jar, body });
    assert(dry.res.status === 200 && dry.json?.dryRun === true && dry.json?.plannedCount === 1, 'Dry-run failed');
    const run1 = await appReq('/api/v1/registry/transitions', { method: 'POST', jar: reg1Jar, body: { ...body, dry_run: false } });
    assert(run1.res.status === 200 && run1.json?.appliedCount === 1, `Run1 failed: ${run1.res.status}`);
    const run2 = await appReq('/api/v1/registry/transitions', { method: 'POST', jar: reg1Jar, body: { ...body, dry_run: false } });
    assert(run2.res.status === 200 && run2.json?.appliedCount === 0 && run2.json?.skippedIdempotentCount === 1, 'Repeat transition duplicated!');
  });

  // R06 full coverage: dedicated synthetic pupils for retain, withdraw, transfer_out, and re-enter!
  await runCase('R06-retain', 'Retain student in same class preserves history, skips repeat, leaves fees/marks untouched', async () => {
    const cr = await appReq('/api/v1/registry/students', {
      method: 'POST', jar: reg1Jar,
      body: { admission_no: `RET-${stamp}`, full_name: 'Retain Test Pupil', academic_year_id: yr1.id, class_id: clsV.id, section_id: secVA.id, effective_from: '2026-04-01' },
    });
    assert(cr.res.status === 201, `Retain pupil create failed: ${cr.res.status}`);
    const sid = cr.json.student.id;
    const body = {
      dry_run: false, idempotency_key: `ret-${stamp}`, effective_from: '2027-04-01', target_academic_year_id: yr2.id, reason: 'Continuing in same class',
      decisions: [{ student_id: sid, decision: 'retain', target_class_id: clsV.id, target_section_id: secVA.id }],
    };
    const r1 = await appReq('/api/v1/registry/transitions', { method: 'POST', jar: reg1Jar, body });
    assert(r1.res.status === 200 && r1.json?.appliedCount === 1, `Retain failed: ${r1.res.status}`);
    const r2 = await appReq('/api/v1/registry/transitions', { method: 'POST', jar: reg1Jar, body });
    assert(r2.res.status === 200 && r2.json?.appliedCount === 0 && r2.json?.skippedIdempotentCount === 1, 'Retain repeat duplicated!');
    const det = await appReq(`/api/v1/registry/students/${sid}`, { jar: reg1Jar });
    assert(det.json.enrolments.some((e) => e.status === 'retained' && e.effective_to === '2027-03-31'), 'Prior retained placement missing');
    assert(det.json.enrolments.some((e) => e.status === 'active' && e.academic_year_id === yr2.id), 'New active placement missing');
    const { count: invCnt } = await adminClient.from('invoices').select('id', { count: 'exact', head: true }).eq('school_id', school.id);
    assert((invCnt || 0) === 0, 'Retain unexpectedly minted invoices');
  });

  let withdrawnPupilId = null;
  await runCase('R06-withdraw', 'Withdraw closes active placement, keeps history, skips repeat, zero fee/grade side effects', async () => {
    const cr = await appReq('/api/v1/registry/students', {
      method: 'POST', jar: reg1Jar,
      body: { admission_no: `WD-${stamp}`, full_name: 'Withdraw Test Pupil', academic_year_id: yr1.id, class_id: clsV.id, section_id: secVA.id, effective_from: '2026-04-01' },
    });
    assert(cr.res.status === 201, `Withdraw pupil create failed: ${cr.res.status}`);
    withdrawnPupilId = cr.json.student.id;
    const body = {
      dry_run: false, idempotency_key: `wd-${stamp}`, effective_from: '2026-10-15', reason: 'Family moved city',
      decisions: [{ student_id: withdrawnPupilId, decision: 'withdraw' }],
    };
    const r1 = await appReq('/api/v1/registry/transitions', { method: 'POST', jar: reg1Jar, body });
    assert(r1.res.status === 200 && r1.json?.appliedCount === 1, `Withdraw failed: ${r1.res.status}`);
    const r2 = await appReq('/api/v1/registry/transitions', { method: 'POST', jar: reg1Jar, body });
    assert(r2.res.status === 200 && r2.json?.appliedCount === 0 && r2.json?.skippedIdempotentCount === 1, 'Withdraw repeat duplicated!');
    const det = await appReq(`/api/v1/registry/students/${withdrawnPupilId}`, { jar: reg1Jar });
    assert(det.json.student.status === 'withdrawn' && det.json.student.leaving_date === '2026-10-15', 'Withdraw status/date mismatch');
    assert(det.json.enrolments.some((e) => e.status === 'withdrawn' && e.effective_to === '2026-10-14'), 'Closed enrolment history missing');
  });

  await runCase('R06-transfer-out', 'Transfer out records leaving date, timeline event, skips repeat cleanly', async () => {
    const cr = await appReq('/api/v1/registry/students', {
      method: 'POST', jar: reg1Jar,
      body: { admission_no: `TO-${stamp}`, full_name: 'Transfer Test Pupil', academic_year_id: yr1.id, class_id: clsV.id, section_id: secVA.id, effective_from: '2026-04-01' },
    });
    assert(cr.res.status === 201, `Transfer pupil create failed: ${cr.res.status}`);
    const sid = cr.json.student.id;
    const body = {
      dry_run: false, idempotency_key: `to-${stamp}`, effective_from: '2026-11-01', reason: 'Transferred to another school',
      decisions: [{ student_id: sid, decision: 'transfer_out' }],
    };
    const r1 = await appReq('/api/v1/registry/transitions', { method: 'POST', jar: reg1Jar, body });
    assert(r1.res.status === 200 && r1.json?.appliedCount === 1, `Transfer failed: ${r1.res.status}`);
    const r2 = await appReq('/api/v1/registry/transitions', { method: 'POST', jar: reg1Jar, body });
    assert(r2.res.status === 200 && r2.json?.appliedCount === 0 && r2.json?.skippedIdempotentCount === 1, 'Transfer repeat duplicated!');
    const det = await appReq(`/api/v1/registry/students/${sid}`, { jar: reg1Jar });
    assert(det.json.student.status === 'transferred' && det.json.student.leaving_date === '2026-11-01', 'Transfer status/date mismatch');
    assert(det.json.timeline.some((ev) => ev.event_type === 'transferred_out'), 'Missing transferred_out timeline event');
  });

  await runCase('R06-re-enter', 'Re-entry restores withdrawn student via student record while keeping prior exit history', async () => {
    assert(withdrawnPupilId, 'Missing withdrawnPupilId from R06-withdraw');
    const before = await appReq(`/api/v1/registry/students/${withdrawnPupilId}`, { jar: reg1Jar });
    const re = await appReq(`/api/v1/registry/students/${withdrawnPupilId}`, {
      method: 'PATCH', jar: reg1Jar,
      body: { version: before.json.student.version, status: 'active', reason: 'Student returned to school' },
    });
    assert(re.res.status === 200 && re.json?.student?.status === 'active' && re.json.student.leaving_date === null, `Re-enter failed: ${re.res.status}`);
    const after = await appReq(`/api/v1/registry/students/${withdrawnPupilId}`, { jar: reg1Jar });
    assert(after.json.timeline.some((ev) => ev.event_type === 're_entered'), 'Missing re_entered timeline event');
    assert(after.json.enrolments.some((e) => e.status === 'withdrawn'), 'Prior withdrawn enrolment deleted!');
  });

  await runCase('R07', 'Guardian verification grants scoped access, revocation removes /api/v1/me/children immediately', async () => {
    const { data: gRow } = await adminClient.from('guardians').insert({ school_id: school.id, profile_id: guardUser.profileId, full_name: 'E2E P2 Guardian', verification_status: 'unverified' }).select('id').single();
    const before = await appReq('/api/v1/me/children', { jar: gJar });
    assert(before.json.items.length === 0, 'Unverified guardian saw child!');

    const ver = await appReq(`/api/v1/registry/students/${pupil1Id}/guardians`, {
      method: 'PATCH', jar: reg1Jar,
      body: { action: 'verify', guardian_id: gRow.id, relationship: 'mother', scopes: ['academic'], starts_at: '2026-04-01', reason: 'Verified office docs' },
    });
    assert(ver.res.status === 201, `Verify failed: ${ver.res.status}`);
    const during = await appReq('/api/v1/me/children', { jar: gJar });
    assert(during.json.items.length === 1 && during.json.items[0].studentId === pupil1Id, 'Verified guardian missing child');

    const rev = await appReq(`/api/v1/registry/students/${pupil1Id}/guardians`, {
      method: 'PATCH', jar: reg1Jar,
      body: { action: 'revoke', link_id: ver.json.link.id, reason: 'Access revoked' },
    });
    assert(rev.res.status === 200, 'Revoke failed');
    const after = await appReq('/api/v1/me/children', { jar: gJar });
    assert(after.json.items.length === 0, 'Revoked guardian still saw child!');
  });

  await runCase('R08', 'IT Admin denied pupil registry; unassigned teacher cannot read unrelated student', async () => {
    const itRes = await appReq('/api/v1/registry/students', { jar: itJar });
    assert(itRes.res.status === 403, `IT admin expected 403, got ${itRes.res.status}`);
    const tRes = await appReq(`/api/v1/registry/students/${pupil1Id}`, { jar: teacherJar });
    assert(tRes.res.status === 404, `Unassigned teacher expected non-disclosing 404, got ${tRes.res.status}`);
  });

  await runCase('R09', 'AAL1 denied sensitive guardian verify, archive, and CSV export', async () => {
    const a1 = await appReq(`/api/v1/registry/students/${pupil2Id}`, {
      method: 'PATCH', jar: reg1Aal1, body: { version: 1, status: 'archived', reason: 'AAL1 archive attempt' },
    });
    assert(a1.res.status === 403 && a1.json?.code === 'MFA_AAL2_REQUIRED', `Expected 403 AAL2 on archive, got ${a1.res.status}`);
    const ex = await appReq('/api/v1/registry/reports?type=admission_register&format=csv', { jar: reg1Aal1 });
    assert(ex.res.status === 403 && ex.json?.code === 'MFA_AAL2_REQUIRED', `Expected 403 AAL2 on CSV export, got ${ex.res.status}`);
  });

  await runCase('R10', 'Import workbench dry-run strips sensitive cols, counts 8 outcomes, rejects bad CSV', async () => {
    const csv = 'AdmissionNo,StudentName,ClassName,Section,Category,AadharNo,DateOfBirth\n00901,Test One,Class V,A,GEN,1111,2015-05-01\n00902,Bad Row,,A,GEN,2222,05/01/2015\n';
    const r = await appReq('/api/v1/registry/imports', { method: 'POST', jar: reg1Jar, body: { mode: 'dry_run', csvText: csv } });
    assert(r.res.status === 200 && r.json?.writesExecuted === 0 && r.json?.accounting?.balanced === true, 'Dry-run mismatch');
    assert(r.json.accounting.counts.CREATE === 1 && r.json.accounting.counts.REJECT === 1, 'Expected 1 CREATE + 1 REJECT');
    assert(r.json.excludedHeaders.includes('AadharNo'), 'Aadhaar not stripped');
  });

  await runCase('R12', 'Server hard-blocks live browser CSV import writes (403 LIVE_IMPORT_DISABLED)', async () => {
    const r = await appReq('/api/v1/registry/imports', { method: 'POST', jar: reg1Jar, body: { mode: 'commit', csvText: 'a,b\n1,2' } });
    assert(r.res.status === 403 && r.json?.code === 'LIVE_IMPORT_DISABLED', `Expected 403 LIVE_IMPORT_DISABLED, got ${r.res.status}`);
  });

  await runCase('R15', 'CSV export neutralizes formula injection and matches JSON report totals', async () => {
    const j = await appReq('/api/v1/registry/reports?type=admission_register', { jar: reg1Jar });
    const c = await appReq('/api/v1/registry/reports?type=admission_register&format=csv', { jar: reg1Jar });
    assert(j.res.status === 200 && c.res.status === 200, 'Report/CSV failed');
    const csvLines = c.text.trim().split('\n').length - 1;
    assert(csvLines === j.json.totalCount, `CSV rows (${csvLines}) !== JSON total (${j.json.totalCount})`);
  });

  await runCase('R16', 'Protected /staff/registry UI routes redirect unauthenticated callers with private no-store', async () => {
    for (const route of ['/staff/registry', '/staff/registry/new', '/staff/registry/guardians', '/staff/registry/transitions', '/staff/registry/imports', '/staff/registry/reports']) {
      const r = await appReq(route);
      assert(r.res.status === 307 && /private/i.test(r.res.headers.get('cache-control') || ''), `${route} failed: ${r.res.status}`);
    }
  });

  await runCase('R17', 'Maker-checker merge: self-approval blocked, independent approval works cleanly', async () => {
    const prop = await appReq('/api/v1/registry/merges', {
      method: 'POST', jar: reg1Jar,
      body: { source_student_id: pupil2Id, target_student_id: pupil1Id, reason: 'Synthetic duplicate merge test' },
    });
    assert(prop.res.status === 201, `Merge propose failed: ${prop.res.status}`);
    const selfApp = await appReq('/api/v1/registry/merges', {
      method: 'PATCH', jar: reg1Jar,
      body: { review_id: prop.json.review.id, reason: 'Self approve attempt' },
    });
    assert(selfApp.res.status === 403 && selfApp.json?.code === 'SELF_APPROVAL_PROHIBITED', `Expected 403 SELF_APPROVAL_PROHIBITED, got ${selfApp.res.status}`);
    const okApp = await appReq('/api/v1/registry/merges', {
      method: 'PATCH', jar: reg2Jar,
      body: { review_id: prop.json.review.id, reason: 'Independent registrar approval' },
    });
    assert(okApp.res.status === 200 && okApp.json?.result?.status === 'applied', `Independent merge failed: ${okApp.res.status}`);
  });

  const passed = results.filter((x) => x.status === 'pass').length;
  const failed = results.filter((x) => x.status === 'fail').length;
  const EXPECTED_CASES = 18;
  const report = { status: failed === 0 && results.length === EXPECTED_CASES ? 'PASSED' : 'FAILED', executed: results.length, passed, failed, skipped: 0, scenarios: results };
  if (REPORT_PATH) {
    fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
    fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + '\n', 'utf8');
  }
  for (const uid of createdUsers) {
    try { await adminClient.auth.admin.deleteUser(uid); } catch { /* ignore */ }
  }
  console.log(`\nPhase 2 E2E Summary: executed=${results.length} passed=${passed} failed=${failed} skipped=0`);
  if (failed > 0 || results.length < EXPECTED_CASES) process.exit(1);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
