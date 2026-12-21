#!/usr/bin/env node
/**
 * Safe Phase 2 Migration Rehearsal & Reconciliation CLI (outside public web bundle).
 *
 * Modes:
 *   --mode=dry-run     (default) Read inputs, validate, emit sanitised plan summary. ZERO writes!
 *   --mode=rehearse    Execute reviewed plan against verified loopback disposable target ONLY.
 *   --mode=reconcile   Compare outputs & print sanitised aggregate reconciliation summary.
 *
 * Synthetic operator exercise (no real school data!):
 *   node tools/migration/run-migration.mjs --mode=dry-run --synthetic-scale=250
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { assertTargetSafeForWrite } from './target-guard.mjs';
import { parseVidyaoneCsv } from './vidyaone-adapter.mjs';
import { parseNeonSnapshot } from './neon-adapter.mjs';
import { buildMigrationPlan, buildSanitisedSummary } from './reconcile-engine.mjs';

function parseArgs(argv) {
  const args = { mode: 'dry-run', confirmDisposable: '', targetUrl: '', vidyaoneCsv: '', neonJson: '', outSummary: '', syntheticScale: 0, failAtGroup: 0, resumeFromGroup: 0 };
  for (const a of argv) {
    if (a.startsWith('--mode=')) args.mode = a.slice(7);
    else if (a.startsWith('--confirm-disposable=')) args.confirmDisposable = a.slice(21);
    else if (a.startsWith('--target-url=')) args.targetUrl = a.slice(13);
    else if (a.startsWith('--vidyaone-csv=')) args.vidyaoneCsv = a.slice(15);
    else if (a.startsWith('--neon-json=')) args.neonJson = a.slice(12);
    else if (a.startsWith('--out-summary=')) args.outSummary = a.slice(14);
    else if (a.startsWith('--synthetic-scale=')) args.syntheticScale = Number.parseInt(a.slice(18), 10) || 0;
    else if (a.startsWith('--fail-at-group=')) args.failAtGroup = Number.parseInt(a.slice(16), 10) || 0;
    else if (a.startsWith('--resume-from-group=')) args.resumeFromGroup = Number.parseInt(a.slice(20), 10) || 0;
  }
  return args;
}

export function generateSyntheticRoster(count = 50) {
  const classes = ['Nursery', 'LKG', 'UKG', 'Class I', 'Class II', 'Class III', 'Class IV', 'Class V'];
  const header = 'AdmissionNo,SrNo,StudentName,FatherName,DateOfBirth,Gender,Mobile,Address,City,State,Pincode,ClassName,Section,AdmissionDate,Category,Religion,AadharNo';
  const lines = [header];
  for (let i = 1; i <= count; i++) {
    const adm = String(i).padStart(5, '0');
    const cls = classes[i % classes.length];
    const sec = i % 2 === 0 ? 'A' : 'B';
    const name = i === 1 ? 'आरव शर्मा (Synthetic)' : `Synthetic Pupil ${i}`;
    const addr = i === 2 ? '"Line 1, Block B\nSalempur"' : 'Synthetic Street';
    lines.push(`${adm},SR-${adm},"${name}",Synthetic Parent,2015-04-12,male,90000${String(i).padStart(5, '0')},${addr},Salempur,Uttar Pradesh,274509,${cls},${sec},2025-04-01,EXCLUDED_CAT,EXCLUDED_REL,0000-0000-0000`);
  }
  // Deliberate rejected row (blank class, bad date) + deliberate duplicate row
  lines.push('99901,SR-99901,Rejected Missing Class,Parent,12/05/2015,male,9000099901,Addr,Salempur,UP,274509,,A,2025-04-01,,,');
  lines.push('00001,SR-00001,Duplicate Row,Parent,2015-04-12,male,9000000001,Addr,Salempur,UP,274509,Nursery,A,2025-04-01,,,');

  const neon = {
    users: [{ id: 501, name: 'आरव शर्मा (Synthetic)', email: 'synth@local.test', phone: '9000000001', role: 'student', password: 'DROP_ME_HASH' }],
    students: [{ id: 901, userId: 501, admissionNo: '00001', class: 'LKG', section: 'B', parentName: 'Synthetic Parent', dob: '2015-04-12' }],
    attendance: [{ studentId: 901, status: 'present' }, { studentId: 901, status: 'absent' }],
    results: [{ studentId: 901, marks: 0, total: 100 }, { studentId: 901, marks: null, outcome: 'absent', total: 100 }],
    fees: [{ studentId: 901, amount: 1500, status: 'paid' }],
  };
  return { csvText: lines.join('\n'), neon };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const t0 = performance.now();

  if (args.mode === 'rehearse') {
    assertTargetSafeForWrite({
      mode: args.mode,
      targetUrl: args.targetUrl,
      confirmDisposable: args.confirmDisposable,
    });
  }

  let vidRes;
  let neonRes = { ok: true, rows: [], feeEvidence: { receiptsMinted: 0 }, historicalAcademics: {} };

  if (args.syntheticScale > 0) {
    const syn = generateSyntheticRoster(args.syntheticScale);
    vidRes = parseVidyaoneCsv(syn.csvText, { sourceSession: '2026-27' });
    neonRes = parseNeonSnapshot(syn.neon, { sourceSession: 'legacy_neon' });
  } else if (args.vidyaoneCsv) {
    const text = fs.readFileSync(path.resolve(args.vidyaoneCsv), 'utf8');
    vidRes = parseVidyaoneCsv(text, { sourceSession: '2026-27' });
    if (args.neonJson) {
      const neonObj = JSON.parse(fs.readFileSync(path.resolve(args.neonJson), 'utf8'));
      neonRes = parseNeonSnapshot(neonObj, { sourceSession: 'legacy_neon' });
    }
  } else {
    throw new Error('Provide --vidyaone-csv=<path> or --synthetic-scale=<N>.');
  }

  if (!vidRes.ok) throw new Error(`VIDYAOne parse failed (${vidRes.code}): ${vidRes.message}`);
  if (!neonRes.ok) throw new Error(`Neon snapshot failed (${neonRes.code}): ${neonRes.message}`);

  const plan = buildMigrationPlan({
    vidyaoneRows: vidRes.rows,
    neonRows: neonRes.rows,
    checkpointSize: 50,
  });

  const elapsedMs = Math.round(performance.now() - t0);
  const summary = buildSanitisedSummary(plan, {
    mode: args.mode,
    writesExecuted: 0,
    excludedSensitiveHeaders: vidRes.excludedHeaders,
    vidyaoneDigest: vidRes.digest,
    neonDigest: neonRes.digest || null,
    legacyFeeReceiptsMinted: neonRes.feeEvidence?.receiptsMinted ?? 0,
    durationMs: elapsedMs,
    peakRssMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
  });

  if (args.outSummary) {
    fs.mkdirSync(path.dirname(path.resolve(args.outSummary)), { recursive: true });
    fs.writeFileSync(path.resolve(args.outSummary), JSON.stringify(summary, null, 2) + '\n', 'utf8');
  }

  console.log(JSON.stringify(summary, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
