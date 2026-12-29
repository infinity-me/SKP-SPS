export declare const MOBILE_CONTRACT_VERSION: string;
export declare const MIN_SUPPORTED_APP_VERSION: string;
export declare const AUTHORITATIVE_ROLE_CODES: readonly string[];
export declare const FAMILY_MODE_ROLES: readonly string[];
export declare const STAFF_APP_ROLES: readonly string[];
export declare const UUID_RE: RegExp;

export type ChildSelectionParseResult =
  | { ok: true; studentId: string | null; source: 'studentId' | 'childId' | 'child' | null }
  | { ok: false; status: 422; code: 'DUPLICATE_CHILD_PARAM' | 'CONFLICTING_CHILD_PARAMS' | 'INVALID_STUDENT_ID'; message: string };

export declare function parseChildSelectionFromSearchParams(
  searchParams: { getAll(name: string): string[] },
  options?: { allowWebAlias?: boolean }
): ChildSelectionParseResult;

export declare function parseChildSelectionFromBody(
  body?: { studentId?: unknown; childId?: unknown } | null
): ChildSelectionParseResult;

export declare function resolveSubjectSelection<T extends { studentId: string }>(params: {
  eligibleStudents: T[];
  requestedStudentId: string | null;
  allowAutoSingle?: boolean;
}):
  | { ok: false; status: 403; code: 'CHILD_ACCESS_DENIED'; message: string }
  | { ok: true; status: 'selected' | 'auto_single'; student: T; requiresChildSelection: false }
  | { ok: true; status: 'none'; student: null; requiresChildSelection: false }
  | { ok: true; status: 'requires_selection'; student: null; requiresChildSelection: true };

export declare function buildScopedCacheKey(params: {
  app: string;
  accountId?: string | null;
  schoolId?: string | null;
  roleCode?: string | null;
  studentId?: string | null;
  sessionId?: string | null;
  resource: string;
}): string;

export declare function buildAttendanceOperationKey(params: {
  schoolId: string;
  sectionId: string;
  sessionDate: string;
  period?: number | null;
  actorProfileId: string;
  nonce: string;
}): string;

export declare function isClientVersionSupported(clientVersion: string, minVersion?: string): boolean;

export declare function classifyAuthTransport(params: {
  authorizationHeader: string | null;
  hasSupabaseAuthCookie: boolean;
}):
  | { ok: false; status: 400 | 401; code: 'AMBIGUOUS_CREDENTIALS' | 'INVALID_BEARER_TOKEN'; message: string }
  | { ok: true; mode: 'cookie'; token: null }
  | { ok: true; mode: 'bearer'; token: string };

export declare function sanitizeAppDeepLink(
  rawUrl: string | null | undefined,
  allowedPrefixes?: string[]
): string | null;

export declare function buildGenericPushPreview(params: {
  domain: string;
  requestId?: string;
}): {
  titleEn: string;
  bodyEn: string;
  titleHi: string;
  bodyHi: string;
  opaqueRef: string;
  sensitiveDataIncluded: false;
};

export declare function isAuthoritativeRoleCode(roleCode: string | null | undefined): boolean;
