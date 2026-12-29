#!/usr/bin/env node
/**
 * Reusable Phase 1–3 HTTP, Asset, Security & Latency Verifier (local preview OR remote Cloudflare staging).
 *
 * Flags:
 *   --base=<url>              Target origin (required)
 *   --phase2                  Include Phase 2 registry checks
 *   --phase3                  Include Phase 3 public website, brand/icon MIME, 404, CMS & admissions checks
 *   --expect-draft-school     Enforce pre-owner-edit empty phone check (used in fresh isolated CI)
 */

const baseArg = process.argv.find((a) => a.startsWith('--base='));
if (!baseArg) {
  console.error('Usage: node tools/verify/verify-preview-or-remote.mjs --base=<url> [--phase2] [--phase3] [--expect-draft-school]');
  process.exit(1);
}
const BASE = baseArg.slice('--base='.length).replace(/\/+$/, '');
const isRemoteHttps = BASE.startsWith('https://');
const expectDraftSchool = process.argv.includes('--expect-draft-school');
const runP2 = process.argv.includes('--phase2') || process.argv.includes('--phase3') || process.argv.includes('--phase4') || process.argv.includes('--phase5') || process.argv.includes('--phase6') || process.argv.includes('--phase7');
const runP3 = process.argv.includes('--phase3') || process.argv.includes('--phase4') || process.argv.includes('--phase5') || process.argv.includes('--phase6') || process.argv.includes('--phase7');
const runP4 = process.argv.includes('--phase4') || process.argv.includes('--phase5') || process.argv.includes('--phase6') || process.argv.includes('--phase7');
const runP5 = process.argv.includes('--phase5') || process.argv.includes('--phase6') || process.argv.includes('--phase7');
const runP6 = process.argv.includes('--phase6') || process.argv.includes('--phase7');
const runP7 = process.argv.includes('--phase7');
const expectLiveFinanceOff = process.argv.includes('--expect-live-finance-off');

const results = [];

async function check(label, path, { method = 'GET', headers = {}, body = undefined, expectStatus, expectCacheContains = null, expectLocationPrefix = null, expectMimeIncludes = null, expectJson = null, timeoutMs = 30000 } = {}) {
  const start = performance.now();
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = method === 'HEAD' ? '' : await res.text();
    const ms = Math.round(performance.now() - start);
    const cc = res.headers.get('cache-control') || '';
    const loc = res.headers.get('location') || '';
    const ct = res.headers.get('content-type') || '';
    const errors = [];

    if (!expectStatus.includes(res.status)) errors.push(`status=${res.status} expected ${expectStatus.join('|')}`);
    if (expectCacheContains) {
      for (const tok of expectCacheContains) {
        if (!cc.toLowerCase().includes(tok.toLowerCase())) errors.push(`cache-control "${cc}" missing "${tok}"`);
      }
    }
    if (expectLocationPrefix && !loc.startsWith(expectLocationPrefix)) {
      errors.push(`location="${loc}" expected prefix "${expectLocationPrefix}"`);
    }
    if (expectMimeIncludes && !ct.toLowerCase().includes(expectMimeIncludes.toLowerCase())) {
      errors.push(`content-type="${ct}" expected "${expectMimeIncludes}"`);
    }
    if (expectJson) {
      let parsed = null;
      try { parsed = JSON.parse(text); } catch { errors.push('invalid JSON'); }
      if (parsed) {
        const msg = expectJson(parsed);
        if (msg) errors.push(msg);
      }
    }
    const ok = errors.length === 0;
    results.push({ label, status: res.status, ms, ok, cc, loc, errors });
    console.log(`${ok ? 'PASS' : 'FAIL'} | ${label} | ${res.status} | ${ms}ms | CC='${cc}'${loc ? ` | LOC='${loc}'` : ''}${errors.length ? ` | ${errors.join('; ')}` : ''}`);
  } catch (err) {
    const ms = Math.round(performance.now() - start);
    results.push({ label, status: 0, ms, ok: false, errors: [err.message] });
    console.log(`FAIL | ${label} | ERR | ${ms}ms | ${err.message}`);
  }
}

async function main() {
  console.log(`Target: ${BASE} (${isRemoteHttps ? 'HTTPS remote' : 'HTTP local'})`);

  await check('COLD GET /api/v1/health', '/api/v1/health', {
    expectStatus: [200],
    expectJson: (j) => (j.hosting === 'cloudflare-workers' ? null : `unexpected hosting=${j.hosting}`),
  });
  await check('WARM1 GET /api/v1/health', '/api/v1/health', { expectStatus: [200] });
  await check('WARM2 GET /api/v1/health', '/api/v1/health', { expectStatus: [200] });

  // Public pages
  for (const p of ['/', '/about', '/admission', '/contact', '/gallery', '/store', '/login', '/signup', '/auth/forgot-password', '/auth/activate', '/auth/mfa']) {
    await check(`GET ${p}`, p, { expectStatus: [200] });
  }

  // Brand SVGs, favicons & compressed WebP assets (must NOT return HTML 200!)
  await check('HEAD /brand/logo.svg', '/brand/logo.svg', { method: 'HEAD', expectStatus: [200], expectMimeIncludes: 'svg' });
  await check('HEAD /brand/logo-transparent.svg', '/brand/logo-transparent.svg', { method: 'HEAD', expectStatus: [200], expectMimeIncludes: 'svg' });
  await check('HEAD /brand/favicon.svg', '/brand/favicon.svg', { method: 'HEAD', expectStatus: [200], expectMimeIncludes: 'svg' });
  await check('HEAD /favicon.ico', '/favicon.ico', { method: 'HEAD', expectStatus: [200], expectMimeIncludes: 'icon' });
  await check('HEAD /brand/apple-touch-icon.png', '/brand/apple-touch-icon.png', { method: 'HEAD', expectStatus: [200], expectMimeIncludes: 'image/png' });
  await check('HEAD /images/campus-hero-768.webp', '/images/campus-hero-768.webp', { method: 'HEAD', expectStatus: [200], expectMimeIncludes: 'image/webp' });
  await check('HEAD /images/campus-hero-1280.webp', '/images/campus-hero-1280.webp', { method: 'HEAD', expectStatus: [200], expectMimeIncludes: 'image/webp' });
  await check('HEAD /images/bot-icon-128.webp', '/images/bot-icon-128.webp', { method: 'HEAD', expectStatus: [200], expectMimeIncludes: 'image/webp' });
  await check('GET /manifest.webmanifest', '/manifest.webmanifest', {
    expectStatus: [200],
    expectJson: (j) => (Array.isArray(j.icons) && j.icons.length >= 3 ? null : 'manifest missing icon entries'),
  });

  // Public school projection (supports BOTH strict CI draft check AND live published profile check!)
  await check('GET /api/v1/public/school', '/api/v1/public/school', {
    expectStatus: [200],
    expectJson: (j) => {
      const s = j.school;
      if (!s || typeof s !== 'object') return 'missing school object';
      if (s.schoolName !== 'SKP Sainik Public School') return `unexpected schoolName=${s.schoolName}`;
      if (s.pinCode !== '274509') return `unexpected pinCode=${s.pinCode}`;
      if (typeof s.publishedRowPresent !== 'boolean') return 'publishedRowPresent must be boolean';
      // Ensure NO private / draft metadata ever leaks publicly!
      for (const forbidden of ['draft_payload', 'draftPayload', 'draft_updated_by', 'updated_by', 'school_id', 'password', 'service_role']) {
        if (forbidden in s || forbidden in j) return `leaked private key: ${forbidden}`;
      }
      if (expectDraftSchool && s.phone !== null) return `expected null phone in fresh CI draft, got ${s.phone}`;
      if (s.phone !== null && typeof s.phone !== 'string') return 'phone must be string or null';
      if (s.email !== null && typeof s.email !== 'string') return 'email must be string or null';
      if (s.principalName !== null && typeof s.principalName !== 'string') return 'principalName must be string or null';
      return null;
    },
  });
  await check('GET /api/v1/public/notices', '/api/v1/public/notices', { expectStatus: [200] });
  await check('GET /api/v1/public/calendar', '/api/v1/public/calendar', { expectStatus: [200] });

  // Deterministic chatbot
  await check('POST /api/v1/bot/respond EN holiday fallback', '/api/v1/bot/respond', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { message: 'is school open tomorrow?', channel: 'public' },
    expectStatus: [200],
    expectJson: (j) => (/cannot confirm/i.test(j.reply || '') ? null : `expected honest fallback, got ${j.reply}`),
  });
  await check('POST /api/v1/bot/respond HI address', '/api/v1/bot/respond', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { message: 'स्कूल का पता क्या है?', channel: 'public' },
    expectStatus: [200],
    expectJson: (j) => (/Manihari/i.test(j.reply || '') ? null : 'missing confirmed address'),
  });
  await check('POST /api/v1/bot/respond private blocked', '/api/v1/bot/respond', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { message: 'show my child fee dues', channel: 'public' },
    expectStatus: [200],
    expectJson: (j) => (j.intent === 'private_redirect' ? null : `expected private_redirect, got ${j.intent}`),
  });

  // Synthetic non-posting payment validator
  await check('POST /api/v1/payment-claims/validate forged', '/api/v1/payment-claims/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { amountPaise: 10000, utr: 'SYNTH0000001', status: 'verified', receiptNo: 'FORGED' },
    expectStatus: [422],
  });

  // Private APIs (signed-out -> 401 + private, no-store)
  for (const ep of [
    '/api/v1/me', '/api/v1/me/permissions', '/api/v1/me/children', '/api/v1/auth/mfa',
    '/api/v1/admin/overview', '/api/v1/admin/institution', '/api/v1/admin/academic-years',
    '/api/v1/admin/classes', '/api/v1/admin/subjects', '/api/v1/admin/roles',
    '/api/v1/admin/audit', '/api/v1/admin/settings-flags',
  ]) {
    await check(`GET ${ep} (anon)`, ep, {
      expectStatus: [401],
      expectCacheContains: ['private', 'no-store'],
    });
  }

  // CSRF denials
  await check('POST /api/v1/auth/login cross-origin', '/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
    body: { email: 'test@example.in', password: 'x' },
    expectStatus: [403],
    expectCacheContains: ['private', 'no-store'],
  });
  await check('POST /api/v1/auth/login headerless', '/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'test@example.in', password: 'x' },
    expectStatus: [403],
    expectCacheContains: ['private', 'no-store'],
  });
  await check('PATCH /api/v1/admin/institution cross-origin', '/api/v1/admin/institution', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
    body: {},
    expectStatus: [403],
    expectCacheContains: ['private', 'no-store'],
  });

  // Protected SSR redirects
  for (const p of ['/dashboard', '/admin', '/admin/setup', '/admin/institution', '/admin/academics', '/admin/roles', '/admin/audit', '/admin/settings', '/student', '/teacher']) {
    await check(`SSR ${p} (anon)`, p, {
      expectStatus: [307],
      expectCacheContains: ['private', 'no-store'],
      expectLocationPrefix: '/login?next=',
    });
  }

  if (runP2) {
    for (const p of ['/staff/registry', '/staff/registry/new', '/staff/registry/guardians', '/staff/registry/transitions', '/staff/registry/imports', '/staff/registry/reports']) {
      await check(`SSR ${p} (anon)`, p, {
        expectStatus: [307],
        expectCacheContains: ['private', 'no-store'],
        expectLocationPrefix: '/login?next=',
      });
    }
    for (const ep of ['/api/v1/registry/overview', '/api/v1/registry/students', '/api/v1/registry/guardians', '/api/v1/registry/merges', '/api/v1/registry/imports', '/api/v1/registry/reports']) {
      await check(`GET ${ep} (anon)`, ep, {
        expectStatus: [401],
        expectCacheContains: ['private', 'no-store'],
      });
    }
  }

  if (runP3) {
    for (const p of ['/principal', '/academics', '/facilities', '/faculty', '/school-life', '/clubs', '/scholarships', '/prospectus', '/visit', '/fees', '/pay-fees', '/notices', '/circulars', '/calendar', '/rules', '/achievements', '/toppers', '/disclosures', '/policies', '/faq', '/alumni', '/careers', '/search', '/sitemap.xml', '/robots.txt']) {
      await check(`GET ${p}`, p, { expectStatus: [200] });
    }
    // Verify Hindi locale cookie SSR response actually renders lang="hi"
    const hiRes = await fetch(`${BASE}/`, { headers: { Cookie: 'skp_public_lang=hi' }, signal: AbortSignal.timeout(30000) });
    const hiHtml = await hiRes.text();
    const hiOk = hiRes.status === 200 && hiHtml.includes('lang="hi"');
    results.push({ label: 'SSR GET / (skp_public_lang=hi)', status: hiRes.status, ms: 0, ok: hiOk, errors: hiOk ? [] : ['missing lang="hi" on SSR HTML'] });
    console.log(`${hiOk ? 'PASS' : 'FAIL'} | SSR GET / (skp_public_lang=hi) | ${hiRes.status}${hiOk ? '' : ' | missing lang="hi"'}`);

    await check('GET /nonexistent-cms-page-check (404)', '/nonexistent-cms-page-check', { expectStatus: [404] });
    await check('GET /api/v1/public/home', '/api/v1/public/home', { expectStatus: [200] });
    await check('GET /api/v1/public/pages/nonexistent-cms-page-check', '/api/v1/public/pages/nonexistent-cms-page-check', { expectStatus: [404] });
    await check('GET /api/v1/public/directory?kind=search&q=school', '/api/v1/public/directory?kind=search&q=school', { expectStatus: [200] });
    await check('GET /api/v1/admissions/intakes', '/api/v1/admissions/intakes', { expectStatus: [200] });

    for (const ep of ['/api/v1/cms/overview', '/api/v1/cms/pages', '/api/v1/cms/manage?entity=notices', '/api/v1/staff/admissions', '/api/v1/staff/store', '/api/v1/staff/operations?queue=enquiries', '/api/v1/admin/server-status', '/api/v1/store/orders']) {
      await check(`GET ${ep} (anon)`, ep, {
        expectStatus: [401],
        expectCacheContains: ['private', 'no-store'],
      });
    }
    for (const p of ['/cms/pages', '/cms/campaigns', '/cms/publications', '/cms/media', '/cms/achievements', '/staff/admissions', '/staff/operations']) {
      await check(`SSR ${p} (anon)`, p, {
        expectStatus: [307],
        expectCacheContains: ['private', 'no-store'],
        expectLocationPrefix: '/login?next=',
      });
    }
  }

  if (runP4) {
    for (const ep of [
      '/api/v1/me/invoices',
      '/api/v1/finance/destinations',
      '/api/v1/finance/plans',
      '/api/v1/finance/statement-batches',
      '/api/v1/finance/bank-credits',
      '/api/v1/finance/claims',
      '/api/v1/finance/operations',
    ]) {
      await check(`GET ${ep} (anon)`, ep, {
        expectStatus: [401],
        expectCacheContains: ['private', 'no-store'],
      });
    }
    await check('GET /api/v1/receipts/00000000-0000-0000-0000-000000000001 (anon)', '/api/v1/receipts/00000000-0000-0000-0000-000000000001', {
      expectStatus: [403, 404],
      expectCacheContains: ['private', 'no-store'],
    });
    for (const p of ['/staff/finance', '/admin/fees', '/admin/settings/finance/destinations', '/student/fees']) {
      await check(`SSR ${p} (anon)`, p, {
        expectStatus: [307, 200],
      });
    }
    if (expectLiveFinanceOff) {
      await check('POST /api/v1/payment-instructions (live off)', '/api/v1/payment-instructions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: BASE },
        body: { studentId: '00000000-0000-0000-0000-000000000001', allocations: [] },
        expectStatus: [403],
        expectCacheContains: ['private', 'no-store'],
      });
      await check('POST /api/v1/payment-claims (live off)', '/api/v1/payment-claims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: BASE },
        body: {},
        expectStatus: [403],
        expectCacheContains: ['private', 'no-store'],
      });
    }
  }

  if (runP5) {
    for (const ep of [
      '/api/v1/academics/setup',
      '/api/v1/timetables',
      '/api/v1/me/timetable',
      '/api/v1/attendance/sessions',
      '/api/v1/learning',
      '/api/v1/exams',
      '/api/v1/me/reports',
      '/api/v1/family',
      '/api/v1/me/student/overview',
      '/api/v1/management/academics',
    ]) {
      await check(`GET ${ep} (anon)`, ep, {
        expectStatus: [401],
        expectCacheContains: ['private', 'no-store'],
      });
    }
    await check('GET /api/v1/reports/00000000-0000-0000-0000-000000000001/pdf (anon)', '/api/v1/reports/00000000-0000-0000-0000-000000000001/pdf', {
      expectStatus: [401],
      expectCacheContains: ['private', 'no-store'],
    });
    for (const p of ['/teacher/schedule', '/teacher/students', '/teacher/attendance', '/teacher/learning', '/teacher/results', '/teacher/analytics', '/teacher/notice', '/teacher/self', '/parent', '/staff/exams', '/management']) {
      await check(`SSR ${p} (anon)`, p, {
        expectStatus: [307],
        expectCacheContains: ['private', 'no-store'],
        expectLocationPrefix: '/login?next=',
      });
    }
    await check('GET /fonts/NotoSansDevanagari-Regular.ttf', '/fonts/NotoSansDevanagari-Regular.ttf', {
      expectStatus: [200],
    });
  }

  if (runP6) {
    for (const ep of [
      '/api/v1/bot/handoffs',
      '/api/v1/cms/assistant',
      '/api/v1/me/inbox',
      '/api/v1/communications',
    ]) {
      await check(`GET ${ep} (anon)`, ep, {
        expectStatus: [401],
        expectCacheContains: ['private', 'no-store'],
      });
    }
    for (const p of ['/cms/assistant', '/staff/communications']) {
      await check(`SSR ${p} (anon)`, p, {
        expectStatus: [307],
        expectCacheContains: ['private', 'no-store'],
        expectLocationPrefix: '/login?next=',
      });
    }
    // Retired legacy bot-rules route redirects cleanly to /cms/assistant (307/308 or auth redirect)
    await check('SSR /admin/bot-rules (redirect)', '/admin/bot-rules', {
      expectStatus: [307, 308],
      expectLocationPrefix: '/',
    });
    // Fail-closed disabled webhook & internal scheduler endpoints
    await check('GET /api/v1/webhooks/whatsapp (unconfigured)', '/api/v1/webhooks/whatsapp', {
      expectStatus: [503],
    });
    await check('POST /api/v1/internal/outbox/process (unconfigured)', '/api/v1/internal/outbox/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: {},
      expectStatus: [401, 503],
    });
    // Deterministic bot endpoint returns human actionLabel + rejects oversized payload
    await check('POST /api/v1/bot/respond (actionLabel)', '/api/v1/bot/respond', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { message: 'How to apply for admission?', locale: 'en' },
      expectStatus: [200],
      expectJson: (j) => (typeof j?.actionLabel === 'string' && j.actionLabel.length > 0 ? null : 'missing actionLabel'),
    });
    await check('POST /api/v1/bot/respond (oversized)', '/api/v1/bot/respond', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { message: 'a'.repeat(501) },
      expectStatus: [422],
    });
    await check('POST /api/v1/bot/respond (wrong content-type)', '/api/v1/bot/respond', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'hi',
      expectStatus: [415],
    });
    // Public handoff without consent creates zero cases (422)
    await check('POST /api/v1/bot/handoffs (no consent)', '/api/v1/bot/handoffs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: BASE },
      body: { consentRecorded: false, contactName: 'Test', summary: 'Need callback' },
      expectStatus: [422],
    });
  }

  if (runP7) {
    for (const ep of [
      '/api/v1/staff/flags',
      '/api/v1/staff/front-office',
      '/api/v1/staff/hr',
      '/api/v1/staff/payroll',
      '/api/v1/staff/library',
      '/api/v1/staff/transport',
      '/api/v1/staff/inventory',
      '/api/v1/staff/hostel',
      '/api/v1/staff/health',
      '/api/v1/staff/counselling',
      '/api/v1/staff/certificates',
      '/api/v1/staff/activities',
      '/api/v1/staff/complaints',
      '/api/v1/me/departments',
    ]) {
      await check(`GET ${ep} (anon)`, ep, {
        expectStatus: [401],
        expectCacheContains: ['private', 'no-store'],
      });
    }
    for (const p of [
      '/staff/departments',
      '/staff/front-office',
      '/staff/hr',
      '/staff/payroll',
      '/staff/library',
      '/staff/transport',
      '/staff/inventory',
      '/staff/hostel',
      '/staff/health',
      '/staff/counselling',
      '/staff/certificates',
      '/staff/activities',
      '/staff/complaints',
    ]) {
      await check(`SSR ${p} (anon)`, p, {
        expectStatus: [307],
        expectCacheContains: ['private', 'no-store'],
        expectLocationPrefix: '/login?next=',
      });
    }
    await check('GET /verify-certificate', '/verify-certificate', { expectStatus: [200] });
    await check('GET /api/v1/public/verify-certificate (invalid code)', '/api/v1/public/verify-certificate?code=invalid', {
      expectStatus: [404],
      expectCacheContains: ['no-store'],
    });
    await check('GET /api/v1/public/verify-certificate (unknown 48-hex)', `/api/v1/public/verify-certificate?code=${'a'.repeat(48)}`, {
      expectStatus: [404],
      expectCacheContains: ['no-store'],
      expectJson: (j) => (j?.valid === false && j?.status === 'not_found' ? null : 'unexpected body'),
    });
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nSUMMARY: total=${results.length} pass=${passed} fail=${failed}`);
  process.exit(failed === 0 ? 0 : 1);
}

main();
