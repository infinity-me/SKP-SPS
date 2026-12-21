import crypto from 'node:crypto';
import registryDomain from '../../packages/domain/src/registry.js';

const {
  VIDYAONE_COL_ALIASES,
  admissionComparisonKey,
  mapClassStrict,
  mapSectionStrict,
  normalizeGender,
  normalizePhoneCandidate,
  parseCsvStrict,
  parseDateOnlyStrict,
  preserveStringIdentifier,
  resolveAliasedHeader,
} = registryDomain;

export function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Strict VIDYAOne CSV adapter (19-column format + aliases).
 * - Strips Category / Religion / AadharNo / passwords at parse boundary.
 * - Preserves leading zeroes on AdmissionNo, SrNo, and Pincode.
 * - Rejects missing/unknown Class or Section (never defaults to Class I / A).
 * - Keeps FatherName/MotherName & phones strictly as UNVERIFIED candidates.
 * - Never fabricates school address into student address fields.
 */
export function parseVidyaoneCsv(csvText, { sourceSession = '' } = {}) {
  const digest = sha256Hex(csvText);
  const parsed = parseCsvStrict(csvText);
  if (!parsed.ok) {
    return { ok: false, digest, code: parsed.code, message: parsed.message };
  }

  const h = parsed.headers;
  const cols = {};
  for (const [k, aliases] of Object.entries(VIDYAONE_COL_ALIASES)) {
    cols[k] = resolveAliasedHeader(h, aliases);
  }

  const missingRequired = ['admissionNo', 'fullName', 'className', 'section'].filter((k) => !cols[k]);
  if (missingRequired.length > 0) {
    return {
      ok: false,
      digest,
      code: 'MISSING_REQUIRED_COLUMNS',
      message: `Missing required VIDYAOne columns: ${missingRequired.join(', ')}.`,
      excludedHeaders: parsed.excludedHeaders,
    };
  }

  const shapeErrors = new Set(parsed.rowShapeErrors.map((e) => e.rowNumber));
  const seenKeys = new Map();
  const rows = [];

  for (const rec of parsed.records) {
    if (shapeErrors.has(rec.rowNumber)) {
      rows.push({
        sourceSystem: 'vidyaone_csv',
        sourceSession,
        sourceKey: `row:${rec.rowNumber}`,
        rowNumber: rec.rowNumber,
        rowHash: sha256Hex(JSON.stringify(rec.data)),
        valid: false,
        errors: ['Column count mismatch with header row.'],
        candidate: null,
      });
      continue;
    }

    const admissionNo = preserveStringIdentifier(rec.data[cols.admissionNo]);
    const srNo = cols.srNo ? preserveStringIdentifier(rec.data[cols.srNo]) || null : null;
    const fullName = String(rec.data[cols.fullName] ?? '').trim().normalize('NFC');
    const className = mapClassStrict(rec.data[cols.className]);
    const section = mapSectionStrict(rec.data[cols.section]);
    const dobRes = cols.dob ? parseDateOnlyStrict(rec.data[cols.dob]) : { ok: true, value: null };
    const admDateRes = cols.admissionDate ? parseDateOnlyStrict(rec.data[cols.admissionDate]) : { ok: true, value: null };
    const gender = cols.gender ? normalizeGender(rec.data[cols.gender]) : null;
    const mobileVal = cols.mobile ? String(rec.data[cols.mobile] ?? '').trim() : '';
    const parentMobileVal = cols.parentMobile ? String(rec.data[cols.parentMobile] ?? '').trim() : '';
    const phoneNorm = normalizePhoneCandidate(mobileVal || parentMobileVal);
    const emailRaw = cols.email ? String(rec.data[cols.email] ?? '').trim().toLowerCase() : '';
    const pinRaw = cols.pincode ? preserveStringIdentifier(rec.data[cols.pincode]) : '';
    const rollRaw = cols.rollNo ? String(rec.data[cols.rollNo] ?? '').trim() : '';
    const rollNo = /^\d+$/.test(rollRaw) && Number(rollRaw) > 0 ? Number(rollRaw) : null;

    const errors = [];
    if (!admissionNo) errors.push('missing AdmissionNo');
    if (!fullName) errors.push('missing StudentName');
    if (!className) errors.push(`invalid/missing ClassName "${String(rec.data[cols.className] ?? '').trim()}"`);
    if (!section) errors.push(`invalid/missing Section "${String(rec.data[cols.section] ?? '').trim()}"`);
    if (!dobRes.ok) errors.push(`invalid DOB (${dobRes.reason})`);
    if (!admDateRes.ok) errors.push(`invalid AdmissionDate (${admDateRes.reason})`);

    const compKey = admissionNo ? admissionComparisonKey(admissionNo) : `row:${rec.rowNumber}`;
    const isJoinDup = admissionNo && seenKeys.has(compKey);
    if (admissionNo && !seenKeys.has(compKey)) seenKeys.set(compKey, rec.rowNumber);

    const candidate = {
      sourceSystem: 'vidyaone_csv',
      sourceSession,
      sourceId: admissionNo || `row:${rec.rowNumber}`,
      comparisonKey: compKey,
      admissionNo,
      srNo,
      fullName,
      dob: dobRes.value,
      gender,
      admissionDate: admDateRes.value,
      className,
      section,
      rollNo,
      contacts: {
        phoneCandidate: phoneNorm.value,
        phoneValid: phoneNorm.valid,
        emailCandidate: emailRaw || null,
      },
      address: {
        line: cols.address ? String(rec.data[cols.address] ?? '').trim() || null : null,
        city: cols.city ? String(rec.data[cols.city] ?? '').trim() || null : null,
        state: cols.state ? String(rec.data[cols.state] ?? '').trim() || null : null,
        pinCode: pinRaw || null,
      },
      guardianCandidates: [
        cols.fatherName && String(rec.data[cols.fatherName] ?? '').trim()
          ? { fullName: String(rec.data[cols.fatherName]).trim(), relationshipHint: 'father', phoneCandidate: phoneNorm.value }
          : null,
        cols.motherName && String(rec.data[cols.motherName] ?? '').trim()
          ? { fullName: String(rec.data[cols.motherName]).trim(), relationshipHint: 'mother', phoneCandidate: phoneNorm.value }
          : null,
      ].filter(Boolean),
    };

    rows.push({
      sourceSystem: 'vidyaone_csv',
      sourceSession,
      sourceKey: `${sourceSession}:${admissionNo || `row-${rec.rowNumber}`}`,
      rowNumber: rec.rowNumber,
      rowHash: sha256Hex(JSON.stringify(candidate)),
      valid: errors.length === 0,
      isDuplicateInSource: Boolean(isJoinDup),
      errors,
      candidate,
    });
  }

  return {
    ok: true,
    sourceSystem: 'vidyaone_csv',
    sourceSession,
    digest,
    excludedHeaders: parsed.excludedHeaders,
    totalRows: rows.length,
    duplicateCountInSource: rows.filter((r) => r.isDuplicateInSource).length,
    rows,
  };
}
