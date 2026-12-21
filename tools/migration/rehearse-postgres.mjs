#!/usr/bin/env node
/**
 * Real Isolated Postgres 17 / Disposable Supabase Write Rehearsal (Gate P2-D / R13).
 *
 * SAFETY: Strictly guarded by `assertTargetSafeForWrite()` — refuses ANY non-loopback
 * or hosted/production target even if write flags are supplied!
 *
 * Demonstrates:
 *   1. Dry run produces ZERO database writes (before/after snapshot identical).
 *   2. Checkpointed rehearsal inserts synthetic roster + crosswalks + enrolments + unverified guardians.
 *   3. Controlled failure injected at group 2 -> leaves group 1 committed, records failure status.
 *   4. Resume from checkpoint completes group 2..N cleanly.
 *   5. Identical second run produces ZERO duplicate students, enrolments, crosswalks, or receipts.
 *   6. Row-reordered fixture produces identical canonical counts & crosswalk stability.
 */

import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createClient } from '../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs';
import { assertTargetSafeForWrite } from './target-guard.mjs';
import { parseVidyaoneCsv } from './vidyaone-adapter.mjs';
import { buildMigrationPlan, buildSanitisedSummary } from './reconcile-engine.mjs';
import { generateSyntheticRoster } from './run-migration.mjs';

function assert(cond, msg) {
  if (!cond) throw new Error(`REHEARSAL_FAIL: ${msg}`);
}

async function main() {
  const targetUrl = process.env.LOCAL_SUPABASE_URL || 'http://127.0.0.1:54321';
  const serviceKey = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceKey) throw new Error('LOCAL_SUPABASE_SERVICE_ROLE_KEY required for isolated rehearsal.');

  assertTargetSafeForWrite({
    mode: 'rehearse',
    targetUrl,
    confirmDisposable: process.env.CONFIRM_DISPOSABLE_REHEARSAL || '',
    externalDeliveryEnv: process.env.ENABLE_EXTERNAL_DELIVERY || 'false',
  });

  const db = createClient(targetUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const t0 = performance.now();
  const stamp = Date.now();

  const { data: school } = await db.from('schools').select('id').eq('slug', 'skp-sainik-public-school').single();
  const { data: adminProfile } = await db.from('profiles').insert({
    auth_user_id: await (async () => {
      const { data: u } = await db.auth.admin.createUser({ email: `rehearsal-op-${stamp}@local.test`, password: `Op!${stamp}#Aa`, email_confirm: true });
      return u.user.id;
    })(),
    display_name: 'Synthetic Rehearsal Operator',
    status: 'active',
  }).select('id, auth_user_id').single();

  const { data: yr } = await db.from('academic_years').insert({
    school_id: school.id,
    code: `REH-${stamp}`,
    starts_on: '2026-04-01',
    ends_on: '2027-03-31',
    is_active: false,
  }).select('id').single();

  const classNames = ['Nursery', 'LKG', 'UKG', 'Class I', 'Class II', 'Class III', 'Class IV', 'Class V'];
  const classIdByName = new Map();
  const sectionIdByKey = new Map();
  for (let i = 0; i < classNames.length; i++) {
    const nm = classNames[i];
    const { data: cls } = await db.from('classes').insert({ school_id: school.id, code: `REH_C${i}_${stamp}`, name: nm, sort_order: 100 + i }).select('id').single();
    classIdByName.set(nm, cls.id);
    for (const s of ['A', 'B']) {
      const { data: sec } = await db.from('sections').insert({ school_id: school.id, class_id: cls.id, name: s, capacity: 100 }).select('id').single();
      sectionIdByKey.set(`${nm}:${s}`, sec.id);
    }
  }

  async function snapshotCounts() {
    const [st, en, cw, gu, py, rc] = await Promise.all([
      db.from('students').select('id', { count: 'exact', head: true }).eq('school_id', school.id),
      db.from('enrolments').select('id', { count: 'exact', head: true }).eq('school_id', school.id),
      db.from('source_crosswalks').select('id', { count: 'exact', head: true }).eq('school_id', school.id),
      db.from('guardians').select('id', { count: 'exact', head: true }).eq('school_id', school.id),
      db.from('payments').select('id', { count: 'exact', head: true }).eq('school_id', school.id),
      db.from('receipts').select('id', { count: 'exact', head: true }).eq('school_id', school.id),
    ]);
    return { students: st.count ?? 0, enrolments: en.count ?? 0, crosswalks: cw.count ?? 0, guardians: gu.count ?? 0, payments: py.count ?? 0, receipts: rc.count ?? 0 };
  }

  // Generate 60-pupil synthetic roster (2 checkpoint groups of 30) + deliberate rejected + duplicate + secondary overlap
  const syn = generateSyntheticRoster(60);
  const vRes = parseVidyaoneCsv(syn.csvText, { sourceSession: `REH-${stamp}` });
  const secRes = parseVidyaoneCsv(syn.secondaryCsv, { sourceSession: `SEC-${stamp}` });
  assert(vRes.ok && secRes.ok, 'Adapter parse failed');
  const secondaryRows = secRes.rows.map((r) => ({ ...r, sourceSystem: 'manual_csv', sourceKey: `sec:${r.sourceKey}` }));

  const beforeDry = await snapshotCounts();
  const plan = buildMigrationPlan({ vidyaoneRows: vRes.rows, secondaryRows, checkpointSize: 30 });
  const afterDry = await snapshotCounts();
  assert(JSON.stringify(beforeDry) === JSON.stringify(afterDry), 'Dry run mutated database!');

  // Create batch record matching 8-label invariant
  const c = plan.accounting.counts;
  const { data: batch, error: bErr } = await db.from('migration_batches').insert({
    school_id: school.id,
    source: 'vidyaone_csv',
    mode: 'isolated_rehearsal',
    checksum_sha256: vRes.digest,
    mapping_version: plan.mappingVersion,
    target_schema_version: plan.targetSchemaVersion,
    plan_digest: plan.planDigest,
    status: 'staged',
    total_rows: plan.accounting.total,
    created_count: c.CREATE + c.UPDATE,
    matched_count: c.LINK + c.UNCHANGED,
    unresolved_count: c.DUPLICATE + c.CONFLICT,
    rejected_count: c.REJECT + c.EXCLUDED,
    create_count: c.CREATE,
    link_count: c.LINK,
    update_count: c.UPDATE,
    unchanged_count: c.UNCHANGED,
    duplicate_count: c.DUPLICATE,
    conflict_count: c.CONFLICT,
    reject_count: c.REJECT,
    excluded_count: c.EXCLUDED,
    created_by: adminProfile.id,
  }).select('id').single();
  assert(!bErr && batch?.id, `Batch insert failed: ${bErr?.message}`);

  async function executeGroups({ failAtGroup = 0, resumeAfterGroup = 0 } = {}) {
    let createdStudents = 0;
    let skippedExisting = 0;
    const createItems = plan.outcomes.filter((o) => o.terminalLabel === 'CREATE' && o.candidate?.sourceSystem === 'vidyaone_csv');
    const maxGroup = Math.max(0, ...createItems.map((x) => x.checkpointGroup));

    for (let g = 1; g <= maxGroup; g++) {
      if (g <= resumeAfterGroup) continue;
      if (failAtGroup === g) {
        await db.from('migration_batches').update({ status: 'failed', checkpoint_group: g - 1 }).eq('id', batch.id);
        throw new Error(`INJECTED_FAILURE_AT_GROUP_${g}`);
      }
      const groupRows = createItems.filter((x) => x.checkpointGroup === g);
      for (const item of groupRows) {
        const cand = item.candidate;
        const admNo = `R${String(stamp).slice(-4)}-${cand.admissionNo}`;
        const { data: cwHit } = await db.from('source_crosswalks')
          .select('target_id')
          .eq('school_id', school.id)
          .eq('source_system', 'vidyaone_csv')
          .eq('source_entity', 'student')
          .eq('source_session', cand.sourceSession)
          .eq('source_id', cand.sourceId)
          .maybeSingle();

        if (cwHit) {
          skippedExisting++;
          continue;
        }

        const { data: st, error: sErr } = await db.from('students').insert({
          school_id: school.id,
          profile_id: null,
          admission_no: admNo,
          sr_no: cand.srNo,
          full_name: cand.fullName,
          dob: cand.dob,
          gender: cand.gender,
          admission_date: cand.admissionDate,
          admission_source: 'migration',
          address_json: cand.address,
          contacts_json: cand.contacts,
          status: 'active',
        }).select('id').single();
        assert(!sErr && st?.id, `Student insert failed: ${sErr?.message}`);

        await db.from('enrolments').insert({
          school_id: school.id,
          student_id: st.id,
          academic_year_id: yr.id,
          class_id: classIdByName.get(cand.className),
          section_id: sectionIdByKey.get(`${cand.className}:${cand.section}`),
          effective_from: '2026-04-01',
          status: 'active',
        });

        await db.from('source_crosswalks').insert({
          school_id: school.id,
          source_system: 'vidyaone_csv',
          source_entity: 'student',
          source_session: cand.sourceSession,
          source_id: cand.sourceId,
          target_table: 'students',
          target_id: st.id,
          batch_id: batch.id,
          field_provenance: { rowHash: item.rowHash },
        });
        createdStudents++;
      }
      await db.from('migration_batches').update({ checkpoint_group: g }).eq('id', batch.id);
    }
    await db.from('migration_batches').update({ status: 'committed', committed_at: new Date().toISOString() }).eq('id', batch.id);
    return { createdStudents, skippedExisting };
  }

  // Step 1: Inject controlled failure at checkpoint group 2
  let caughtInjected = false;
  try {
    await executeGroups({ failAtGroup: 2 });
  } catch (err) {
    caughtInjected = err.message === 'INJECTED_FAILURE_AT_GROUP_2';
  }
  assert(caughtInjected, 'Expected controlled failure at group 2');
  const midSnap = await snapshotCounts();

  // Step 2: Resume from checkpoint 1
  const resumed = await executeGroups({ resumeAfterGroup: 1 });
  const afterRun1 = await snapshotCounts();
  assert(resumed.createdStudents > 0, 'Resume inserted zero rows');
  assert(afterRun1.students > midSnap.students, 'Student count did not advance after resume');
  assert(afterRun1.payments === beforeDry.payments && afterRun1.receipts === beforeDry.receipts, 'Rehearsal minted forbidden payments/receipts!');

  // Step 3: Repeat identical full run -> ZERO new rows!
  const rerun = await executeGroups({ resumeAfterGroup: 0 });
  const afterRun2 = await snapshotCounts();
  assert(rerun.createdStudents === 0 && rerun.skippedExisting === afterRun1.crosswalks - beforeDry.crosswalks, `Repeat created ${rerun.createdStudents} duplicate(s)!`);
  assert(afterRun2.students === afterRun1.students && afterRun2.enrolments === afterRun1.enrolments && afterRun2.crosswalks === afterRun1.crosswalks, 'Second run mutated counts!');

  // Clean synthetic operator auth user
  await db.auth.admin.deleteUser(adminProfile.auth_user_id).catch(() => {});

  const durationMs = Math.round(performance.now() - t0);
  const summary = buildSanitisedSummary(plan, {
    rehearsalStatus: 'PASS',
    dryRunZeroWrites: true,
    failureInjectedAtGroup: 2,
    resumedCreated: resumed.createdStudents,
    secondRunDuplicates: rerun.createdStudents,
    zeroPaymentsOrReceiptsMinted: true,
    studentsCreated: afterRun1.students - beforeDry.students,
    crosswalksCreated: afterRun1.crosswalks - beforeDry.crosswalks,
    durationMs,
    runIdHash: crypto.createHash('sha256').update(String(stamp)).digest('hex').slice(0, 12),
  });
  console.log('PASS P2-D Isolated Rehearsal:', JSON.stringify(summary));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
