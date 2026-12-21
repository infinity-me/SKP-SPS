import crypto from 'node:crypto';
import registryDomain from '../../packages/domain/src/registry.js';

const {
  admissionComparisonKey,
  mapClassStrict,
  mapSectionStrict,
  normalizePhoneCandidate,
  parseDateOnlyStrict,
  preserveStringIdentifier,
} = registryDomain;

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Authorized read-only Neon/Prisma snapshot adapter.
 * - Permanently strips password hashes, googleId, tokens, secrets, and session material.
 * - Preserves `User.id` and `Student.id` strictly as source crosswalk keys (NEVER as target UUID PKs!).
 * - Distinguishes `missing`, `absent`, `exempt`, and `0` numeric marks.
 * - Treats legacy `Fee.paid` strictly as UNVERIFIED reconciliation evidence — NEVER mints payments/receipts!
 */
export function parseNeonSnapshot(snapshotObj, { sourceSession = 'legacy_neon' } = {}) {
  const rawString = JSON.stringify(snapshotObj || {});
  const digest = sha256Hex(rawString);

  if (!snapshotObj || typeof snapshotObj !== 'object' || !Array.isArray(snapshotObj.students)) {
    return {
      ok: false,
      digest,
      code: 'INVALID_NEON_SNAPSHOT',
      message: 'Snapshot JSON must include a `students` array.',
    };
  }

  const usersById = new Map();
  for (const u of snapshotObj.users || []) {
    if (!u || u.id === undefined) continue;
    // Strip ALL auth/credential fields explicitly at ingestion!
    usersById.set(String(u.id), {
      legacyUserId: String(u.id),
      name: String(u.name ?? '').trim().normalize('NFC'),
      email: u.email ? String(u.email).trim().toLowerCase() : null,
      phone: u.phone ? String(u.phone).trim() : null,
      role: u.role ? String(u.role) : null,
      // Intentionally dropped: password, googleId, profilePic base64, tokens
    });
  }

  const rows = [];
  for (let i = 0; i < snapshotObj.students.length; i++) {
    const s = snapshotObj.students[i];
    const u = usersById.get(String(s.userId)) || {};
    const admissionNo = preserveStringIdentifier(s.admissionNo);
    const fullName = String(u.name || s.name || '').trim().normalize('NFC');
    const className = mapClassStrict(s.class);
    const section = mapSectionStrict(s.section);
    const dobRaw = s.dob ? String(s.dob).slice(0, 10) : '';
    const dobRes = parseDateOnlyStrict(dobRaw);
    const phoneNorm = normalizePhoneCandidate(s.phone || u.phone || '');

    const errors = [];
    if (!admissionNo) errors.push('missing admissionNo');
    if (!fullName) errors.push('missing student name');
    if (!className) errors.push(`invalid/missing class "${String(s.class ?? '')}"`);
    if (!section) errors.push(`invalid/missing section "${String(s.section ?? '')}"`);
    if (!dobRes.ok) errors.push(`invalid dob (${dobRes.reason})`);

    const candidate = {
      sourceSystem: 'neon_export',
      sourceSession,
      sourceId: String(s.id ?? admissionNo),
      legacyUserId: s.userId !== undefined ? String(s.userId) : null,
      comparisonKey: admissionNo ? admissionComparisonKey(admissionNo) : `neon:${s.id ?? i}`,
      admissionNo,
      srNo: null,
      fullName,
      dob: dobRes.value,
      gender: null,
      admissionDate: null,
      className,
      section,
      rollNo: Number.isInteger(s.rollNo) && s.rollNo > 0 ? s.rollNo : null,
      contacts: {
        phoneCandidate: phoneNorm.value,
        phoneValid: phoneNorm.valid,
        emailCandidate: u.email && !u.email.endsWith('@skpschool.com') ? u.email : null,
      },
      address: s.address ? { line: String(s.address).trim(), city: null, state: null, pinCode: null } : null,
      guardianCandidates: s.parentName
        ? [{ fullName: String(s.parentName).trim(), relationshipHint: 'parent', phoneCandidate: phoneNorm.value }]
        : [],
      hasLegacyPhoto: Boolean(s.photo),
    };

    rows.push({
      sourceSystem: 'neon_export',
      sourceSession,
      sourceKey: `${sourceSession}:student:${candidate.sourceId}`,
      rowNumber: i + 1,
      rowHash: sha256Hex(JSON.stringify(candidate)),
      valid: errors.length === 0,
      isDuplicateInSource: false,
      errors,
      candidate,
    });
  }

  // Inventory legacy attendance & results preserving missing / absent / exempt / 0 distinctions!
  const attendanceSummary = { total: 0, byStatus: {} };
  for (const a of snapshotObj.attendance || []) {
    attendanceSummary.total++;
    const st = a?.status ? String(a.status) : 'missing';
    attendanceSummary.byStatus[st] = (attendanceSummary.byStatus[st] || 0) + 1;
  }

  const resultsSummary = { total: 0, scored: 0, zeroScore: 0, absent: 0, exempt: 0, missing: 0 };
  for (const r of snapshotObj.results || []) {
    resultsSummary.total++;
    const outcome = r?.outcome || null;
    if (outcome === 'absent') resultsSummary.absent++;
    else if (outcome === 'exempt') resultsSummary.exempt++;
    else if (r?.marks === null || r?.marks === undefined) resultsSummary.missing++;
    else if (Number(r.marks) === 0) resultsSummary.zeroScore++;
    else resultsSummary.scored++;
  }

  // Legacy Fee rows: STRICTLY unverified reconciliation evidence (mock payment could mark paid!)
  const feeEvidence = {
    totalRecords: 0,
    unverifiedPaidFlagCount: 0,
    unverifiedPendingCount: 0,
    unverifiedPaidPaise: 0,
    unverifiedPendingPaise: 0,
    receiptsMinted: 0, // ALWAYS 0!
    notice: 'Legacy Fee.paid flags are unverified evidence only; zero verified payments or receipts are generated.',
  };
  for (const f of snapshotObj.fees || []) {
    feeEvidence.totalRecords++;
    const amtNum = Number(f?.amount);
    const paise = Number.isFinite(amtNum) && amtNum >= 0 ? Math.round(amtNum * 100) : 0;
    if (String(f?.status).toLowerCase() === 'paid') {
      feeEvidence.unverifiedPaidFlagCount++;
      feeEvidence.unverifiedPaidPaise += paise;
    } else {
      feeEvidence.unverifiedPendingCount++;
      feeEvidence.unverifiedPendingPaise += paise;
    }
  }

  return {
    ok: true,
    sourceSystem: 'neon_export',
    sourceSession,
    digest,
    totalRows: rows.length,
    rows,
    historicalAcademics: {
      attendance: Array.isArray(snapshotObj.attendance) ? attendanceSummary : { available: false },
      results: Array.isArray(snapshotObj.results) ? resultsSummary : { available: false },
    },
    feeEvidence: Array.isArray(snapshotObj.fees) ? feeEvidence : { available: false, receiptsMinted: 0 },
  };
}
