'use strict';

/**
 * Shared pure Phase 2 Student Registry & Migration domain rules.
 * Zero DB, HTTP, Node-FS, or framework dependencies — safe in Workers, browser, CLI, and tests.
 */

const TERMINAL_LABELS = Object.freeze([
  'CREATE',
  'LINK',
  'UPDATE',
  'UNCHANGED',
  'DUPLICATE',
  'CONFLICT',
  'REJECT',
  'EXCLUDED',
]);

const DEFAULT_EXCLUDED_COLUMNS = Object.freeze(new Set([
  'category',
  'caste',
  'st_caste',
  'religion',
  'st_religion',
  'aadhar',
  'aadharno',
  'aadhaar',
  'aadhaarno',
  'st_aadhar',
  'uidai',
  'password',
  'passwordhash',
  'googleid',
  'refreshtoken',
  'accesstoken',
  'token',
  'secret',
]));

const VIDYAONE_COL_ALIASES = Object.freeze({
  admissionNo: ['AdmissionNo', 'Admission No', 'REGNO', 'St_RegNo', 'Adm No', 'ADMNO', 'Registration No'],
  srNo: ['SrNo', 'SR No', 'SR_NO', 'St_SrNo', 'SerialNo'],
  fullName: ['StudentName', 'Student Name', 'NAME', 'Name', 'STUDENT_NAME', 'st_name', 'Full Name'],
  fatherName: ['FatherName', 'Father Name', 'FATHER', 'St_Fname', "Father's Name"],
  motherName: ['MotherName', 'Mother Name', 'MOTHER', 'St_Mname', "Mother's Name"],
  dob: ['DateOfBirth', 'DOB', 'Date of Birth', 'St_DOB', 'DATEOFBIRTH'],
  gender: ['Gender', 'GENDER', 'Sex', 'St_Sex'],
  mobile: ['Mobile', 'MOBILE', 'Phone', 'St_Mobile', 'Contact'],
  parentMobile: ['ParentMobile', 'Parent Mobile', 'Guardian Mobile', 'GuardianMobile'],
  email: ['Email', 'EMAIL', 'St_Email'],
  address: ['Address', 'ADDRESS', 'St_Address'],
  city: ['City', 'CITY', 'St_City'],
  state: ['State', 'STATE', 'St_State'],
  pincode: ['Pincode', 'PINCODE', 'Pin Code', 'PostalCode', 'St_Pincode'],
  className: ['ClassName', 'Class', 'CLASS', 'Cl_Name', 'CLASSNAME', 'Class Name'],
  section: ['Section', 'SECTION', 'Se_Name', 'SEC'],
  admissionDate: ['AdmissionDate', 'Admission Date', 'St_RegDate', 'ADMDATE'],
  rollNo: ['RollNo', 'Roll No', 'ROLL_NO', 'Roll'],
});

const CLASS_ALIAS_MAP = Object.freeze({
  'NURSERY': 'Nursery',
  'NUR': 'Nursery',
  'LKG': 'LKG',
  'L.K.G': 'LKG',
  'L.K.G.': 'LKG',
  'UKG': 'UKG',
  'U.K.G': 'UKG',
  'U.K.G.': 'UKG',
  'I': 'Class I', '1': 'Class I', '01': 'Class I', 'CLASS I': 'Class I', 'CLASS 1': 'Class I', 'STD 1': 'Class I', 'STD I': 'Class I',
  'II': 'Class II', '2': 'Class II', '02': 'Class II', 'CLASS II': 'Class II', 'CLASS 2': 'Class II', 'STD 2': 'Class II', 'STD II': 'Class II',
  'III': 'Class III', '3': 'Class III', '03': 'Class III', 'CLASS III': 'Class III', 'CLASS 3': 'Class III', 'STD 3': 'Class III', 'STD III': 'Class III',
  'IV': 'Class IV', '4': 'Class IV', '04': 'Class IV', 'CLASS IV': 'Class IV', 'CLASS 4': 'Class IV', 'STD 4': 'Class IV', 'STD IV': 'Class IV',
  'V': 'Class V', '5': 'Class V', '05': 'Class V', 'CLASS V': 'Class V', 'CLASS 5': 'Class V', 'STD 5': 'Class V', 'STD V': 'Class V',
  'VI': 'Class VI', '6': 'Class VI', '06': 'Class VI', 'CLASS VI': 'Class VI', 'CLASS 6': 'Class VI', 'STD 6': 'Class VI', 'STD VI': 'Class VI',
  'VII': 'Class VII', '7': 'Class VII', '07': 'Class VII', 'CLASS VII': 'Class VII', 'CLASS 7': 'Class VII', 'STD 7': 'Class VII', 'STD VII': 'Class VII',
  'VIII': 'Class VIII', '8': 'Class VIII', '08': 'Class VIII', 'CLASS VIII': 'Class VIII', 'CLASS 8': 'Class VIII', 'STD 8': 'Class VIII', 'STD VIII': 'Class VIII',
  'IX': 'Class IX', '9': 'Class IX', '09': 'Class IX', 'CLASS IX': 'Class IX', 'CLASS 9': 'Class IX', 'STD 9': 'Class IX', 'STD IX': 'Class IX',
  'X': 'Class X', '10': 'Class X', 'CLASS X': 'Class X', 'CLASS 10': 'Class X', 'STD 10': 'Class X', 'STD X': 'Class X',
  'XI': 'Class XI', '11': 'Class XI', 'CLASS XI': 'Class XI', 'CLASS 11': 'Class XI', 'STD 11': 'Class XI', 'STD XI': 'Class XI',
  'XII': 'Class XII', '12': 'Class XII', 'CLASS XII': 'Class XII', 'CLASS 12': 'Class XII', 'STD 12': 'Class XII', 'STD XII': 'Class XII',
});

const STUDENT_STATUS_TRANSITIONS = Object.freeze({
  active: Object.freeze(['withdrawn', 'graduated', 'transferred', 'archived']),
  withdrawn: Object.freeze(['active', 'archived']),
  transferred: Object.freeze(['active', 'archived']),
  graduated: Object.freeze(['archived']),
  archived: Object.freeze([]),
});

function normalizeHeaderKey(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');
}

function isSensitiveExcludedColumn(header) {
  return DEFAULT_EXCLUDED_COLUMNS.has(normalizeHeaderKey(header));
}

function preserveStringIdentifier(raw) {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim();
}

function admissionComparisonKey(raw) {
  return preserveStringIdentifier(raw).toUpperCase().replace(/\s+/g, '');
}

function mapClassStrict(raw) {
  const cleaned = String(raw ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (!cleaned) return null;
  return CLASS_ALIAS_MAP[cleaned] || null;
}

/**
 * Preserves meaningful multi-character sections (e.g., "A", "B", "SCI-A", "ROSE")
 * while stripping an optional leading "Section " prefix. Never defaults blank to "A"!
 */
function mapSectionStrict(raw) {
  const cleaned = String(raw ?? '').trim().replace(/^section\s+/i, '').trim();
  if (!cleaned) return null;
  if (cleaned.length > 20 || /[\r\n\t]/.test(cleaned)) return null;
  return cleaned.toUpperCase();
}

/**
 * Strict date-only YYYY-MM-DD validator. Rejects ambiguous DD/MM/YYYY or MM/DD/YYYY strings!
 */
function parseDateOnlyStrict(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return { ok: true, value: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return { ok: false, value: null, reason: 'Expected YYYY-MM-DD date format (ambiguous dates quarantined).' };
  }
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return { ok: false, value: null, reason: `Calendar date "${s}" does not exist.` };
  }
  return { ok: true, value: s };
}

function normalizeGender(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'm' || s === 'male' || s === 'boy') return 'male';
  if (s === 'f' || s === 'female' || s === 'girl') return 'female';
  if (s === 'other' || s === 'o') return 'other';
  if (s === 'prefer_not_to_say') return 'prefer_not_to_say';
  return null;
}

function normalizePhoneCandidate(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return { value: null, valid: true };
  const digits = s.replace(/\D/g, '');
  if (digits.length === 10) return { value: digits, valid: true };
  if (digits.length === 12 && digits.startsWith('91')) return { value: digits.slice(2), valid: true };
  return { value: s, valid: false };
}

function maskPhone(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `${'*'.repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

function maskEmail(raw) {
  if (!raw || !String(raw).includes('@')) return null;
  const [local, domain] = String(raw).split('@');
  return `${local.slice(0, 1)}***@${domain}`;
}

/**
 * Neutralize spreadsheet formula injection when exporting CSV/XLSX cells.
 * Preserves normal strings & numbers untouched.
 */
function escapeSpreadsheetCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function serializeCsvRow(cells) {
  return cells
    .map((cell) => {
      const safe = escapeSpreadsheetCell(cell);
      if (/[",\r\n]/.test(safe)) {
        return `"${safe.replace(/"/g, '""')}"`;
      }
      return safe;
    })
    .join(',');
}

/**
 * Standards-compliant RFC 4180 CSV parser (used identically in preview, UI, API, and CLI!).
 * Handles UTF-8 BOM, CRLF/LF, quoted commas, escaped quotes (""), multiline addresses, Unicode/Hindi,
 * leading zeroes. Rejects duplicate headers, malformed quotes, oversized inputs.
 */
function parseCsvStrict(inputText, { maxBytes = 10 * 1024 * 1024, maxRows = 5000 } = {}) {
  if (typeof inputText !== 'string') {
    return { ok: false, code: 'INVALID_CSV_TYPE', message: 'CSV input must be UTF-8 text.' };
  }
  const byteLen = new TextEncoder().encode(inputText).length;
  if (byteLen > maxBytes) {
    return { ok: false, code: 'CSV_TOO_LARGE', message: `CSV exceeds maximum size of ${maxBytes} bytes.` };
  }

  const text = inputText.replace(/^\uFEFF/, '');
  if (!text.trim()) {
    return { ok: false, code: 'EMPTY_CSV', message: 'CSV file is empty.' };
  }

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      if (field.length > 0) {
        return { ok: false, code: 'MALFORMED_QUOTE', message: `Unexpected quote inside unquoted field at row ${rows.length + 1}.` };
      }
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    return { ok: false, code: 'UNCLOSED_QUOTE', message: `Unclosed quoted field near row ${rows.length + 1}.` };
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Strip trailing completely blank rows
  const nonEmptyRows = rows.filter((r) => r.some((cell) => cell.trim() !== ''));
  if (nonEmptyRows.length < 2) {
    return { ok: false, code: 'NO_DATA_ROWS', message: 'CSV must contain a header row and at least one data row.' };
  }

  const headers = nonEmptyRows[0].map((h) => h.trim());
  if (headers.some((h) => !h)) {
    return { ok: false, code: 'BLANK_HEADER', message: 'CSV contains an empty column header.' };
  }

  const seenHeaders = new Set();
  const duplicateHeaders = [];
  for (const h of headers) {
    const key = h.toLowerCase();
    if (seenHeaders.has(key)) duplicateHeaders.push(h);
    seenHeaders.add(key);
  }
  if (duplicateHeaders.length > 0) {
    return {
      ok: false,
      code: 'DUPLICATE_HEADERS',
      message: `Duplicate column headers detected: ${duplicateHeaders.join(', ')}.`,
      duplicateHeaders,
    };
  }

  const dataRows = nonEmptyRows.slice(1);
  if (dataRows.length > maxRows) {
    return { ok: false, code: 'TOO_MANY_ROWS', message: `CSV has ${dataRows.length} rows, exceeding max ${maxRows}.` };
  }

  const excludedHeaders = headers.filter((h) => isSensitiveExcludedColumn(h));
  const safeHeaders = headers.filter((h) => !isSensitiveExcludedColumn(h));

  const records = [];
  const rowShapeErrors = [];
  for (let i = 0; i < dataRows.length; i++) {
    const cells = dataRows[i];
    if (cells.length !== headers.length) {
      rowShapeErrors.push({
        rowNumber: i + 2,
        expectedColumns: headers.length,
        actualColumns: cells.length,
      });
    }
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      const h = headers[c];
      // Exclude sensitive columns at parse boundary — never carried into previews or logs!
      if (isSensitiveExcludedColumn(h)) continue;
      obj[h] = cells[c] ?? '';
    }
    records.push({ rowNumber: i + 2, data: obj });
  }

  return {
    ok: true,
    headers: safeHeaders,
    excludedHeaders,
    totalRows: records.length,
    rowShapeErrors,
    records,
  };
}

function resolveAliasedHeader(headers, aliases) {
  for (const alias of aliases) {
    const found = headers.find((h) => h.trim().toLowerCase() === alias.toLowerCase());
    if (found) return found;
  }
  return null;
}

function computeTerminalLabelCounts(outcomes) {
  const counts = {
    CREATE: 0,
    LINK: 0,
    UPDATE: 0,
    UNCHANGED: 0,
    DUPLICATE: 0,
    CONFLICT: 0,
    REJECT: 0,
    EXCLUDED: 0,
  };
  for (const item of outcomes) {
    if (!TERMINAL_LABELS.includes(item.terminalLabel)) {
      throw new Error(`Invalid terminal label: ${item.terminalLabel}`);
    }
    counts[item.terminalLabel]++;
  }
  const sum = Object.values(counts).reduce((a, b) => a + b, 0);
  if (sum !== outcomes.length) {
    throw new Error(`Outcome accounting mismatch: sum=${sum} expected=${outcomes.length}`);
  }
  return { total: outcomes.length, counts, balanced: sum === outcomes.length };
}

function canTransitionStudentStatus(from, to) {
  const allowed = STUDENT_STATUS_TRANSITIONS[from];
  if (!allowed) return false;
  return allowed.includes(to);
}

/**
 * Pure enrolment overlap detector matching Postgres daterange(from, to ?? infinity, '[]').
 */
function dateRangesOverlapInclusive(aFrom, aTo, bFrom, bTo) {
  const aEnd = aTo || '9999-12-31';
  const bEnd = bTo || '9999-12-31';
  return aFrom <= bEnd && bFrom <= aEnd;
}

module.exports = {
  TERMINAL_LABELS,
  DEFAULT_EXCLUDED_COLUMNS,
  VIDYAONE_COL_ALIASES,
  CLASS_ALIAS_MAP,
  STUDENT_STATUS_TRANSITIONS,
  normalizeHeaderKey,
  isSensitiveExcludedColumn,
  preserveStringIdentifier,
  admissionComparisonKey,
  mapClassStrict,
  mapSectionStrict,
  parseDateOnlyStrict,
  normalizeGender,
  normalizePhoneCandidate,
  maskPhone,
  maskEmail,
  escapeSpreadsheetCell,
  serializeCsvRow,
  parseCsvStrict,
  resolveAliasedHeader,
  computeTerminalLabelCounts,
  canTransitionStudentStatus,
  dateRangesOverlapInclusive,
};
