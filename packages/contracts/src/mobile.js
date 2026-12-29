'use strict';

/**
 * Portable versioned mobile & web shared contract helpers (P8-00.1..P8-00.5, P8-B).
 * Zero Node-only, DOM, or privileged dependencies — safe in Cloudflare Workers,
 * Next.js, Node tests, and React Native / Expo.
 *
 * NOTE: Legacy `packages/contracts/src/index.js` remains untouched so older
 * Express/numeric-ID consumers do not regress. All Phase 8+ callers use these
 * UUID- and capability-based contracts.
 */

const MOBILE_CONTRACT_VERSION = '2026.12.1';
const MIN_SUPPORTED_APP_VERSION = '0.1.0';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const AUTHORITATIVE_ROLE_CODES = Object.freeze([
  'admin',
  'it_admin',
  'principal',
  'director',
  'accountant',
  'cashier',
  'receptionist',
  'admissions',
  'academic_coordinator',
  'teacher',
  'student',
  'guardian',
  'hr',
  'librarian',
  'transport_manager',
  'nurse',
  'counsellor',
  'warden',
  'driver',
  'guard',
  'cms_editor',
  'cms_publisher',
  'storekeeper',
  'procurement_officer',
]);

const FAMILY_MODE_ROLES = Object.freeze(['student', 'guardian']);
const STAFF_APP_ROLES = Object.freeze(
  AUTHORITATIVE_ROLE_CODES.filter((r) => !FAMILY_MODE_ROLES.includes(r))
);

/**
 * Canonical child-selection parser (P8-00.1).
 * - Canonical query/body field: `studentId` (UUID)
 * - Documented compatibility alias: `childId` (UUID)
 * - Optional web link alias (query only when enabled): `child`
 * Rejects malformed, duplicate, or conflicting values BEFORE any DB lookup.
 */
function parseChildSelectionFromSearchParams(searchParams, options = {}) {
  const allowWebAlias = Boolean(options.allowWebAlias);
  const sVals = searchParams.getAll('studentId').map((v) => String(v || '').trim()).filter(Boolean);
  const cVals = searchParams.getAll('childId').map((v) => String(v || '').trim()).filter(Boolean);
  const wVals = allowWebAlias
    ? searchParams.getAll('child').map((v) => String(v || '').trim()).filter(Boolean)
    : [];

  if (sVals.length > 1 || cVals.length > 1 || wVals.length > 1) {
    return {
      ok: false,
      status: 422,
      code: 'DUPLICATE_CHILD_PARAM',
      message: 'Provide only one studentId value.',
    };
  }

  const all = [...sVals, ...cVals, ...wVals];
  if (all.length === 0) {
    return { ok: true, studentId: null, source: null };
  }

  const uniqueLower = new Set(all.map((v) => v.toLowerCase()));
  if (uniqueLower.size > 1) {
    return {
      ok: false,
      status: 422,
      code: 'CONFLICTING_CHILD_PARAMS',
      message: 'Conflicting studentId and childId parameters were supplied.',
    };
  }

  const candidate = all[0];
  if (!UUID_RE.test(candidate)) {
    return {
      ok: false,
      status: 422,
      code: 'INVALID_STUDENT_ID',
      message: 'studentId must be a valid identifier.',
    };
  }

  const source = sVals.length === 1 ? 'studentId' : cVals.length === 1 ? 'childId' : 'child';
  return { ok: true, studentId: candidate.toLowerCase(), source };
}

function parseChildSelectionFromBody(body = {}) {
  const hasS = body && body.studentId !== undefined && body.studentId !== null && String(body.studentId).trim() !== '';
  const hasC = body && body.childId !== undefined && body.childId !== null && String(body.childId).trim() !== '';
  if (!hasS && !hasC) {
    return { ok: true, studentId: null, source: null };
  }
  const sVal = hasS ? String(body.studentId).trim() : null;
  const cVal = hasC ? String(body.childId).trim() : null;
  if (sVal && cVal && sVal.toLowerCase() !== cVal.toLowerCase()) {
    return {
      ok: false,
      status: 422,
      code: 'CONFLICTING_CHILD_PARAMS',
      message: 'Conflicting studentId and childId fields were supplied.',
    };
  }
  const candidate = sVal || cVal;
  if (!UUID_RE.test(candidate)) {
    return {
      ok: false,
      status: 422,
      code: 'INVALID_STUDENT_ID',
      message: 'studentId must be a valid identifier.',
    };
  }
  return { ok: true, studentId: candidate.toLowerCase(), source: sVal ? 'studentId' : 'childId' };
}

/**
 * Classifies eligible subjects for a Family request without silent sibling[0] fallback.
 * - For sensitive writes (`requireExplicitForMulti: true` and `allowAutoSingle: false`),
 *   an explicit validated `studentId` is always required.
 * - For read-only requests: 1 eligible subject auto-selects when unambiguous;
 *   >1 eligible subjects with no selection returns `requiresChildSelection: true`.
 */
function resolveSubjectSelection({ eligibleStudents, requestedStudentId, allowAutoSingle = true }) {
  const list = Array.isArray(eligibleStudents) ? eligibleStudents : [];
  if (requestedStudentId) {
    const match = list.find((s) => String(s.studentId).toLowerCase() === requestedStudentId.toLowerCase());
    if (!match) {
      return { ok: false, status: 403, code: 'CHILD_ACCESS_DENIED', message: 'You do not have active permission to view this student.' };
    }
    return { ok: true, status: 'selected', student: match, requiresChildSelection: false };
  }
  if (list.length === 0) {
    return { ok: true, status: 'none', student: null, requiresChildSelection: false };
  }
  if (list.length === 1 && allowAutoSingle) {
    return { ok: true, status: 'auto_single', student: list[0], requiresChildSelection: false };
  }
  return {
    ok: true,
    status: 'requires_selection',
    student: null,
    requiresChildSelection: true,
  };
}

/**
 * Canonical cache key namespace separating app, account, school, role, student, session, resource (09-FAMILY-ACCESS.md).
 */
function buildScopedCacheKey({ app, accountId, schoolId, roleCode, studentId, sessionId, resource }) {
  const clean = (v) => String(v || '_none_').replace(/[^a-zA-Z0-9._-]/g, '_');
  return [
    clean(app),
    clean(accountId),
    clean(schoolId),
    clean(roleCode),
    clean(studentId),
    clean(sessionId),
    clean(resource),
  ].join('::');
}

/**
 * Attendance draft operation key binding (P8-00.3 & P8-I).
 */
function buildAttendanceOperationKey({ schoolId, sectionId, sessionDate, period, actorProfileId, nonce }) {
  const p = period === null || period === undefined ? 'daily' : `p${period}`;
  const clean = (v) => String(v || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return `att:${clean(schoolId).slice(0, 8)}:${clean(sectionId).slice(0, 8)}:${clean(sessionDate)}:${p}:${clean(actorProfileId).slice(0, 8)}:${clean(nonce)}`;
}

/**
 * Checks whether an installed client version meets a minimum semver (major.minor.patch).
 */
function isClientVersionSupported(clientVersion, minVersion = MIN_SUPPORTED_APP_VERSION) {
  const parse = (v) => String(v || '').trim().split('.').map((n) => Number.parseInt(n, 10));
  const a = parse(clientVersion);
  const b = parse(minVersion);
  if (a.length < 3 || b.length < 3 || a.some(Number.isNaN) || b.some(Number.isNaN)) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return true;
}

/**
 * Validates that an incoming auth header pair is never mixed/ambiguous (P8-00.4).
 */
function classifyAuthTransport({ authorizationHeader, hasSupabaseAuthCookie }) {
  const rawAuth = typeof authorizationHeader === 'string' ? authorizationHeader.trim() : '';
  const hasBearer = rawAuth.length > 0;
  if (hasBearer && hasSupabaseAuthCookie) {
    return {
      ok: false,
      status: 400,
      code: 'AMBIGUOUS_CREDENTIALS',
      message: 'Do not send both browser session cookies and an Authorization header.',
    };
  }
  if (!hasBearer) {
    return { ok: true, mode: 'cookie', token: null };
  }
  const m = rawAuth.match(/^Bearer\s+([^\s]+)$/i);
  if (!m || m[1].length < 20) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_BEARER_TOKEN',
      message: 'Invalid Bearer authorization token.',
    };
  }
  return { ok: true, mode: 'bearer', token: m[1] };
}

/**
 * Safe relative deep-link sanitizer preventing open redirects and token leaks (P8-J).
 */
function sanitizeAppDeepLink(rawUrl, allowedPrefixes = ['/home', '/academics', '/tasks', '/inbox', '/more', '/today', '/schedule', '/work', '/dashboard']) {
  const raw = String(rawUrl || '').trim();
  if (!raw || raw.length > 300) return null;
  if (/access_token|refresh_token|id_token|password|secret|code=/i.test(raw)) return null;
  let pathname = raw;
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
      const u = new URL(raw);
      if (u.protocol !== 'skpfamily:' && u.protocol !== 'skpstaff:' && u.hostname !== 'skpsps.in' && u.hostname !== 'skp-school-os-staging.mauryaman2005.workers.dev') {
        return null;
      }
      pathname = `${u.pathname}${u.search}`;
    }
  } catch {
    return null;
  }
  if (!pathname.startsWith('/') || pathname.startsWith('//')) return null;
  const basePath = pathname.split('?')[0];
  if (!allowedPrefixes.some((p) => basePath === p || basePath.startsWith(`${p}/`))) {
    return null;
  }
  return pathname;
}

/**
 * Privacy-safe lock-screen notification payload filter (P8-J).
 * Strips names, marks, balances, diagnoses, and bank refs from push banners.
 */
function buildGenericPushPreview({ domain, requestId }) {
  const map = {
    attendance: { titleEn: 'SKP School Update', bodyEn: 'Attendance update available in SKP Family.', titleHi: 'SKP स्कूल सूचना', bodyHi: 'उपस्थिति से जुड़ा अपडेट ऐप में उपलब्ध है।' },
    assignment: { titleEn: 'SKP School Update', bodyEn: 'Homework update available in SKP Family.', titleHi: 'SKP स्कूल सूचना', bodyHi: 'गृहकार्य अपडेट ऐप में उपलब्ध है।' },
    report: { titleEn: 'SKP School Update', bodyEn: 'Academic report update available in SKP Family.', titleHi: 'SKP स्कूल सूचना', bodyHi: 'परिणाम रिपोर्ट अपडेट ऐप में उपलब्ध है।' },
    finance: { titleEn: 'SKP School Update', bodyEn: 'Fee desk update available in SKP Family.', titleHi: 'SKP स्कूल सूचना', bodyHi: 'शुल्क डेस्क अपडेट ऐप में उपलब्ध है।' },
    ptm: { titleEn: 'SKP School Update', bodyEn: 'Meeting schedule update available.', titleHi: 'SKP स्कूल सूचना', bodyHi: 'मीटिंग समय अपडेट उपलब्ध है।' },
    approval: { titleEn: 'SKP Staff Action', bodyEn: 'An item requires review in SKP Staff.', titleHi: 'SKP स्टाफ़ सूचना', bodyHi: 'समीक्षा के लिए एक कार्य उपलब्ध है।' },
    notice: { titleEn: 'SKP School Notice', bodyEn: 'A new school notice is available.', titleHi: 'SKP स्कूल सूचना', bodyHi: 'एक नई स्कूल सूचना उपलब्ध है।' },
  };
  const chosen = map[domain] || map.notice;
  return {
    ...chosen,
    opaqueRef: String(requestId || '').slice(0, 36),
    sensitiveDataIncluded: false,
  };
}

/**
 * Checks whether an unconfirmed/role-unknown user mode is allowed (fail-closed!).
 */
function isAuthoritativeRoleCode(roleCode) {
  return AUTHORITATIVE_ROLE_CODES.includes(String(roleCode || ''));
}

module.exports = {
  MOBILE_CONTRACT_VERSION,
  MIN_SUPPORTED_APP_VERSION,
  AUTHORITATIVE_ROLE_CODES,
  FAMILY_MODE_ROLES,
  STAFF_APP_ROLES,
  UUID_RE,
  parseChildSelectionFromSearchParams,
  parseChildSelectionFromBody,
  resolveSubjectSelection,
  buildScopedCacheKey,
  buildAttendanceOperationKey,
  isClientVersionSupported,
  classifyAuthTransport,
  sanitizeAppDeepLink,
  buildGenericPushPreview,
  isAuthoritativeRoleCode,
};
