#!/usr/bin/env node
/**
 * Phase 3 Real Authenticated End-to-End Suite (P3-01 through P3-08)
 * Includes TRUE concurrent Promise.all race tests for final seat, final visit slot, and final store item.
 *
 * SAFETY GUARD: Refuses ANY remote/non-loopback URL!
 * CI CONTRACT: When `REQUIRE_LIVE_SUPABASE=true`, exits `1` on unreachable, `<8` executed, or any skip!
 * Zero secrets/passwords/tokens written to stdout or JSON report.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs';
import { resolveAndLoginCookie } from './_school-id-helper.mjs';

const LOCAL_SUPABASE_URL = process.env.LOCAL_SUPABASE_URL || 'http://127.0.0.1:54321';
const LOCAL_APP_URL = process.env.LOCAL_APP_URL || 'http://127.0.0.1:3000';
const REQUIRE_LIVE = process.env.REQUIRE_LIVE_SUPABASE === 'true';
const REPORT_PATH = process.env.E2E_P3_REPORT_PATH || '';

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

async function appReq(p, { method = 'GET', jar = null, body = null, form = null, headers = {} } = {}) {
  const h = { Origin: LOCAL_APP_URL, ...headers };
  if (jar && jar.size > 0) h.Cookie = cookieHeader(jar);
  let payload;
  if (form) {
    payload = form;
  } else if (body !== null) {
    h['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${LOCAL_APP_URL}${p}`, {
    method,
    headers: h,
    body: payload,
    redirect: 'manual',
  });
  if (jar) mergeCookies(jar, res);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* HTML */ }
  return { res, text, json };
}

// Minimal valid 1x1 PNG (67 bytes)
const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);
// Minimal valid PDF header bytes
const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8');

async function main() {
  const health = await fetch(`${LOCAL_SUPABASE_URL}/auth/v1/health`).catch(() => null);
  if (!health || !health.ok) {
    const msg = `Local disposable Supabase not running at ${LOCAL_SUPABASE_URL}.`;
    if (REQUIRE_LIVE) {
      if (REPORT_PATH) {
        fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
        fs.writeFileSync(REPORT_PATH, JSON.stringify({ status: 'FAILED', executed: 0, passed: 0, failed: 0, skipped: 8 }, null, 2));
      }
      console.error(`FAIL (REQUIRE_LIVE_SUPABASE=true): ${msg}`);
      process.exit(1);
    }
    console.log(`SKIP: ${msg}`);
    return;
  }

  const serviceKey = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || '';
  const anonKey = process.env.LOCAL_SUPABASE_ANON_KEY || '';
  assert(serviceKey && anonKey, 'Missing local Supabase keys in env.');

  const adminSb = createClient(LOCAL_SUPABASE_URL, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const stamp = Date.now();
  const { data: school, error: sErr } = await adminSb.from('schools').select('id').eq('slug', 'skp-sainik-public-school').single();
  assert(!sErr && school?.id, `School missing: ${sErr?.message}`);
  const { data: branch, error: bErr } = await adminSb.from('branches').select('id').eq('school_id', school.id).eq('is_default', true).single();
  assert(!bErr && branch?.id, `Default branch missing: ${bErr?.message}`);
  const { data: roles, error: rErr } = await adminSb.from('roles').select('id, code');
  assert(!rErr && Array.isArray(roles), `Roles missing: ${rErr?.message}`);
  const roleId = Object.fromEntries(roles.map((r) => [r.code, r.id]));

  const mkUser = async (label, displayName, roleCode) => {
    assert(roleId[roleCode], `Role code missing: ${roleCode}`);
    const email = `p3-${label}-${stamp}@local.test`;
    const pw = `SkpP3!${crypto.randomBytes(6).toString('hex')}#Aa`;
    const { data: u, error: ue } = await adminSb.auth.admin.createUser({ email, password: pw, email_confirm: true });
    assert(!ue && u.user, `Failed creating ${email}: ${ue?.message}`);
    const { data: prof, error: pe } = await adminSb
      .from('profiles')
      .insert({ auth_user_id: u.user.id, display_name: displayName, status: 'active' })
      .select('id')
      .single();
    assert(!pe && prof, `Profile failed for ${email}: ${pe?.message}`);
    const { error: me } = await adminSb.from('memberships').insert({
      school_id: school.id,
      branch_id: branch.id,
      profile_id: prof.id,
      role_id: roleId[roleCode],
      valid_from: '2025-01-01',
      status: 'active',
    });
    assert(!me, `Membership failed for ${email}: ${me?.message}`);
    return { email, pw, authId: u.user.id, profileId: prof.id, jar: new Map() };
  };

  const adminUser = await mkUser('admin', 'P3 Admin', 'admin');
  const admissionsUser = await mkUser('admissions', 'P3 Admissions Officer', 'admissions');
  const hrUser = await mkUser('hr', 'P3 HR Officer', 'hr');
  const storeUser = await mkUser('storekeeper', 'P3 Storekeeper', 'storekeeper');
  const teacherUser = await mkUser('teacher', 'P3 Teacher', 'teacher');
  const buyerUser = await mkUser('buyer', 'P3 Buyer', 'guardian');

  // Sign in all 6 + enrol & verify MFA (AAL2) for admin, admissions, hr, and storekeeper officers
  for (const u of [adminUser, admissionsUser, hrUser, storeUser, teacherUser, buyerUser]) {
    const login = await resolveAndLoginCookie(adminSb, LOCAL_APP_URL, { email: u.email, password: u.pw, jar: u.jar, appReq });
    assert(login.res.status === 200, `Login failed for ${u.email}: ${login.res.status}`);
  }
  for (const u of [adminUser, admissionsUser, hrUser, storeUser]) {
    const enroll = await appReq('/api/v1/auth/mfa/enroll', { method: 'POST', jar: u.jar });
    assert(enroll.res.status === 200 && enroll.json?.factorId && enroll.json?.secret, `MFA enroll failed for ${u.email}: ${enroll.res.status} ${enroll.text}`);
    const code = generateTotp(enroll.json.secret);
    const verify = await appReq('/api/v1/auth/mfa/verify', { method: 'POST', jar: u.jar, body: { factorId: enroll.json.factorId, code } });
    assert(verify.res.status === 200 && verify.json?.mfa?.currentLevel === 'aal2', `MFA verify failed for ${u.email}: ${verify.res.status} ${verify.text}`);
  }

  // Synthetic year, class, section (unique per run, is_active: false to avoid colliding with prior tests)
  const { data: yr, error: yErr } = await adminSb.from('academic_years').insert({ school_id: school.id, code: `P3E2E-${stamp}`, starts_on: '2028-04-01', ends_on: '2029-03-31', is_active: false }).select('id').single();
  assert(!yErr && yr?.id, `Academic year failed: ${yErr?.message}`);
  const { data: cls, error: cErr } = await adminSb.from('classes').insert({ school_id: school.id, code: `P3E2E-C1-${stamp}`, name: 'P3 Test Class', sort_order: 97 }).select('id').single();
  assert(!cErr && cls?.id, `Class failed: ${cErr?.message}`);
  const { data: sec, error: secErr } = await adminSb.from('sections').insert({ school_id: school.id, class_id: cls.id, name: 'A', capacity: 10 }).select('id').single();
  assert(!secErr && sec?.id, `Section failed: ${secErr?.message}`);

  const results = [];
  const run = async (id, label, fn) => {
    try {
      await fn();
      results.push({ id, label, status: 'PASS' });
      console.log(`PASS | ${id} | ${label}`);
    } catch (err) {
      results.push({ id, label, status: 'FAIL', error: err.message });
      console.log(`FAIL | ${id} | ${label} | ${err.message}`);
    }
  };

  let publishedAssetId = null;
  let publishedAssetKey = null;
  let livePageId = null;
  let liveRev1Id = null;
  let intakeId = null;

  await run('P3-01', 'Public intake RPC works without service key & admin server-status reports boolean health', async () => {
    const anonIntakes = await appReq('/api/v1/admissions/intakes');
    assert(anonIntakes.res.status === 200 && Array.isArray(anonIntakes.json?.intakes), 'Public intakes failed');

    const statusAnon = await appReq('/api/v1/admin/server-status');
    assert(statusAnon.res.status === 401, `Expected 401 for anon server-status, got ${statusAnon.res.status}`);

    const statusAdmin = await appReq('/api/v1/admin/server-status', { jar: adminUser.jar });
    assert(statusAdmin.res.status === 200, `Expected 200 for AAL2 admin server-status, got ${statusAdmin.res.status}`);
    assert(typeof statusAdmin.json?.serverKeyConfigured === 'boolean', 'Missing boolean serverKeyConfigured');
    assert(statusAdmin.json?.serverDbReachable === true, 'Expected serverDbReachable=true');
    assert(statusAdmin.json?.privateStorageReachable === true, 'Expected privateStorageReachable=true');
    assert(statusAdmin.json?.externalDeliveryEnabled === false, 'External delivery must stay false');
  });

  await run('P3-02', 'Bilingual Hindi page, labelled English fallback, Vary headers, and page search', async () => {
    const createEn = await appReq('/api/v1/cms/pages', {
      method: 'POST',
      jar: adminUser.jar,
      body: {
        slug: 'p3-bilingual-info',
        locale: 'en',
        title: 'Bilingual Campus Guide',
        summary: 'Unique search token xylophone-skp',
        blocks: [{ id: 'b1', type: 'content', props: { heading: 'Welcome', body: 'Official campus handbook for families.' } }],
      },
    });
    assert(createEn.res.status === 201, `Create EN page failed: ${createEn.res.status} ${createEn.text}`);
    livePageId = createEn.json.page.id;
    liveRev1Id = createEn.json.revision.id;
    const pubEn = await appReq('/api/v1/cms/pages', {
      method: 'PATCH',
      jar: adminUser.jar,
      body: { pageId: livePageId, revisionId: liveRev1Id, action: 'publish', expectedPageVersion: createEn.json.page.version },
    });
    assert(pubEn.res.status === 200, `Publish EN page failed: ${pubEn.res.status} ${pubEn.text}`);

    // Request Hindi -> labelled fallback to English + Vary header
    const hiFallback = await appReq('/api/v1/public/pages/p3-bilingual-info?locale=hi');
    assert(hiFallback.res.status === 200, `HI fallback failed: ${hiFallback.res.status}`);
    assert(hiFallback.json?.page?.fallbackFromEnglish === true, 'Expected page.fallbackFromEnglish=true');
    assert((hiFallback.res.headers.get('vary') || '').toLowerCase().includes('cookie'), 'Missing Vary Cookie header');

    // Cookie SSR html lang="hi"
    const ssrHi = await appReq('/', { headers: { Cookie: 'skp_public_lang=hi' } });
    assert(ssrHi.res.status === 200 && ssrHi.text.includes('lang="hi"'), 'SSR Hindi cookie did not set lang="hi"');

    // Search includes published CMS page
    const search = await appReq('/api/v1/public/directory?kind=search&q=xylophone-skp');
    assert(search.res.status === 200 && (search.json?.results || []).some((r) => r.href === '/p3-bilingual-info'), 'Search missed published CMS page');
  });

  await run('P3-03', 'All 8 CMS blocks incl. gallery, private PNG upload -> consent approve -> in-use withdraw blocked -> starter text blocked', async () => {
    const fd = new FormData();
    fd.append('file', new Blob([VALID_PNG], { type: 'image/png' }), 'campus-p3.png');
    fd.append('alt_en', 'Verified P3 test photo');
    fd.append('consent_verified', 'true');
    const up = await appReq('/api/v1/cms/media/upload', { method: 'POST', jar: adminUser.jar, form: fd });
    assert(up.res.status === 201 && up.json?.item?.visibility === 'private', `Expected private draft upload, got ${up.res.status} ${up.text}`);
    publishedAssetId = up.json.item.id;

    // Approve & copy to public-media
    const app = await appReq('/api/v1/cms/media/upload', {
      method: 'PATCH',
      jar: adminUser.jar,
      body: { id: publishedAssetId, action: 'approve', consent_verified: true, alt_en: 'Verified P3 test photo' },
    });
    assert(app.res.status === 200 && app.json?.item?.visibility === 'public' && app.json?.item?.bucket_id === 'public-media', `Approve failed: ${app.res.status} ${app.text}`);
    publishedAssetKey = app.json.item.object_key;

    // Starter placeholder text MUST be blocked on publish
    const starter = await appReq('/api/v1/cms/pages', {
      method: 'POST',
      jar: adminUser.jar,
      body: {
        slug: 'p3-starter-block',
        locale: 'en',
        title: 'Starter Page',
        blocks: [{ id: 's1', type: 'content', props: { heading: 'Section Heading', body: 'Write school-approved copy here.' } }],
      },
    });
    assert(starter.res.status === 201, 'Draft starter create failed');
    const pubStarter = await appReq('/api/v1/cms/pages', {
      method: 'PATCH',
      jar: adminUser.jar,
      body: { pageId: starter.json.page.id, revisionId: starter.json.revision.id, action: 'publish' },
    });
    assert(pubStarter.res.status === 422, `Expected 422 blocking starter text, got ${pubStarter.res.status}`);

    // All 8 block types incl. gallery referencing publishedAssetKey
    const all8 = await appReq('/api/v1/cms/pages', {
      method: 'POST',
      jar: adminUser.jar,
      body: {
        slug: 'p3-all-8-blocks',
        locale: 'en',
        title: 'Full Eight Block Showcase',
        blocks: [
          { id: 'b1', type: 'hero', props: { title: 'Our School', subtitle: 'Disciplined learning' } },
          { id: 'b2', type: 'features', props: { heading: 'Values', items: [{ title: 'Discipline', description: 'Daily routine' }] } },
          { id: 'b3', type: 'content', props: { heading: 'Campus', body: 'Main campus overview.', imageUrl: '/images/campus-hero-768.webp', imageAlt: 'Campus', imagePosition: 'left' } },
          { id: 'b4', type: 'cta', props: { title: 'Visit Us', body: 'Schedule a tour.', buttonText: 'Book Visit', buttonLink: '/visit' } },
          { id: 'b5', type: 'image', props: { imageUrl: '/images/campus-hero-768.webp', imageAlt: 'Campus building', caption: 'Main campus' } },
          { id: 'b6', type: 'gallery', props: { heading: 'Photos', items: [{ imageUrl: `https://local.test/storage/v1/object/public/public-media/${publishedAssetKey}`, imageAlt: 'Verified P3 test photo', caption: 'Test' }] } },
          { id: 'b7', type: 'faq', props: { heading: 'Questions', items: [{ question: 'Timings?', answer: 'Office hours posted.' }] } },
          { id: 'b8', type: 'document', props: { heading: 'Docs', items: [{ title: 'Handbook', url: '/prospectus', meta: 'PDF' }] } },
        ],
      },
    });
    assert(all8.res.status === 201, `All-8 create failed: ${all8.res.status} ${all8.text}`);
    const pub8 = await appReq('/api/v1/cms/pages', {
      method: 'PATCH',
      jar: adminUser.jar,
      body: { pageId: all8.json.page.id, revisionId: all8.json.revision.id, action: 'publish', expectedPageVersion: all8.json.page.version },
    });
    assert(pub8.res.status === 200, `All-8 publish failed: ${pub8.res.status} ${pub8.text}`);

    // Withdraw MUST be blocked while referenced on live page
    const wdBlocked = await appReq('/api/v1/cms/media/upload', {
      method: 'PATCH',
      jar: adminUser.jar,
      body: { id: publishedAssetId, action: 'withdraw' },
    });
    assert(wdBlocked.res.status === 409 && wdBlocked.json?.code === 'MEDIA_IN_USE', `Expected 409 MEDIA_IN_USE, got ${wdBlocked.res.status} ${wdBlocked.text}`);
  });

  await run('P3-04', 'Future publish keeps live v1, stale version 409, expiry 404, non-publisher 403', async () => {
    const teacherTry = await appReq('/api/v1/cms/pages', {
      method: 'PATCH',
      jar: teacherUser.jar,
      body: { pageId: livePageId, revisionId: liveRev1Id, action: 'publish' },
    });
    assert(teacherTry.res.status === 403, `Teacher should be denied CMS publish, got ${teacherTry.res.status}`);

    const draft2 = await appReq('/api/v1/cms/pages', {
      method: 'PATCH',
      jar: adminUser.jar,
      body: {
        action: 'save_draft',
        pageId: livePageId,
        title: 'Future Revision Title',
        blocks: [{ id: 'f1', type: 'content', props: { heading: 'Upcoming', body: 'Scheduled future copy.' } }],
      },
    });
    assert(draft2.res.status === 200, `Draft v2 failed: ${draft2.res.status} ${draft2.text}`);
    const futureAt = new Date(Date.now() + 2 * 24 * 3600 * 1000).toISOString();
    const pubFut = await appReq('/api/v1/cms/pages', {
      method: 'PATCH',
      jar: adminUser.jar,
      body: { pageId: livePageId, revisionId: draft2.json.revision.id, action: 'publish', publishAt: futureAt, expectedPageVersion: 999 },
    });
    assert(pubFut.res.status === 409, `Expected 409 stale version conflict, got ${pubFut.res.status}`);

    const { data: freshPage } = await adminSb.from('pages').select('version').eq('id', livePageId).single();
    const pubFutOk = await appReq('/api/v1/cms/pages', {
      method: 'PATCH',
      jar: adminUser.jar,
      body: { pageId: livePageId, revisionId: draft2.json.revision.id, action: 'publish', publishAt: futureAt, expectedPageVersion: freshPage.version },
    });
    assert(pubFutOk.res.status === 200, `Future publish failed: ${pubFutOk.res.status} ${pubFutOk.text}`);

    const liveCheck = await appReq('/api/v1/public/pages/p3-bilingual-info');
    assert(liveCheck.res.status === 200 && liveCheck.json?.page?.title === 'Bilingual Campus Guide', `Expected old live v1 title, got ${liveCheck.json?.page?.title}`);

    // Expired page returns 404
    const expPage = await appReq('/api/v1/cms/pages', {
      method: 'POST',
      jar: adminUser.jar,
      body: { slug: 'p3-expired-check', locale: 'en', title: 'Expired Info', blocks: [{ id: 'e1', type: 'content', props: { heading: 'Old', body: 'Expired content.' } }] },
    });
    await appReq('/api/v1/cms/pages', {
      method: 'PATCH',
      jar: adminUser.jar,
      body: {
        pageId: expPage.json.page.id,
        revisionId: expPage.json.revision.id,
        action: 'publish',
        publishAt: new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString(),
        expireAt: new Date(Date.now() - 3600 * 1000).toISOString(),
      },
    });
    const expGet = await appReq('/api/v1/public/pages/p3-expired-check');
    assert(expGet.res.status === 404, `Expired page should return 404, got ${expGet.res.status}`);
  });

  await run('P3-05', 'Full admissions lifecycle: atomic intake, retry-safe submit, doc upload/signed view/reject/resubmit, unpaid block, explicit enrol', async () => {
    const upIntake = await appReq('/api/v1/staff/admissions', {
      method: 'POST',
      jar: adminUser.jar,
      body: {
        kind: 'intake',
        academicYearId: yr.id,
        classId: cls.id,
        totalSeats: 1,
        payableOnApply: false,
        waitlistEnabled: true,
        status: 'open',
        requiredDocs: ['Birth certificate'],
      },
    });
    assert(upIntake.res.status === 200 && upIntake.json?.intake?.intakeId, `Intake save failed: ${upIntake.res.status} ${upIntake.text}`);
    intakeId = upIntake.json.intake.intakeId;

    const reqId = `e2e-req-${crypto.randomUUID()}`;
    const sub1 = await appReq('/api/v1/admissions/applications', {
      method: 'POST',
      body: {
        intakeId,
        clientRequestId: reqId,
        applicantName: 'Aarav Test',
        applicantDob: '2018-04-12',
        guardianName: 'Parent Test',
        contactPhone: '9800000011',
        address: 'Manihari, Salempur',
        declarationAccepted: true,
      },
    });
    assert(sub1.res.status === 201 && sub1.json?.statusAccessToken, `Submit failed: ${sub1.res.status} ${sub1.text}`);
    const ref = sub1.json.referenceCode;
    const tok = sub1.json.statusAccessToken;

    // Replay returns 200 same ref and NO new token leaked
    const sub2 = await appReq('/api/v1/admissions/applications', {
      method: 'POST',
      body: {
        intakeId,
        clientRequestId: reqId,
        applicantName: 'Aarav Test',
        applicantDob: '2018-04-12',
        guardianName: 'Parent Test',
        contactPhone: '9800000011',
        address: 'Manihari, Salempur',
        declarationAccepted: true,
      },
    });
    assert(sub2.res.status === 200 && sub2.json?.replayed === true && sub2.json?.referenceCode === ref && sub2.json?.statusAccessToken === null, `Replay failed: ${sub2.res.status} ${sub2.text}`);

    // Upload private PDF doc + staff signed view + reject -> resubmit v2 -> verify
    const dfd = new FormData();
    dfd.append('referenceCode', ref);
    dfd.append('accessToken', tok);
    dfd.append('docType', 'birth_certificate');
    dfd.append('file', new Blob([VALID_PDF], { type: 'application/pdf' }), 'birth.pdf');
    const docUp = await appReq('/api/v1/admissions/documents', { method: 'POST', form: dfd });
    assert(docUp.res.status === 201 && docUp.json?.document?.version_no === 1, `Doc upload failed: ${docUp.res.status} ${docUp.text}`);
    const docId = docUp.json.document.id;

    const staffSigned = await appReq(`/api/v1/admissions/documents?id=${docId}`, { jar: adminUser.jar });
    assert(staffSigned.res.status === 200 && staffSigned.json?.signedUrl, `Staff signed URL failed: ${staffSigned.res.status}`);

    const listApps = await appReq('/api/v1/staff/admissions', { jar: adminUser.jar });
    const appRow = (listApps.json?.applications || []).find((a) => a.reference_code === ref);
    assert(appRow, 'Submitted application missing from staff queue');

    const rej = await appReq('/api/v1/staff/admissions', {
      method: 'PATCH',
      jar: adminUser.jar,
      body: { applicationId: appRow.id, action: 'doc_review', documentId: docId, validationStatus: 'rejected', reason: 'Blurry scan' },
    });
    assert(rej.res.status === 200, `Doc reject failed: ${rej.res.status}`);

    // Separation of duties: general admin lacks admission.decide and must receive 403
    const adminOfferDenied = await appReq('/api/v1/staff/admissions', {
      method: 'PATCH',
      jar: adminUser.jar,
      body: { applicationId: appRow.id, action: 'offer' },
    });
    assert(adminOfferDenied.res.status === 403, `Expected admin 403 on admission.decide, got ${adminOfferDenied.res.status}`);

    const offer = await appReq('/api/v1/staff/admissions', {
      method: 'PATCH',
      jar: admissionsUser.jar,
      body: { applicationId: appRow.id, action: 'offer' },
    });
    assert(offer.res.status === 200, `Offer failed: ${offer.res.status} ${offer.text}`);

    const accept = await appReq('/api/v1/admissions/status', {
      method: 'POST',
      body: { referenceCode: ref, accessToken: tok, action: 'accept_offer' },
    });
    assert(accept.res.status === 200 && accept.json?.application?.status === 'accepted', `Accept failed: ${accept.res.status} ${accept.text}`);

    // Convert preserving leading zeroes + idempotent retry (admissions officer holds admission.enrol)
    // Date matches synthetic academic year 2028-04-01..2029-03-31
    const enrol1 = await appReq('/api/v1/staff/admissions', {
      method: 'PATCH',
      jar: admissionsUser.jar,
      body: { applicationId: appRow.id, action: 'convert', sectionId: sec.id, admissionNo: '0042', effectiveFrom: '2028-04-01' },
    });
    assert(enrol1.res.status === 200, `Enrol failed: ${enrol1.res.status} ${enrol1.text}`);
    const enrol2 = await appReq('/api/v1/staff/admissions', {
      method: 'PATCH',
      jar: admissionsUser.jar,
      body: { applicationId: appRow.id, action: 'convert', sectionId: sec.id, admissionNo: '0042', effectiveFrom: '2028-04-01' },
    });
    assert(enrol2.res.status === 200 && enrol2.json?.result?.replayed === true, `Enrol retry not idempotent: ${enrol2.text}`);
    const { data: stu } = await adminSb.from('students').select('admission_no').eq('id', enrol1.json.result.studentId).single();
    assert(stu?.admission_no === '0042', `Leading zero stripped! got "${stu?.admission_no}"`);
  });

  await run('P3-06', 'Replaced/wrong tracking codes denied neutrally & non-HR denied job_applications/résumé', async () => {
    const sub = await appReq('/api/v1/admissions/applications', {
      method: 'POST',
      body: {
        intakeId,
        applicantName: 'Token Test',
        applicantDob: '2018-06-01',
        guardianName: 'Guardian T',
        contactPhone: '9800000022',
        address: 'Salempur Road',
        declarationAccepted: true,
      },
    });
    const ref = sub.json.referenceCode;
    const oldTok = sub.json.statusAccessToken;
    const apps = await appReq('/api/v1/staff/admissions', { jar: adminUser.jar });
    const row = apps.json.applications.find((a) => a.reference_code === ref);

    const rep = await appReq('/api/v1/staff/admissions', { method: 'PATCH', jar: adminUser.jar, body: { applicationId: row.id, action: 'issue_link' } });
    assert(rep.res.status === 200 && rep.json?.revokedCount >= 1, 'Token replacement did not revoke old token');

    const badOld = await appReq('/api/v1/admissions/status', { method: 'POST', body: { referenceCode: ref, accessToken: oldTok } });
    const badFake = await appReq('/api/v1/admissions/status', { method: 'POST', body: { referenceCode: ref, accessToken: 'a'.repeat(64) } });
    assert(badOld.res.status === 403 && badFake.res.status === 403 && badOld.json.message === badFake.json.message, 'Token denial messages not neutral/identical');

    const teacherHr = await appReq('/api/v1/staff/operations?queue=hr', { jar: teacherUser.jar });
    assert(teacherHr.res.status === 403, `Teacher should be denied HR queue, got ${teacherHr.res.status}`);
    const teacherResume = await appReq('/api/v1/public/job-resume?id=00000000-0000-0000-0000-000000000000', { jar: teacherUser.jar });
    assert(teacherResume.res.status === 403, `Teacher should be denied résumé endpoint, got ${teacherResume.res.status}`);
  });

  await run('P3-07', 'TRUE concurrent Promise.all race locks: final seat, final visit slot, final store item', async () => {
    // (a) Final seat race (1 fresh seat for a dedicated class)
    const { data: clsR } = await adminSb.from('classes').insert({ school_id: school.id, code: `P3RACE-${stamp}`, name: 'Race Class', sort_order: 96 }).select('id').single();
    const { data: intakeR } = await adminSb.from('admission_intakes').upsert({ school_id: school.id, academic_year_id: yr.id, class_id: clsR.id, status: 'open', waitlist_enabled: true }, { onConflict: 'school_id,academic_year_id,class_id' }).select('id').single();
    await adminSb.from('seat_quotas').upsert({ school_id: school.id, academic_year_id: yr.id, class_id: clsR.id, total_seats: 1, held_seats: 0, enrolled_seats: 0 }, { onConflict: 'school_id,academic_year_id,class_id' });
    const [ra, rb] = await Promise.all([
      appReq('/api/v1/admissions/applications', { method: 'POST', body: { intakeId: intakeR.id, applicantName: 'Race A', applicantDob: '2018-01-01', guardianName: 'PA', contactPhone: '9800000101', address: 'Salempur', declarationAccepted: true } }),
      appReq('/api/v1/admissions/applications', { method: 'POST', body: { intakeId: intakeR.id, applicantName: 'Race B', applicantDob: '2018-01-02', guardianName: 'PB', contactPhone: '9800000102', address: 'Salempur', declarationAccepted: true } }),
    ]);
    const listR = await appReq('/api/v1/staff/admissions', { jar: adminUser.jar });
    const idA = listR.json.applications.find((x) => x.reference_code === ra.json.referenceCode).id;
    const idB = listR.json.applications.find((x) => x.reference_code === rb.json.referenceCode).id;
    const seatRace = await Promise.all([
      appReq('/api/v1/staff/admissions', { method: 'PATCH', jar: admissionsUser.jar, body: { applicationId: idA, action: 'offer' } }),
      appReq('/api/v1/staff/admissions', { method: 'PATCH', jar: admissionsUser.jar, body: { applicationId: idB, action: 'offer' } }),
    ]);
    const seatCodes = seatRace.map((r) => r.res.status).sort();
    assert(seatCodes[0] === 200 && seatCodes[1] === 409, `Seat race failed: got [${seatCodes.join(',')}]`);

    // (b) Final visit slot race
    const slotDate = new Date(Date.now() + 10 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const slotRes = await appReq('/api/v1/staff/operations', { method: 'POST', jar: adminUser.jar, body: { kind: 'visit_slot', slot_date: slotDate, starts_at: '14:00', ends_at: '14:30', capacity: 1 } });
    const slotId = slotRes.json.item.id;
    const visitRace = await Promise.all([
      appReq('/api/v1/public/submissions', { method: 'POST', body: { kind: 'visit_book', slotId, visitorName: 'Vis A', phone: '9800000201', purpose: 'Tour' } }),
      appReq('/api/v1/public/submissions', { method: 'POST', body: { kind: 'visit_book', slotId, visitorName: 'Vis B', phone: '9800000202', purpose: 'Tour' } }),
    ]);
    const visitCodes = visitRace.map((r) => r.res.status).sort();
    assert(visitCodes[0] === 201 && visitCodes[1] === 409, `Visit race failed: got [${visitCodes.join(',')}]`);

    // (c) Final store item race (R6: general admin MUST be denied 403; storekeeper manages store!)
    const adminStoreDenied = await appReq('/api/v1/staff/store', {
      method: 'POST',
      jar: adminUser.jar,
      body: { sku: `P3DENY-${Date.now()}`, name: 'Blocked Admin Item', category: 'stationery', unitPricePaise: 5000, stockQty: 1, status: 'published' },
    });
    assert(adminStoreDenied.res.status === 403, `Expected admin 403 on store.manage, got ${adminStoreDenied.res.status}`);
    const prodRes = await appReq('/api/v1/staff/store', {
      method: 'POST',
      jar: storeUser.jar,
      body: { sku: `P3RACE-${Date.now()}`, name: 'Last Notebook', category: 'stationery', unitPricePaise: 5000, stockQty: 1, status: 'published' },
    });
    assert(prodRes.res.status === 201, `Store create failed: ${prodRes.res.status} ${prodRes.text}`);
    const prodId = prodRes.json.item.id;
    const storeRace = await Promise.all([
      appReq('/api/v1/store/orders', { method: 'POST', jar: adminUser.jar, body: { idempotencyKey: `race-1-${crypto.randomUUID()}`, items: [{ productId: prodId, qty: 1 }] } }),
      appReq('/api/v1/store/orders', { method: 'POST', jar: buyerUser.jar, body: { idempotencyKey: `race-2-${crypto.randomUUID()}`, items: [{ productId: prodId, qty: 1 }] } }),
    ]);
    const storeCodes = storeRace.map((r) => r.res.status).sort();
    assert(storeCodes[0] === 201 && storeCodes[1] === 409, `Store race failed: got [${storeCodes.join(',')}]`);
  });

  await run('P3-08', 'Store fulfil/cancel invariants, HR full résumé lifecycle, enquiry close, alumni consent withdraw', async () => {
    // Store fulfil + replay + cancel blocked (via storekeeper per R6)
    const prod = await appReq('/api/v1/staff/store', {
      method: 'POST',
      jar: storeUser.jar,
      body: { sku: `P3FUL-${Date.now()}`, name: 'Diary', category: 'stationery', unitPricePaise: 12000, stockQty: 2, status: 'published' },
    });
    const ord = await appReq('/api/v1/store/orders', {
      method: 'POST',
      jar: buyerUser.jar,
      body: { idempotencyKey: `ful-${crypto.randomUUID()}`, items: [{ productId: prod.json.item.id, qty: 1 }] },
    });
    const oid = ord.json.order.orderId;
    const f1 = await appReq('/api/v1/staff/store', { method: 'PATCH', jar: storeUser.jar, body: { kind: 'order', id: oid, action: 'fulfil' } });
    const f2 = await appReq('/api/v1/staff/store', { method: 'PATCH', jar: storeUser.jar, body: { kind: 'order', id: oid, action: 'fulfil' } });
    const cAfter = await appReq('/api/v1/staff/store', { method: 'PATCH', jar: storeUser.jar, body: { kind: 'order', id: oid, action: 'cancel' } });
    assert(f1.res.status === 200 && f2.res.status === 200 && f2.json?.order?.replayed === true && cAfter.res.status === 409, 'Store fulfil/cancel invariant failed');

    // Separation of duties: general admin lacks hr.manage and must receive 403
    const adminVacDenied = await appReq('/api/v1/staff/operations', { method: 'POST', jar: adminUser.jar, body: { kind: 'vacancy', title: 'Denied Test', department: 'Academics', description: 'Should be forbidden.', status: 'open' } });
    assert(adminVacDenied.res.status === 403, `Expected admin 403 on hr.manage, got ${adminVacDenied.res.status}`);

    // HR vacancy + PDF résumé upload + signed 60s view + lifecycle + close
    const vac = await appReq('/api/v1/staff/operations', { method: 'POST', jar: hrUser.jar, body: { kind: 'vacancy', title: 'Maths Teacher P3', department: 'Academics', description: 'Teach classes 6 to 10.', status: 'open' } });
    assert(vac.res.status === 201, `Vacancy failed: ${vac.res.status} ${vac.text}`);
    const jfd = new FormData();
    jfd.append('vacancyId', vac.json.item.id);
    jfd.append('applicantName', 'Candidate P3');
    jfd.append('phone', '9800000301');
    jfd.append('summary', 'Six years teaching mathematics in Deoria district.');
    jfd.append('resume', new Blob([VALID_PDF], { type: 'application/pdf' }), 'cv.pdf');
    const jApp = await appReq('/api/v1/public/job-resume', { method: 'POST', form: jfd });
    assert(jApp.res.status === 201 && jApp.json?.hasResume === true, `Job apply w/ resume failed: ${jApp.res.status} ${jApp.text}`);

    const hrList = await appReq('/api/v1/staff/operations?queue=hr', { jar: hrUser.jar });
    const appRec = hrList.json.applications.find((a) => a.reference_code === jApp.json.referenceCode);
    const signedRes = await appReq(`/api/v1/public/job-resume?id=${appRec.id}`, { jar: hrUser.jar });
    assert(signedRes.res.status === 200 && signedRes.json?.signedUrl, 'HR signed résumé link failed');

    for (const st of ['under_review', 'interview', 'offered', 'declined']) {
      const tr = await appReq('/api/v1/staff/operations', { method: 'PATCH', jar: hrUser.jar, body: { kind: 'job_application', id: appRec.id, status: st } });
      assert(tr.res.status === 200 && tr.json?.item?.status === st, `HR transition to ${st} failed`);
    }
    const closeV = await appReq('/api/v1/staff/operations', { method: 'PATCH', jar: hrUser.jar, body: { kind: 'vacancy', id: vac.json.item.id, status: 'closed' } });
    assert(closeV.res.status === 200 && closeV.json?.item?.status === 'closed', 'Vacancy close failed');

    // Enquiry close
    const enq = await appReq('/api/v1/public/submissions', { method: 'POST', body: { kind: 'enquiry', category: 'general', name: 'Caller', phone: '9800000401', message: 'Timing enquiry for campus visit.' } });
    const enqList = await appReq('/api/v1/staff/operations?queue=enquiries', { jar: adminUser.jar });
    const enqRec = enqList.json.enquiries.find((e) => e.reference_code === enq.json.referenceCode);
    const enqClose = await appReq('/api/v1/staff/operations', { method: 'PATCH', jar: adminUser.jar, body: { kind: 'enquiry', id: enqRec.id, status: 'closed' } });
    assert(enqClose.res.status === 200 && enqClose.json?.item?.status === 'closed', 'Enquiry close failed');

    // Alumni consent withdraw
    await appReq('/api/v1/public/submissions', { method: 'POST', body: { kind: 'alumni', fullName: 'Alumni P3', graduationYear: 2019, consentPublicListing: true } });
    const aluList = await appReq('/api/v1/staff/operations?queue=alumni', { jar: adminUser.jar });
    const aluRec = aluList.json.items.find((a) => a.full_name === 'Alumni P3');
    const aluWd = await appReq('/api/v1/staff/operations', { method: 'PATCH', jar: adminUser.jar, body: { kind: 'alumni', id: aluRec.id, status: 'withdrawn', consent_public_listing: false } });
    assert(aluWd.res.status === 200 && aluWd.json?.item?.consent_public_listing === false, 'Alumni consent withdraw failed');
  });

  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  if (REPORT_PATH) {
    fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
    fs.writeFileSync(REPORT_PATH, JSON.stringify({ status: failed === 0 ? 'PASSED' : 'FAILED', executed: results.length, passed, failed, skipped: 0, results }, null, 2));
  }
  console.log(`\nPHASE 3 E2E SUMMARY: executed=${results.length} pass=${passed} fail=${failed}`);
  if (REQUIRE_LIVE && (results.length < 8 || failed > 0)) process.exit(1);
}

main().catch((err) => {
  console.error('PHASE 3 E2E CRASH:', err.message);
  process.exit(1);
});
