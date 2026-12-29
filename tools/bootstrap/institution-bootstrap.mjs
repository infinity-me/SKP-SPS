#!/usr/bin/env node
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/**
 * Idempotent Institution Bootstrap Tool — SKP Sainik Public School (SKP School OS 2.0)
 *
 * - Strictly separate from synthetic `supabase/seed.sql`!
 * - Default mode is `--dry-run`: writes ZERO database changes and prints exact records.
 * - Verifies exact expected total: 471 configuration records
 *   (1 school + 1 branch + 1 private settings + 1 public draft + 24 roles + 117 permissions
 *    + 303 role_permissions + 4 notification defaults + 19 feature flags = 471).
 * - Supports `--compare-file=<snapshot.json>` to detect existing matching records,
 *   conflicting configuration, partial prior applications, and permission drift
 *   instead of blindly relying on `ON CONFLICT DO NOTHING`.
 * - Uses ONLY owner-confirmed institution details. Unconfirmed fields remain NULL.
 *
 * Usage:
 *   node tools/bootstrap/institution-bootstrap.mjs --dry-run
 *   node tools/bootstrap/institution-bootstrap.mjs --compare-file=snapshot.json
 *   node tools/bootstrap/institution-bootstrap.mjs --emit-sql > out-bootstrap.sql
 */

const {
  ROLE_CATALOG,
  PERMISSION_CATALOG,
  ROLE_PERMISSIONS,
} = require('../../packages/domain/src/permissions.js');

const EXPECTED_TOTAL_RECORDS = 471;

const CONFIRMED_INSTITUTION = Object.freeze({
  slug: 'skp-sainik-public-school',
  name: 'SKP Sainik Public School',
  short_name: 'SKP SPS',
  domain: 'skpsps.in',
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  default_locale: 'en-IN',
  additional_locales: ['hi'],
  village: 'Manihari',
  road: 'Deoria Road',
  block_city: 'Salempur',
  district: 'Deoria',
  state: 'Uttar Pradesh',
  pin_code: '274509',
  country: 'India',
  // Explicitly unconfirmed — MUST stay NULL until school owner provides & approves:
  phone: null,
  email: null,
  office_hours: null,
  principal_name: null,
  affiliation_code: null,
  academic_session: null,
});

const PRIMARY_BRANCH = Object.freeze({
  code: 'MAIN',
  name: 'Main Campus — Manihari, Salempur',
  is_default: true,
  status: 'active',
});

const DEFAULT_FEATURE_FLAGS = Object.freeze([
  { key: 'manual_payments_only', enabled: true, description: 'Disable all payment gateways; school-controlled bank verification only.' },
  { key: 'external_ai_disabled', enabled: true, description: 'Zero Gemini, Groq, OpenAI, or remote inference; deterministic school-bot only.' },
  { key: 'public_self_signup_disabled', enabled: true, description: 'Accounts created strictly via verified school invitation.' },
  { key: 'multi_school_enabled', enabled: false, description: 'Multi-school SaaS mode disabled (21-SUPER-ADMIN.md).' },
  { key: 'smtp_enabled', enabled: false, description: 'Outbound transactional SMTP disabled until owner configures & approves.' },
  { key: 'whatsapp_enabled', enabled: false, description: 'Official WhatsApp Business Platform adapter disabled until owner approves.' },
  // Phase 7 department activation flags (ALL default OFF for families/public until owner confirms service!)
  { key: 'front_office_enabled', enabled: false, description: 'Front office visitor badges and gate pickup verification module.' },
  { key: 'hr_enabled', enabled: false, description: 'HR employee master, staff attendance, leave and exit module.' },
  { key: 'payroll_enabled', enabled: false, description: 'Payroll calculation, review, locked slips and test-format export (no real bank disbursement).' },
  { key: 'library_enabled', enabled: false, description: 'Library catalogue, physical copies, loans, holds and stocktake.' },
  { key: 'transport_enabled', enabled: false, description: 'Transport fleet, routes, capacity assignments and trip rosters.' },
  { key: 'transport_location_enabled', enabled: false, description: 'Optional consented trip-only vehicle location (strictly OFF by default).' },
  { key: 'inventory_enabled', enabled: false, description: 'Inventory ledger, purchasing workflow, assets and stationery integration.' },
  { key: 'hostel_enabled', enabled: false, description: 'Optional hostel rooms, beds, roll calls and leave passes (strictly OFF by default).' },
  { key: 'health_enabled', enabled: false, description: 'Restricted nurse visit records and emergency contact care.' },
  { key: 'counselling_enabled', enabled: false, description: 'Strictly isolated counselling records excluded from general analytics.' },
  { key: 'certificates_enabled', enabled: false, description: 'Versioned certificate requests, serials, PDFs and minimal public QR check.' },
  { key: 'activities_enabled', enabled: false, description: 'Clubs, events, waitlists, attendance and consent-gated alumni directory.' },
  { key: 'complaints_enabled', enabled: false, description: 'Confidential complaints routing, escalation, appeals and feedback.' },
]);

const DEFAULT_NOTIFICATION_PREFERENCES = Object.freeze([
  { channel: 'in_app', enabled: true },
  { channel: 'email', enabled: false },
  { channel: 'whatsapp', enabled: false },
  { channel: 'push', enabled: false },
]);

function sqlStr(value) {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replace(/'/g, "''")}'`;
}

function buildRolePermissionPairs() {
  const pairs = [];
  for (const [roleCode, permCodes] of Object.entries(ROLE_PERMISSIONS)) {
    for (const permCode of permCodes) {
      pairs.push({ roleCode, permCode });
    }
  }
  return pairs;
}

function buildCounts() {
  const rpPairs = buildRolePermissionPairs();
  const counts = {
    schools: 1,
    branches: 1,
    school_settings_private: 1,
    school_settings_public: 1,
    roles: ROLE_CATALOG.length,
    permissions: PERMISSION_CATALOG.length,
    role_permissions: rpPairs.length,
    notification_preferences: DEFAULT_NOTIFICATION_PREFERENCES.length,
    feature_flags: DEFAULT_FEATURE_FLAGS.length,
    total_config_records:
      1 + 1 + 1 + 1 + ROLE_CATALOG.length + PERMISSION_CATALOG.length + rpPairs.length +
      DEFAULT_NOTIFICATION_PREFERENCES.length + DEFAULT_FEATURE_FLAGS.length,
    fake_students_teachers_or_finance_rows: 0,
  };
  if (counts.total_config_records !== EXPECTED_TOTAL_RECORDS) {
    throw new Error(`BOOTSTRAP_INVARIANT_FAILED: expected ${EXPECTED_TOTAL_RECORDS} records, computed ${counts.total_config_records}.`);
  }
  return counts;
}

/**
 * Compares desired bootstrap config against a read-only database snapshot object.
 * Detects new records, existing matching records, conflicting fields, and partial prior runs.
 */
export function compareAgainstSnapshot(snapshot = {}) {
  const summary = {
    newRecords: [],
    existingMatchingRecords: [],
    conflictingRecords: [],
    requiresReview: [],
  };

  // 1. School
  const existingSchool = (snapshot.schools || []).find((s) => s.slug === CONFIRMED_INSTITUTION.slug);
  if (!existingSchool) {
    summary.newRecords.push(`school:${CONFIRMED_INSTITUTION.slug}`);
  } else if (existingSchool.name === CONFIRMED_INSTITUTION.name && existingSchool.timezone === CONFIRMED_INSTITUTION.timezone) {
    summary.existingMatchingRecords.push(`school:${CONFIRMED_INSTITUTION.slug}`);
  } else {
    summary.conflictingRecords.push({
      key: `school:${CONFIRMED_INSTITUTION.slug}`,
      expected: { name: CONFIRMED_INSTITUTION.name, timezone: CONFIRMED_INSTITUTION.timezone },
      actual: { name: existingSchool.name, timezone: existingSchool.timezone },
    });
  }

  // 2. Primary branch
  const existingBranch = (snapshot.branches || []).find((b) => b.code === PRIMARY_BRANCH.code);
  if (!existingBranch) summary.newRecords.push(`branch:${PRIMARY_BRANCH.code}`);
  else if (existingBranch.name === PRIMARY_BRANCH.name) summary.existingMatchingRecords.push(`branch:${PRIMARY_BRANCH.code}`);
  else summary.requiresReview.push({ key: `branch:${PRIMARY_BRANCH.code}`, note: 'Branch name differs from bootstrap default (may be intentional admin edit).' });

  // 3. Private settings
  const priv = (snapshot.school_settings_private || [])[0];
  if (!priv) summary.newRecords.push('school_settings_private:MAIN');
  else if (priv.domain === CONFIRMED_INSTITUTION.domain && priv.currency === CONFIRMED_INSTITUTION.currency) {
    summary.existingMatchingRecords.push('school_settings_private:MAIN');
    if (priv.external_delivery_enabled === true) {
      summary.requiresReview.push({ key: 'school_settings_private.external_delivery_enabled', note: 'External delivery is ON in target DB (expected false in staging).' });
    }
  } else {
    summary.conflictingRecords.push({ key: 'school_settings_private:MAIN', expected: { domain: CONFIRMED_INSTITUTION.domain, currency: CONFIRMED_INSTITUTION.currency }, actual: { domain: priv.domain, currency: priv.currency } });
  }

  // 4. Public settings
  const pub = (snapshot.school_settings_public || [])[0];
  if (!pub) summary.newRecords.push('school_settings_public:draft');
  else {
    summary.existingMatchingRecords.push(`school_settings_public:${pub.status || 'unknown'}`);
    if (pub.pin_code && pub.pin_code !== CONFIRMED_INSTITUTION.pin_code) {
      summary.conflictingRecords.push({ key: 'school_settings_public.pin_code', expected: CONFIRMED_INSTITUTION.pin_code, actual: pub.pin_code });
    }
  }

  // 5. Roles
  const roleMap = new Map((snapshot.roles || []).map((r) => [r.code, r]));
  for (const r of ROLE_CATALOG) {
    if (!roleMap.has(r.code)) summary.newRecords.push(`role:${r.code}`);
    else if (roleMap.get(r.code).name === r.name) summary.existingMatchingRecords.push(`role:${r.code}`);
    else summary.requiresReview.push({ key: `role:${r.code}`, note: `Display name customized ("${roleMap.get(r.code).name}").` });
  }

  // 6. Permissions
  const permSet = new Set((snapshot.permissions || []).map((p) => p.code));
  for (const p of PERMISSION_CATALOG) {
    if (!permSet.has(p.code)) summary.newRecords.push(`permission:${p.code}`);
    else summary.existingMatchingRecords.push(`permission:${p.code}`);
  }

  // 7. Role-permission mappings (detect drift!)
  const existingPairs = new Set((snapshot.role_permissions || []).map((rp) => `${rp.role_code}:${rp.permission_code}`));
  const desiredPairs = buildRolePermissionPairs();
  const desiredSet = new Set(desiredPairs.map((rp) => `${rp.roleCode}:${rp.permCode}`));
  for (const { roleCode, permCode } of desiredPairs) {
    const key = `${roleCode}:${permCode}`;
    if (!existingPairs.has(key)) summary.newRecords.push(`role_permission:${key}`);
    else summary.existingMatchingRecords.push(`role_permission:${key}`);
  }
  for (const existing of existingPairs) {
    if (!desiredSet.has(existing)) {
      summary.requiresReview.push({ key: `role_permission:${existing}`, note: 'Extra DB grant not present in authoritative ROLE_PERMISSIONS catalogue (permission drift).' });
    }
  }

  // 8. Notification defaults
  const notifMap = new Map((snapshot.notification_preferences || []).filter((n) => !n.profile_id).map((n) => [n.channel, n]));
  for (const np of DEFAULT_NOTIFICATION_PREFERENCES) {
    if (!notifMap.has(np.channel)) summary.newRecords.push(`notification_default:${np.channel}`);
    else if (notifMap.get(np.channel).enabled === np.enabled) summary.existingMatchingRecords.push(`notification_default:${np.channel}`);
    else summary.requiresReview.push({ key: `notification_default:${np.channel}`, note: `DB enabled=${notifMap.get(np.channel).enabled}, default=${np.enabled}.` });
  }

  // 9. Feature flags
  const flagMap = new Map((snapshot.feature_flags || []).map((f) => [f.key, f]));
  for (const f of DEFAULT_FEATURE_FLAGS) {
    if (!flagMap.has(f.key)) summary.newRecords.push(`feature_flag:${f.key}`);
    else if (flagMap.get(f.key).enabled === f.enabled) summary.existingMatchingRecords.push(`feature_flag:${f.key}`);
    else summary.requiresReview.push({ key: `feature_flag:${f.key}`, note: `DB enabled=${flagMap.get(f.key).enabled}, default=${f.enabled}.` });
  }

  const partialApplication = summary.newRecords.length > 0 && summary.existingMatchingRecords.length > 0;
  return {
    partialApplicationDetected: partialApplication,
    counts: {
      newRecords: summary.newRecords.length,
      existingMatchingRecords: summary.existingMatchingRecords.length,
      conflictingRecords: summary.conflictingRecords.length,
      requiresReview: summary.requiresReview.length,
    },
    ...summary,
  };
}

function generateSql() {
  const i = CONFIRMED_INSTITUTION;
  const rpPairs = buildRolePermissionPairs();
  const counts = buildCounts();
  const lines = [
    '-- Generated idempotent institution bootstrap SQL for SKP Sainik Public School',
    `-- Expected configuration records: ${counts.total_config_records} (zero synthetic/student/finance rows).`,
    '-- Transactional & safe to re-run: ON CONFLICT DO NOTHING preserves all subsequent admin edits.',
    '-- Unconfirmed fields (phone, email, principal, affiliation, session, bank) stay NULL.',
    'BEGIN;',
    '',
    '-- 1. Institution record',
    `INSERT INTO public.schools (slug, name, timezone, status)`,
    `VALUES (${sqlStr(i.slug)}, ${sqlStr(i.name)}, ${sqlStr(i.timezone)}, 'active')`,
    `ON CONFLICT (slug) DO NOTHING;`,
    '',
    '-- 2. Primary branch',
    `INSERT INTO public.branches (school_id, code, name, is_default, status)`,
    `SELECT s.id, ${sqlStr(PRIMARY_BRANCH.code)}, ${sqlStr(PRIMARY_BRANCH.name)}, true, 'active'`,
    `FROM public.schools s WHERE s.slug = ${sqlStr(i.slug)}`,
    `ON CONFLICT (school_id, code) DO NOTHING;`,
    '',
    '-- 3. Private operational settings (strict offline defaults)',
    `INSERT INTO public.school_settings_private (`,
    `  school_id, short_name, domain, timezone, currency, default_locale, additional_locales,`,
    `  mfa_enforced_for_staff, strict_offline_mode, external_delivery_enabled`,
    `)`,
    `SELECT s.id, ${sqlStr(i.short_name)}, ${sqlStr(i.domain)}, ${sqlStr(i.timezone)}, ${sqlStr(i.currency)},`,
    `       ${sqlStr(i.default_locale)}, ARRAY['hi']::text[], true, true, false`,
    `FROM public.schools s WHERE s.slug = ${sqlStr(i.slug)}`,
    `ON CONFLICT (school_id) DO NOTHING;`,
    '',
    '-- 4. Public school profile (draft until owner verifies & publishes; unconfirmed fields NULL)',
    `INSERT INTO public.school_settings_public (`,
    `  school_id, school_name, short_name, domain, village, road, block_city, district,`,
    `  state, pin_code, country, phone, email, office_hours, principal_name,`,
    `  affiliation_code, academic_session, status`,
    `)`,
    `SELECT s.id, ${sqlStr(i.name)}, ${sqlStr(i.short_name)}, ${sqlStr(i.domain)},`,
    `       ${sqlStr(i.village)}, ${sqlStr(i.road)}, ${sqlStr(i.block_city)}, ${sqlStr(i.district)},`,
    `       ${sqlStr(i.state)}, ${sqlStr(i.pin_code)}, ${sqlStr(i.country)},`,
    `       NULL, NULL, NULL, NULL, NULL, NULL, 'draft'`,
    `FROM public.schools s WHERE s.slug = ${sqlStr(i.slug)}`,
    `ON CONFLICT (school_id) DO NOTHING;`,
    '',
    `-- 5. Role catalogue (${ROLE_CATALOG.length} roles)`,
    ...ROLE_CATALOG.map(
      (r) =>
        `INSERT INTO public.roles (code, name, description) VALUES (${sqlStr(r.code)}, ${sqlStr(r.name)}, ${sqlStr(r.description)}) ON CONFLICT (code) DO NOTHING;`
    ),
    '',
    `-- 6. Permission catalogue (${PERMISSION_CATALOG.length} permissions)`,
    ...PERMISSION_CATALOG.map(
      (p) =>
        `INSERT INTO public.permissions (code, description) VALUES (${sqlStr(p.code)}, ${sqlStr(p.description)}) ON CONFLICT (code) DO NOTHING;`
    ),
    '',
    `-- 7. Role-permission mappings (${rpPairs.length} grants)`,
    ...rpPairs.map(
      ({ roleCode, permCode }) =>
        `INSERT INTO public.role_permissions (role_id, permission_id) ` +
        `SELECT r.id, p.id FROM public.roles r JOIN public.permissions p ON p.code = ${sqlStr(permCode)} ` +
        `WHERE r.code = ${sqlStr(roleCode)} ON CONFLICT (role_id, permission_id) DO NOTHING;`
    ),
    '',
    '-- 8. School-wide notification preferences (all external channels OFF by default)',
    ...DEFAULT_NOTIFICATION_PREFERENCES.map(
      (np) =>
        `INSERT INTO public.notification_preferences (school_id, profile_id, channel, enabled) ` +
        `SELECT s.id, NULL, ${sqlStr(np.channel)}, ${np.enabled ? 'true' : 'false'} ` +
        `FROM public.schools s WHERE s.slug = ${sqlStr(i.slug)} ` +
        `ON CONFLICT DO NOTHING;`
    ),
    '',
    '-- 9. Feature flags',
    ...DEFAULT_FEATURE_FLAGS.map(
      (f) =>
        `INSERT INTO public.feature_flags (school_id, key, enabled, description) ` +
        `SELECT s.id, ${sqlStr(f.key)}, ${f.enabled ? 'true' : 'false'}, ${sqlStr(f.description)} ` +
        `FROM public.schools s WHERE s.slug = ${sqlStr(i.slug)} ` +
        `ON CONFLICT (school_id, key) DO NOTHING;`
    ),
    '',
    '-- 10. Post-insert conflict & minimum-completeness check inside transaction',
    'DO $$',
    'DECLARE v_school_ok boolean; v_roles integer; v_perms integer; v_grants integer;',
    'BEGIN',
    `  SELECT EXISTS (SELECT 1 FROM public.schools WHERE slug = ${sqlStr(i.slug)} AND name = ${sqlStr(i.name)}) INTO v_school_ok;`,
    '  SELECT count(*) INTO v_roles FROM public.roles;',
    '  SELECT count(*) INTO v_perms FROM public.permissions;',
    '  SELECT count(*) INTO v_grants FROM public.role_permissions;',
    `  IF NOT v_school_ok THEN RAISE EXCEPTION 'BOOTSTRAP_CONFLICT: school slug exists with mismatched name'; END IF;`,
    `  IF v_roles < ${ROLE_CATALOG.length} OR v_perms < ${PERMISSION_CATALOG.length} OR v_grants < ${rpPairs.length} THEN`,
    `    RAISE EXCEPTION 'BOOTSTRAP_INCOMPLETE: roles=%, perms=%, grants=%', v_roles, v_perms, v_grants;`,
    '  END IF;',
    'END $$;',
    '',
    'COMMIT;',
  ];
  return lines.join('\n') + '\n';
}

function buildDryRunSummary(snapshot = {}) {
  const counts = buildCounts();
  const diff = compareAgainstSnapshot(snapshot);
  return {
    mode: 'dry-run',
    writesExecuted: 0,
    institution: CONFIRMED_INSTITUTION,
    primaryBranch: PRIMARY_BRANCH,
    counts,
    diffSummary: diff.counts,
    partialApplicationDetected: diff.partialApplicationDetected,
    conflictingRecords: diff.conflictingRecords,
    requiresReview: diff.requiresReview,
    featureFlags: DEFAULT_FEATURE_FLAGS,
    notificationDefaults: DEFAULT_NOTIFICATION_PREFERENCES,
    unconfirmedFieldsLeftNull: [
      'phone',
      'email',
      'office_hours',
      'principal_name',
      'affiliation_code',
      'academic_session',
      'bank_account_details',
      'upi_id',
      'fee_amounts',
      'student_statistics',
      'teacher_statistics',
    ],
  };
}

// Run CLI only when invoked directly
const isDirectRun = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isDirectRun) {
  const argv = process.argv.slice(2);
  const compareArg = argv.find((a) => a.startsWith('--compare-file='));
  let snapshot = {};
  if (compareArg) {
    const raw = fs.readFileSync(compareArg.slice('--compare-file='.length), 'utf8');
    snapshot = JSON.parse(raw);
  }
  if (argv.includes('--emit-sql')) {
    process.stdout.write(generateSql());
  } else {
    process.stdout.write(JSON.stringify(buildDryRunSummary(snapshot), null, 2) + '\n');
  }
}
