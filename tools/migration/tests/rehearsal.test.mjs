import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { assertTargetSafeForWrite } from '../target-guard.mjs';
import { parseVidyaoneCsv } from '../vidyaone-adapter.mjs';
import { buildMigrationPlan, buildSanitisedSummary } from '../reconcile-engine.mjs';
import { generateSyntheticRoster } from '../run-migration.mjs';

test('R18: target-guard rejects hosted Supabase, legacy cloud DB hosts, prod domains, missing flags, and external delivery', () => {
  assert.throws(() => assertTargetSafeForWrite({
    mode: 'rehearse',
    targetUrl: 'https://pbabwsihoffmlujgykdp.supabase.co',
    confirmDisposable: 'SKP_ISOLATED_REHEARSAL',
  }), /forbidden/i);

  assert.throws(() => assertTargetSafeForWrite({
    mode: 'rehearse',
    targetUrl: 'postgresql://ep-cool.neon.tech/neondb',
    confirmDisposable: 'SKP_ISOLATED_REHEARSAL',
  }), /forbidden/i);

  assert.throws(() => assertTargetSafeForWrite({
    mode: 'rehearse',
    targetUrl: 'https://skpsps.in',
    confirmDisposable: 'SKP_ISOLATED_REHEARSAL',
  }), /forbidden/i);

  assert.throws(() => assertTargetSafeForWrite({
    mode: 'dry-run',
    targetUrl: 'http://127.0.0.1:54321',
    confirmDisposable: 'SKP_ISOLATED_REHEARSAL',
  }), /forbidden/i);

  assert.throws(() => assertTargetSafeForWrite({
    mode: 'rehearse',
    targetUrl: 'http://127.0.0.1:54321',
    confirmDisposable: 'SKP_ISOLATED_REHEARSAL',
    externalDeliveryEnv: 'true',
  }), /ENABLE_EXTERNAL_DELIVERY/i);

  assert.throws(() => assertTargetSafeForWrite({
    mode: 'rehearse',
    targetUrl: 'http://127.0.0.1:54321',
    confirmDisposable: 'WRONG',
  }), /confirmation/i);

  assert.equal(
    assertTargetSafeForWrite({
      mode: 'rehearse',
      targetUrl: 'http://127.0.0.1:54321',
      confirmDisposable: 'SKP_ISOLATED_REHEARSAL',
      externalDeliveryEnv: 'false',
    }).ok,
    true
  );
});

test('R11/R14: overlapping provider-neutral CSV sources flag CONFLICT, strip sensitive cols, retain missing active rows, zero fabricated receipts', () => {
  const syn = generateSyntheticRoster(10);
  const v = parseVidyaoneCsv(syn.csvText, { sourceSession: '2026-27' });
  const s = parseVidyaoneCsv(syn.secondaryCsv, { sourceSession: 'secondary_synthetic' });
  const secondaryRows = s.rows.map((r) => ({ ...r, sourceSystem: 'manual_csv', sourceKey: `sec:${r.sourceKey}` }));

  assert.equal(v.ok, true);
  assert.deepEqual(v.excludedHeaders, ['Category', 'Religion', 'AadharNo']);
  assert.equal(s.ok, true);

  const plan = buildMigrationPlan({
    vidyaoneRows: v.rows,
    secondaryRows,
    existingStudents: [{ id: 'keep-me', admissionNo: '88888', fullName: 'Missing From Export', status: 'active' }],
  });

  assert.equal(plan.accounting.balanced, true);
  assert.ok(plan.accounting.counts.CONFLICT >= 1);
  assert.ok(plan.accounting.counts.REJECT >= 1);
  assert.ok(plan.accounting.counts.DUPLICATE >= 1);
  assert.equal(plan.missingFromExportCount, 1);
  assert.equal(plan.missingFromExport[0].disposition, 'RETAINED_MISSING_FROM_ACTIVE_EXPORT');

  const summary = buildSanitisedSummary(plan);
  const nonDigest = { ...summary, planDigest: '', targetSchemaVersion: '' };
  assert.equal(JSON.stringify(nonDigest).includes('Synthetic Pupil'), false);
  assert.equal(JSON.stringify(nonDigest).includes('00001'), false);
  assert.equal(JSON.stringify(nonDigest).includes('88888'), false);
});

test('R12/R13: row reordering yields identical plan digest and handles realistic 500-pupil scale', () => {
  const t0 = performance.now();
  const header = 'AdmissionNo,StudentName,ClassName,Section,DateOfBirth';
  const rowsList = Array.from({ length: 500 }, (_, i) => {
    const adm = String(i + 1).padStart(5, '0');
    return `${adm},Synthetic ${i + 1},Class V,${i % 2 === 0 ? 'A' : 'B'},2015-04-12`;
  });
  const csvFwd = [header, ...rowsList].join('\n');
  const csvRev = [header, ...[...rowsList].reverse()].join('\n');
  const v1 = parseVidyaoneCsv(csvFwd, { sourceSession: '2026-27' });
  const p1 = buildMigrationPlan({ vidyaoneRows: v1.rows, checkpointSize: 50 });
  const v2 = parseVidyaoneCsv(csvRev, { sourceSession: '2026-27' });
  const p2 = buildMigrationPlan({ vidyaoneRows: v2.rows, checkpointSize: 50 });

  assert.equal(p1.accounting.balanced, true);
  assert.equal(p1.accounting.total, 500);
  assert.equal(p1.planDigest, p2.planDigest);
  assert.ok(performance.now() - t0 < 5000, '500-row parse + plan should complete well under 5s');
});
