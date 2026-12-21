import crypto from 'node:crypto';
import registryDomain from '../../packages/domain/src/registry.js';

const { computeTerminalLabelCounts } = registryDomain;

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Deterministic combined reconciliation planner (E3).
 *
 * Rules:
 *  1. Match by verified crosswalk FIRST (`sourceSystem:sourceSession:sourceId`).
 *  2. If no crosswalk, detect candidate collision by `admissionNo` comparison key:
 *     - Contradictory name or DOB => `CONFLICT` (office review queue; NEVER pick newer file!).
 *     - Matching name & DOB with no crosswalk => `CONFLICT` if cross-source without review,
 *       or `LINK` only when explicit reviewed crosswalk decision approves it!
 *  3. NEVER match or merge by shared phone, email, surname, name, or DOB alone!
 *  4. Every input row gets EXACTLY ONE mutually exclusive terminal label:
 *     CREATE | LINK | UPDATE | UNCHANGED | DUPLICATE | CONFLICT | REJECT | EXCLUDED
 *  5. Missing rows from an active export NEVER trigger deletion!
 */
export function buildMigrationPlan({
  vidyaoneRows = [],
  secondaryRows = [],
  existingStudents = [],
  existingCrosswalks = [],
  reviewedDecisions = {},
  mappingVersion = 'v2.0.0',
  targetSchemaVersion = '20261221000016',
  checkpointSize = 50,
} = {}) {
  const crosswalkBySourceKey = new Map();
  for (const cw of existingCrosswalks) {
    crosswalkBySourceKey.set(`${cw.sourceSystem}:${cw.sourceSession || ''}:${cw.sourceId}`, cw.targetId);
  }

  const existingByAdmKey = new Map();
  for (const st of existingStudents) {
    const key = String(st.admissionNo || '').trim().toUpperCase().replace(/\s+/g, '');
    if (key) existingByAdmKey.set(key, st);
  }

  // Track seen admission keys across sources to detect overlapping primary + secondary entries
  const seenInPlan = new Map();
  const outcomes = [];
  const allRows = [...vidyaoneRows, ...secondaryRows];

  // Deterministic order by sourceKey + rowHash so row reordering produces identical plan identity!
  const sortedRows = [...allRows].sort(
    (a, b) => a.sourceKey.localeCompare(b.sourceKey) || String(a.rowHash || '').localeCompare(String(b.rowHash || ''))
  );

  for (let i = 0; i < sortedRows.length; i++) {
    const row = sortedRows[i];
    const checkpointGroup = Math.floor(i / checkpointSize) + 1;
    const cwLookupKey = `${row.sourceSystem}:${row.sourceSession || ''}:${row.candidate?.sourceId || row.sourceKey}`;

    if (reviewedDecisions[row.sourceKey]?.action === 'EXCLUDE') {
      outcomes.push({
        sourceSystem: row.sourceSystem,
        sourceKey: row.sourceKey,
        rowHash: row.rowHash,
        terminalLabel: 'EXCLUDED',
        reason: reviewedDecisions[row.sourceKey].reason || 'Excluded by reviewed scope decision.',
        checkpointGroup,
        candidate: row.candidate,
      });
      continue;
    }

    if (!row.valid) {
      outcomes.push({
        sourceSystem: row.sourceSystem,
        sourceKey: row.sourceKey,
        rowHash: row.rowHash,
        terminalLabel: 'REJECT',
        reason: row.errors.join('; '),
        checkpointGroup,
        candidate: row.candidate,
      });
      continue;
    }

    if (row.isDuplicateInSource) {
      outcomes.push({
        sourceSystem: row.sourceSystem,
        sourceKey: row.sourceKey,
        rowHash: row.rowHash,
        terminalLabel: 'DUPLICATE',
        reason: 'Duplicate admission identifier inside same source file.',
        checkpointGroup,
        candidate: row.candidate,
      });
      continue;
    }

    // 1. Verified crosswalk hit first
    if (crosswalkBySourceKey.has(cwLookupKey)) {
      const targetId = crosswalkBySourceKey.get(cwLookupKey);
      const target = existingStudents.find((s) => s.id === targetId);
      const nameDiff = target && target.fullName.trim().toLowerCase() !== row.candidate.fullName.trim().toLowerCase();
      if (nameDiff && !reviewedDecisions[row.sourceKey]?.approveUpdate) {
        outcomes.push({
          sourceSystem: row.sourceSystem,
          sourceKey: row.sourceKey,
          rowHash: row.rowHash,
          terminalLabel: 'CONFLICT',
          reason: 'Crosswalked student name differs from incoming source; review required.',
          targetStudentId: targetId,
          checkpointGroup,
          candidate: row.candidate,
        });
      } else if (nameDiff) {
        outcomes.push({
          sourceSystem: row.sourceSystem,
          sourceKey: row.sourceKey,
          rowHash: row.rowHash,
          terminalLabel: 'UPDATE',
          reason: reviewedDecisions[row.sourceKey].reason || 'Approved identity update via crosswalk.',
          targetStudentId: targetId,
          checkpointGroup,
          candidate: row.candidate,
        });
      } else {
        outcomes.push({
          sourceSystem: row.sourceSystem,
          sourceKey: row.sourceKey,
          rowHash: row.rowHash,
          terminalLabel: 'UNCHANGED',
          reason: 'Crosswalked record matches existing canonical student.',
          targetStudentId: targetId,
          checkpointGroup,
          candidate: row.candidate,
        });
      }
      continue;
    }

    const admKey = row.candidate.comparisonKey;

    // 2. Existing canonical student with same admissionNo (no crosswalk yet)
    if (existingByAdmKey.has(admKey)) {
      const existing = existingByAdmKey.get(admKey);
      const sameName = existing.fullName.trim().toLowerCase() === row.candidate.fullName.trim().toLowerCase();
      const sameDob = !existing.dob || !row.candidate.dob || existing.dob === row.candidate.dob;

      if (sameName && sameDob && reviewedDecisions[row.sourceKey]?.action === 'LINK') {
        outcomes.push({
          sourceSystem: row.sourceSystem,
          sourceKey: row.sourceKey,
          rowHash: row.rowHash,
          terminalLabel: 'LINK',
          reason: 'Reviewed crosswalk link to existing student record.',
          targetStudentId: existing.id,
          checkpointGroup,
          candidate: row.candidate,
        });
      } else {
        outcomes.push({
          sourceSystem: row.sourceSystem,
          sourceKey: row.sourceKey,
          rowHash: row.rowHash,
          terminalLabel: 'CONFLICT',
          reason: sameName && sameDob
            ? 'Matches existing admissionNo without verified crosswalk; office confirmation required.'
            : 'AdmissionNo collides with different name/DOB; NEVER auto-merged.',
          targetStudentId: existing.id,
          checkpointGroup,
          candidate: row.candidate,
        });
      }
      continue;
    }

    // 3. Cross-source overlap inside same combined plan (e.g., VIDYAOne + Neon)
    if (seenInPlan.has(admKey)) {
      const prior = seenInPlan.get(admKey);
      const sameName = prior.candidate.fullName.trim().toLowerCase() === row.candidate.fullName.trim().toLowerCase();
      const sameDob = !prior.candidate.dob || !row.candidate.dob || prior.candidate.dob === row.candidate.dob;
      if (sameName && sameDob && reviewedDecisions[row.sourceKey]?.action === 'LINK') {
        outcomes.push({
          sourceSystem: row.sourceSystem,
          sourceKey: row.sourceKey,
          rowHash: row.rowHash,
          terminalLabel: 'LINK',
          reason: 'Reviewed cross-source link with primary record in batch.',
          linkedSourceKey: prior.sourceKey,
          checkpointGroup,
          candidate: row.candidate,
        });
      } else {
        outcomes.push({
          sourceSystem: row.sourceSystem,
          sourceKey: row.sourceKey,
          rowHash: row.rowHash,
          terminalLabel: 'CONFLICT',
          reason: sameName && sameDob
            ? 'Overlapping admissionNo across sources requires explicit reviewed LINK decision.'
            : 'Contradictory identity fields across sources; NEVER auto-merged by recency.',
          linkedSourceKey: prior.sourceKey,
          checkpointGroup,
          candidate: row.candidate,
        });
      }
      continue;
    }

    seenInPlan.set(admKey, row);
    outcomes.push({
      sourceSystem: row.sourceSystem,
      sourceKey: row.sourceKey,
      rowHash: row.rowHash,
      terminalLabel: 'CREATE',
      reason: 'Validated new pupil record ready for isolated rehearsal.',
      checkpointGroup,
      candidate: row.candidate,
    });
  }

  // Flag existing canonical pupils missing from active export (NEVER deleted!)
  const incomingAdmKeys = new Set(Array.from(seenInPlan.keys()));
  const missingFromExport = existingStudents
    .filter((st) => st.status === 'active' && !incomingAdmKeys.has(String(st.admissionNo || '').trim().toUpperCase().replace(/\s+/g, '')))
    .map((st) => ({ studentId: st.id, admissionNo: st.admissionNo, disposition: 'RETAINED_MISSING_FROM_ACTIVE_EXPORT' }));

  const accounting = computeTerminalLabelCounts(outcomes);
  const planBody = {
    mappingVersion,
    targetSchemaVersion,
    outcomes: outcomes.map((o) => ({ sourceKey: o.sourceKey, rowHash: o.rowHash, terminalLabel: o.terminalLabel, checkpointGroup: o.checkpointGroup })),
  };
  const planDigest = sha256Hex(JSON.stringify(planBody));

  return {
    mappingVersion,
    targetSchemaVersion,
    planDigest,
    accounting,
    checkpointGroups: Math.max(0, ...outcomes.map((o) => o.checkpointGroup), 0),
    missingFromExportCount: missingFromExport.length,
    missingFromExport,
    outcomes,
  };
}

/**
 * Sanitised summary for CI / chat — ZERO names, admission numbers, phones, emails, or raw rows!
 */
export function buildSanitisedSummary(plan, extra = {}) {
  return {
    mappingVersion: plan.mappingVersion,
    targetSchemaVersion: plan.targetSchemaVersion,
    planDigest: plan.planDigest,
    totalRows: plan.accounting.total,
    balanced: plan.accounting.balanced,
    counts: plan.accounting.counts,
    checkpointGroups: plan.checkpointGroups,
    missingFromExportCount: plan.missingFromExportCount,
    ...extra,
  };
}
