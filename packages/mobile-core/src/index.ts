/**
 * @skp/mobile-core — Portable Native Session, API Client, Scoped Cache,
 * Offline Attendance Draft Queue & Conflict Engine (P8-B, P8-D, P8-I, P8-J).
 *
 * Zero React Native imports in core modules so 100% of session, caching,
 * request cancellation, and conflict logic runs in Node unit tests too!
 */

export * from "./offline-caps.ts";

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

export class MemoryKeyValueStore implements KeyValueStore {
  private map = new Map<string, string>();
  async getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  async setItem(key: string, value: string) {
    this.map.set(key, value);
  }
  async deleteItem(key: string) {
    this.map.delete(key);
  }
  dumpKeys() {
    return Array.from(this.map.keys());
  }
}

export interface StoredSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // unix seconds
  userId: string;
  email: string | null;
}

export interface ApiErrorResult {
  ok: false;
  status: number;
  code: string;
  message: string;
  requestId: string;
  conflict?: Record<string, unknown>;
}

export type ApiResult<T> = { ok: true; status: number; data: T; requestId: string } | ApiErrorResult;

const SESSION_KEY_PREFIX = "skp.session.v1";

/**
 * Creates a request-id safe for RN/Hermes, Node, and browsers.
 */
export function makeRequestId(): string {
  const c = globalThis.crypto as { randomUUID?: () => string; getRandomValues?: (arr: Uint8Array) => Uint8Array } | undefined;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Builds canonical namespaced cache key isolating app, account, school, role, student, session, resource.
 */
export function buildCacheKey(params: {
  app: "family" | "staff";
  accountId: string;
  schoolId?: string | null;
  roleCode?: string | null;
  studentId?: string | null;
  sessionId?: string | null;
  resource: string;
}): string {
  const clean = (v?: string | null) => String(v || "_none_").replace(/[^a-zA-Z0-9._-]/g, "_");
  return [
    clean(params.app),
    clean(params.accountId),
    clean(params.schoolId),
    clean(params.roleCode),
    clean(params.studentId),
    clean(params.sessionId),
    clean(params.resource),
  ].join("::");
}

/**
 * Single-flight Supabase Auth token refresh + Keychain/Keystore-backed session wrapper.
 * Never logs access tokens, refresh tokens, passwords, or secrets.
 */
export class SkpMobileSession {
  private readonly store: KeyValueStore;
  private readonly storageKey: string;
  private readonly supabaseUrl: string;
  private readonly supabaseAnonKey: string;
  private refreshPromise: Promise<StoredSession | null> | null = null;
  private cache: StoredSession | null = null;
  private loaded = false;

  constructor(params: {
    appKind: "family" | "staff";
    store: KeyValueStore;
    supabaseUrl: string;
    supabaseAnonKey: string;
  }) {
    this.store = params.store;
    this.storageKey = `${SESSION_KEY_PREFIX}.${params.appKind}`;
    this.supabaseUrl = params.supabaseUrl.replace(/\/$/, "");
    this.supabaseAnonKey = params.supabaseAnonKey;
  }

  async load(): Promise<StoredSession | null> {
    if (this.loaded) return this.cache;
    try {
      const raw = await this.store.getItem(this.storageKey);
      this.cache = raw ? (JSON.parse(raw) as StoredSession) : null;
    } catch {
      this.cache = null;
    }
    this.loaded = true;
    return this.cache;
  }

  async save(session: StoredSession | null): Promise<void> {
    this.cache = session;
    this.loaded = true;
    if (!session) {
      await this.store.deleteItem(this.storageKey);
    } else {
      await this.store.setItem(this.storageKey, JSON.stringify(session));
    }
  }

  async signInWithSchoolId(
    apiBaseUrl: string,
    params: { category: "student" | "staff"; identifier: string; password: string; schoolCode?: string }
  ): Promise<ApiResult<StoredSession & { entryMode: string; activeRoles: string[] }>> {
    const requestId = makeRequestId();
    const cleanId = String(params.identifier || "").trim();
    if (!cleanId || cleanId.includes("@") || /\s/.test(cleanId)) {
      return {
        ok: false,
        status: 422,
        code: cleanId.includes("@") ? "EMAIL_NOT_ALLOWED_ON_ID_PATH" : "INVALID_IDENTIFIER",
        message:
          params.category === "student"
            ? "Enter your Registration Number (email is not accepted here)."
            : "Enter your Teacher ID (email is not accepted here).",
        requestId,
      };
    }
    if (!params.password) {
      return { ok: false, status: 422, code: "CREDENTIALS_REQUIRED", message: "Password is required.", requestId };
    }
    try {
      const res = await fetch(`${apiBaseUrl.replace(/\/$/, "")}/api/v1/auth/school-id-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Request-Id": requestId },
        body: JSON.stringify({
          category: params.category,
          identifier: cleanId,
          password: params.password,
          ...(params.schoolCode ? { schoolCode: params.schoolCode } : {}),
          transport: "bearer",
        }),
      });
      const json = (await res.json().catch(() => null)) as Record<string, any> | null;
      if (!res.ok || !json?.success || !json?.session?.accessToken || !json?.session?.refreshToken) {
        return {
          ok: false,
          status: res.status || 401,
          code: String(json?.code || "INVALID_CREDENTIALS"),
          message: String(
            json?.message ||
              (params.category === "student"
                ? "Invalid Registration Number or password."
                : "Invalid Teacher ID or password.")
          ),
          requestId,
        };
      }
      const sess: StoredSession = {
        accessToken: String(json.session.accessToken),
        refreshToken: String(json.session.refreshToken),
        expiresAt: Number(json.session.expiresAt || Math.floor(Date.now() / 1000) + 3600),
        userId: String(json.session.userId || ""),
        email: null, // Never store internal Auth credential email for school-ID accounts!
      };
      await this.save(sess);
      return {
        ok: true,
        status: 200,
        data: {
          ...sess,
          entryMode: String(json.entryMode || (params.category === "student" ? "student_id" : "teacher_id")),
          activeRoles: Array.isArray(json.activeRoles) ? json.activeRoles : [],
        },
        requestId,
      };
    } catch {
      return {
        ok: false,
        status: 0,
        code: "NETWORK_UNAVAILABLE",
        message: "Network unavailable. Check your connection and try again.",
        requestId,
      };
    }
  }

  async signInGuardianViaBff(
    apiBaseUrl: string,
    email: string,
    password: string
  ): Promise<ApiResult<StoredSession>> {
    const requestId = makeRequestId();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@") || !password) {
      return { ok: false, status: 422, code: "CREDENTIALS_REQUIRED", message: "Valid email and password are required.", requestId };
    }
    try {
      const res = await fetch(`${apiBaseUrl.replace(/\/$/, "")}/api/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Request-Id": requestId },
        body: JSON.stringify({ entry: "guardian", email: cleanEmail, password, transport: "bearer" }),
      });
      const json = (await res.json().catch(() => null)) as Record<string, any> | null;
      if (!res.ok || !json?.success || !json?.session?.accessToken || !json?.session?.refreshToken) {
        return {
          ok: false,
          status: res.status || 401,
          code: String(json?.code || "INVALID_CREDENTIALS"),
          message: String(json?.message || "Invalid email or password."),
          requestId,
        };
      }
      const sess: StoredSession = {
        accessToken: String(json.session.accessToken),
        refreshToken: String(json.session.refreshToken),
        expiresAt: Number(json.session.expiresAt || Math.floor(Date.now() / 1000) + 3600),
        userId: String(json.session.userId || ""),
        email: cleanEmail,
      };
      await this.save(sess);
      return { ok: true, status: 200, data: sess, requestId };
    } catch {
      return {
        ok: false,
        status: 0,
        code: "NETWORK_UNAVAILABLE",
        message: "Network unavailable. Check your connection and try again.",
        requestId,
      };
    }
  }

  async signInWithPassword(email: string, password: string): Promise<ApiResult<StoredSession>> {
    const requestId = makeRequestId();
    try {
      const res = await fetch(`${this.supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: this.supabaseAnonKey,
        },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const json = (await res.json().catch(() => null)) as Record<string, any> | null;
      if (!res.ok || !json?.access_token || !json?.refresh_token) {
        return {
          ok: false,
          status: res.status || 401,
          code: "INVALID_CREDENTIALS",
          message: String(json?.error_description || json?.msg || "Could not sign in. Check your email and password."),
          requestId,
        };
      }
      const sess: StoredSession = {
        accessToken: String(json.access_token),
        refreshToken: String(json.refresh_token),
        expiresAt: Number(json.expires_at || Math.floor(Date.now() / 1000) + Number(json.expires_in || 3600)),
        userId: String(json.user?.id || ""),
        email: json.user?.email ? String(json.user.email) : null,
      };
      await this.save(sess);
      return { ok: true, status: 200, data: sess, requestId };
    } catch {
      return {
        ok: false,
        status: 0,
        code: "NETWORK_UNAVAILABLE",
        message: "Network unavailable. Check your connection and try again.",
        requestId,
      };
    }
  }

  /**
   * Single-flight token refresh so simultaneous requests never trigger refresh-token replay revocation.
   */
  async getValidAccessToken(forceRefresh = false): Promise<string | null> {
    const current = await this.load();
    if (!current) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!forceRefresh && current.expiresAt > nowSec + 45) {
      return current.accessToken;
    }
    if (!this.refreshPromise) {
      this.refreshPromise = (async () => {
        try {
          const res = await fetch(`${this.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              apikey: this.supabaseAnonKey,
            },
            body: JSON.stringify({ refresh_token: current.refreshToken }),
          });
          if (!res.ok) {
            if (res.status === 400 || res.status === 401) await this.save(null);
            return null;
          }
          const json = (await res.json().catch(() => null)) as Record<string, any> | null;
          if (!json?.access_token || !json?.refresh_token) {
            await this.save(null);
            return null;
          }
          const next: StoredSession = {
            accessToken: String(json.access_token),
            refreshToken: String(json.refresh_token),
            expiresAt: Number(json.expires_at || Math.floor(Date.now() / 1000) + Number(json.expires_in || 3600)),
            userId: String(json.user?.id || current.userId),
            email: json.user?.email ? String(json.user.email) : current.email,
          };
          await this.save(next);
          return next;
        } catch {
          return null;
        } finally {
          this.refreshPromise = null;
        }
      })();
    }
    const updated = await this.refreshPromise;
    return updated?.accessToken ?? null;
  }

  /**
   * Lists verified/unverified MFA factors for the current native session (Supabase Auth GoTrue API).
   */
  async listMfaFactors(): Promise<ApiResult<{ totp: Array<{ id: string; friendlyName: string; status: string }> }>> {
    const requestId = makeRequestId();
    const token = await this.getValidAccessToken(false);
    if (!token) return { ok: false, status: 401, code: "AUTH_REQUIRED", message: "Sign in required.", requestId };
    try {
      const res = await fetch(`${this.supabaseUrl}/auth/v1/user`, {
        headers: { apikey: this.supabaseAnonKey, Authorization: `Bearer ${token}` },
      });
      const json = (await res.json().catch(() => null)) as { factors?: Array<{ id: string; factor_type: string; friendly_name?: string; status: string }> } | null;
      if (!res.ok || !json) return { ok: false, status: res.status || 400, code: "MFA_LIST_FAILED", message: "Could not load authenticator status.", requestId };
      const totp = (json.factors ?? [])
        .filter((f) => f.factor_type === "totp")
        .map((f) => ({ id: f.id, friendlyName: f.friendly_name || "Authenticator", status: f.status }));
      return { ok: true, status: 200, data: { totp }, requestId };
    } catch {
      return { ok: false, status: 0, code: "NETWORK_UNAVAILABLE", message: "Network unavailable.", requestId };
    }
  }

  /**
   * Enrols a new TOTP authenticator factor inside the native app (returns secret/URI ONLY in memory for display).
   */
  async enrollTotp(friendlyName = "SKP Staff App"): Promise<ApiResult<{ factorId: string; secret: string; uri: string }>> {
    const requestId = makeRequestId();
    const token = await this.getValidAccessToken(false);
    if (!token) return { ok: false, status: 401, code: "AUTH_REQUIRED", message: "Sign in required.", requestId };
    try {
      const res = await fetch(`${this.supabaseUrl}/auth/v1/factors`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: this.supabaseAnonKey, Authorization: `Bearer ${token}` },
        body: JSON.stringify({ factor_type: "totp", friendly_name: friendlyName }),
      });
      const json = (await res.json().catch(() => null)) as { id?: string; totp?: { secret?: string; uri?: string }; msg?: string; error_description?: string } | null;
      if (!res.ok || !json?.id || !json?.totp?.secret) {
        return { ok: false, status: res.status || 400, code: "MFA_ENROLL_FAILED", message: String(json?.msg || json?.error_description || "Could not start authenticator setup."), requestId };
      }
      return { ok: true, status: 200, data: { factorId: json.id, secret: json.totp.secret, uri: json.totp.uri || "" }, requestId };
    } catch {
      return { ok: false, status: 0, code: "NETWORK_UNAVAILABLE", message: "Network unavailable.", requestId };
    }
  }

  /**
   * Completes native TOTP MFA challenge + verify, upgrading the stored session token to AAL2!
   * Never logs the 6-digit code or access token.
   */
  async challengeAndVerifyTotp(factorId: string, code: string): Promise<ApiResult<StoredSession>> {
    const requestId = makeRequestId();
    const cleanCode = String(code || "").replace(/\D/g, "");
    if (cleanCode.length !== 6) {
      return { ok: false, status: 422, code: "INVALID_TOTP_FORMAT", message: "Enter the 6-digit authenticator code.", requestId };
    }
    const token = await this.getValidAccessToken(false);
    const current = await this.load();
    if (!token || !current) return { ok: false, status: 401, code: "AUTH_REQUIRED", message: "Sign in required.", requestId };
    try {
      const chRes = await fetch(`${this.supabaseUrl}/auth/v1/factors/${encodeURIComponent(factorId)}/challenge`, {
        method: "POST",
        headers: { apikey: this.supabaseAnonKey, Authorization: `Bearer ${token}` },
      });
      const chJson = (await chRes.json().catch(() => null)) as { id?: string; msg?: string } | null;
      if (!chRes.ok || !chJson?.id) {
        return { ok: false, status: chRes.status || 400, code: "MFA_CHALLENGE_FAILED", message: String(chJson?.msg || "Could not create MFA challenge."), requestId };
      }
      const verRes = await fetch(`${this.supabaseUrl}/auth/v1/factors/${encodeURIComponent(factorId)}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: this.supabaseAnonKey, Authorization: `Bearer ${token}` },
        body: JSON.stringify({ challenge_id: chJson.id, code: cleanCode }),
      });
      const verJson = (await verRes.json().catch(() => null)) as Record<string, any> | null;
      if (!verRes.ok || !verJson?.access_token || !verJson?.refresh_token) {
        return { ok: false, status: verRes.status || 401, code: "INVALID_TOTP_CODE", message: String(verJson?.msg || verJson?.error_description || "Invalid or expired 6-digit code."), requestId };
      }
      const upgraded: StoredSession = {
        accessToken: String(verJson.access_token),
        refreshToken: String(verJson.refresh_token),
        expiresAt: Number(verJson.expires_at || Math.floor(Date.now() / 1000) + Number(verJson.expires_in || 3600)),
        userId: String(verJson.user?.id || current.userId),
        email: verJson.user?.email ? String(verJson.user.email) : current.email,
      };
      await this.save(upgraded);
      return { ok: true, status: 200, data: upgraded, requestId };
    } catch {
      return { ok: false, status: 0, code: "NETWORK_UNAVAILABLE", message: "Network unavailable. Try verifying again when connected.", requestId };
    }
  }

  /**
   * Immediately wipes local session first, then attempts server logout (local or global to revoke all devices).
   */
  async signOut(scope: "local" | "global" = "local"): Promise<{ localCleared: true; serverRevoked: boolean }> {
    const prev = await this.load();
    await this.save(null);
    if (!prev?.accessToken) return { localCleared: true, serverRevoked: true };
    try {
      const res = await fetch(`${this.supabaseUrl}/auth/v1/logout?scope=${scope}`, {
        method: "POST",
        headers: {
          apikey: this.supabaseAnonKey,
          Authorization: `Bearer ${prev.accessToken}`,
        },
      });
      return { localCleared: true, serverRevoked: res.ok };
    } catch {
      return { localCleared: true, serverRevoked: false };
    }
  }
}

/**
 * Typed HTTP client targeting the versioned Cloudflare Workers `/api/v1/*` surface.
 * Uses pure Bearer tokens (never mixes browser cookies) + single-flight retry on 401.
 */
export class SkpApiClient {
  readonly baseUrl: string;
  readonly appVersion: string;
  private readonly session: SkpMobileSession;

  constructor(params: { baseUrl: string; appVersion: string; session: SkpMobileSession }) {
    this.baseUrl = params.baseUrl.replace(/\/$/, "");
    this.appVersion = params.appVersion;
    this.session = params.session;
  }

  async request<T = Record<string, any>>(
    path: string,
    options: {
      method?: "GET" | "POST" | "PATCH" | "DELETE";
      body?: unknown;
      signal?: AbortSignal;
      requestId?: string;
      idempotencyKey?: string;
      allowRefreshRetry?: boolean;
    } = {}
  ): Promise<ApiResult<T>> {
    const requestId = options.requestId || makeRequestId();
    const token = await this.session.getValidAccessToken(false);
    if (!token) {
      return {
        ok: false,
        status: 401,
        code: "AUTH_REQUIRED",
        message: "Please sign in to continue.",
        requestId,
      };
    }

    const doFetch = async (bearer: string) =>
      fetch(`${this.baseUrl}${path}`, {
        method: options.method || "GET",
        signal: options.signal,
        headers: {
          Authorization: `Bearer ${bearer}`,
          "X-Request-Id": requestId,
          "X-SKP-App-Version": this.appVersion,
          ...(options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
          ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });

    try {
      let res = await doFetch(token);
      if (res.status === 401 && options.allowRefreshRetry !== false) {
        const refreshed = await this.session.getValidAccessToken(true);
        if (refreshed) {
          res = await doFetch(refreshed);
        }
      }
      const json = (await res.json().catch(() => null)) as Record<string, any> | null;
      if (!res.ok || json?.success === false) {
        return {
          ok: false,
          status: res.status,
          code: String(json?.code || (res.status === 403 ? "FORBIDDEN" : res.status === 409 ? "CONFLICT" : "REQUEST_FAILED")),
          message: String(json?.message || "Request could not be completed. Please try again."),
          requestId: String(json?.requestId || requestId),
          ...(json?.conflict ? { conflict: json.conflict as Record<string, unknown> } : {}),
        };
      }
      return {
        ok: true,
        status: res.status,
        data: (json ?? {}) as T,
        requestId: String(json?.requestId || requestId),
      };
    } catch (err) {
      const aborted = (err as Error)?.name === "AbortError";
      return {
        ok: false,
        status: 0,
        code: aborted ? "REQUEST_ABORTED" : "NETWORK_UNAVAILABLE",
        message: aborted ? "Request cancelled." : "Network unavailable. Please try again when connected.",
        requestId,
      };
    }
  }
}

/**
 * In-memory subject-scoped query cache w/ explicit abort generation token so
 * switching children never flashes stale sibling data (P8-D / 09-FAMILY-ACCESS.md).
 */
export class ScopedSubjectCache {
  private entries = new Map<string, { value: unknown; savedAt: number }>();
  private generation = 0;

  nextGeneration(): number {
    this.generation += 1;
    return this.generation;
  }

  isCurrentGeneration(gen: number): boolean {
    return gen === this.generation;
  }

  set(key: string, value: unknown): void {
    this.entries.set(key, { value, savedAt: Date.now() });
  }

  get<T>(key: string, maxAgeMs = 5 * 60_000): T | null {
    const row = this.entries.get(key);
    if (!row) return null;
    if (Date.now() - row.savedAt > maxAgeMs) {
      this.entries.delete(key);
      return null;
    }
    return row.value as T;
  }

  purgeByStudent(studentId: string): void {
    const needle = `::${String(studentId).replace(/[^a-zA-Z0-9._-]/g, "_")}::`;
    for (const k of Array.from(this.entries.keys())) {
      if (k.includes(needle)) this.entries.delete(k);
    }
  }

  clearAll(): void {
    this.generation += 1;
    this.entries.clear();
  }
}

// ── P8-I Offline Attendance Draft Queue & Conflict Engine ──────────────────

export type AttendanceStatus = "present" | "absent" | "late" | "leave";
export type DraftSyncState = "draft" | "unsent" | "syncing" | "conflict" | "committed" | "expired" | "cancelled" | "validation_failed";

export interface OfflineAttendanceDraft {
  operationId: string;
  actorProfileId: string;
  schoolId: string;
  branchId: string | null;
  sectionId: string;
  sectionLabel?: string;
  sessionId: string;
  sessionDate: string; // YYYY-MM-DD
  period: number | null;
  baseVersion: number;
  rosterRevision: string;
  entries: Record<string, AttendanceStatus>;
  /** Optional display-only names for pupils marked in this draft; wiped automatically when draft is removed/signed out. */
  rosterNames?: Record<string, string>;
  state: DraftSyncState;
  savedAtIso: string;
  expiresAtIso: string;
  attemptCount?: number;
  lastErrorCode?: string;
  lastErrorMessage?: string;
  conflictDetail?: {
    code: string;
    message: string;
    serverVersion?: number;
    serverEntries?: Array<{ enrolmentId: string; status: AttendanceStatus; version: number }>;
  };
}

export interface DraftConflictDiff {
  enrolmentId: string;
  localStatus: AttendanceStatus | null;
  serverStatus: AttendanceStatus | null;
}

/**
 * Computes exact per-pupil differences between a teacher's local draft and the server state
 * so conflicts require explicit human choice — NEVER silent overwrite!
 */
export function diffAttendanceDraftConflict(
  localEntries: Record<string, AttendanceStatus>,
  serverEntries: Array<{ enrolmentId: string; status: AttendanceStatus }>
): DraftConflictDiff[] {
  const srvMap = new Map(serverEntries.map((e) => [e.enrolmentId, e.status]));
  const ids = new Set([...Object.keys(localEntries), ...srvMap.keys()]);
  const diffs: DraftConflictDiff[] = [];
  for (const id of ids) {
    const l = localEntries[id] ?? null;
    const s = srvMap.get(id) ?? null;
    if (l !== s) {
      diffs.push({ enrolmentId: id, localStatus: l, serverStatus: s });
    }
  }
  return diffs;
}

const DRAFT_QUEUE_PREFIX = "skp.att_drafts.v1.";

export class AttendanceDraftQueue {
  private readonly store: KeyValueStore;
  private readonly storageKey: string;

  constructor(store: KeyValueStore, actorProfileId: string) {
    this.store = store;
    this.storageKey = `${DRAFT_QUEUE_PREFIX}${actorProfileId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  }

  async list(): Promise<OfflineAttendanceDraft[]> {
    try {
      const raw = await this.store.getItem(this.storageKey);
      const parsed = raw ? (JSON.parse(raw) as OfflineAttendanceDraft[]) : [];
      const now = Date.now();
      return parsed.map((d) =>
        d.state !== "committed" && d.state !== "cancelled" && Date.parse(d.expiresAtIso) < now
          ? { ...d, state: "expired" }
          : d
      );
    } catch {
      return [];
    }
  }

  async upsert(draft: OfflineAttendanceDraft): Promise<void> {
    const all = await this.list();
    const idx = all.findIndex((d) => d.operationId === draft.operationId);
    if (idx >= 0) all[idx] = draft;
    else all.push(draft);
    await this.store.setItem(this.storageKey, JSON.stringify(all));
  }

  async remove(operationId: string): Promise<void> {
    const all = (await this.list()).filter((d) => d.operationId !== operationId);
    await this.store.setItem(this.storageKey, JSON.stringify(all));
  }

  async clearAll(): Promise<void> {
    await this.store.deleteItem(this.storageKey);
  }

  /**
   * Synchronizes one draft ONLY via the versioned `save_draft` API (NEVER offline finalisation!).
   * Expired drafts or revoked assignments refuse to overwrite and retain state for review.
   */
  async syncDraft(api: SkpApiClient, operationId: string): Promise<OfflineAttendanceDraft | null> {
    const all = await this.list();
    const draft = all.find((d) => d.operationId === operationId);
    if (!draft || draft.state === "committed" || draft.state === "cancelled") return draft ?? null;
    if (draft.state === "expired" || Date.parse(draft.expiresAtIso) < Date.now()) {
      const exp: OfflineAttendanceDraft = { ...draft, state: "expired" };
      await this.upsert(exp);
      return exp;
    }

    const syncing: OfflineAttendanceDraft = {
      ...draft,
      state: "syncing",
      attemptCount: (draft.attemptCount ?? 0) + 1,
      lastErrorCode: undefined,
      lastErrorMessage: undefined,
    };
    await this.upsert(syncing);

    const payloadEntries = Object.entries(draft.entries).map(([enrolmentId, status]) => ({ enrolmentId, status }));
    const res = await api.request<{ version?: number; rosterRevision?: string; replayed?: boolean }>(
      "/api/v1/attendance/sessions",
      {
        method: "POST",
        body: {
          action: "save_draft",
          sessionId: draft.sessionId,
          expectedVersion: draft.baseVersion,
          expectedRosterRevision: draft.rosterRevision,
          operationId: draft.operationId,
          entries: payloadEntries,
        },
      }
    );

    if (res.ok) {
      const done: OfflineAttendanceDraft = {
        ...syncing,
        state: "committed",
        baseVersion: Number(res.data.version ?? draft.baseVersion + 1),
        conflictDetail: undefined,
      };
      await this.upsert(done);
      return done;
    }

    if (res.status === 0) {
      const unsent: OfflineAttendanceDraft = {
        ...syncing,
        state: "unsent",
        lastErrorCode: res.code,
        lastErrorMessage: "No connection — draft kept safely on device for retry.",
      };
      await this.upsert(unsent);
      return unsent;
    }

    if (res.status === 409) {
      const c = (res.conflict || {}) as { currentVersion?: number; serverEntries?: Array<{ enrolmentId: string; status: AttendanceStatus; version: number }> };
      const conflicted: OfflineAttendanceDraft = {
        ...syncing,
        state: "conflict",
        lastErrorCode: res.code,
        lastErrorMessage: res.message,
        conflictDetail: {
          code: res.code,
          message: res.message,
          serverVersion: c.currentVersion,
          serverEntries: c.serverEntries,
        },
      };
      await this.upsert(conflicted);
      return conflicted;
    }

    if (res.status === 403 || res.status === 401) {
      const cancelled: OfflineAttendanceDraft = {
        ...syncing,
        state: "cancelled",
        lastErrorCode: res.code,
        lastErrorMessage: res.message,
        conflictDetail: { code: res.code, message: res.message },
      };
      await this.upsert(cancelled);
      return cancelled;
    }

    if (res.status === 400 || res.status === 422) {
      const invalid: OfflineAttendanceDraft = {
        ...syncing,
        state: "validation_failed",
        lastErrorCode: res.code,
        lastErrorMessage: res.message,
        conflictDetail: { code: res.code, message: res.message },
      };
      await this.upsert(invalid);
      return invalid;
    }

    const failed: OfflineAttendanceDraft = {
      ...syncing,
      state: "unsent",
      lastErrorCode: res.code,
      lastErrorMessage: res.message,
      conflictDetail: { code: res.code, message: res.message },
    };
    await this.upsert(failed);
    return failed;
  }
}

/**
 * Validates every identity and version field of a persisted offline attendance draft
 * before resuming it into the Staff register UI. Refuses drafts belonging to another
 * actor/school or missing required concurrency markers!
 */
export function validateResumeDraft(
  draft: OfflineAttendanceDraft | null | undefined,
  ctx: { actorProfileId?: string | null; schoolId?: string | null }
): { ok: true } | { ok: false; code: string; message: string } {
  if (!draft) return { ok: false, code: "DRAFT_MISSING", message: "Draft not found." };
  if (!draft.operationId || !draft.sectionId || !draft.sessionId || !/^\d{4}-\d{2}-\d{2}$/.test(draft.sessionDate || "")) {
    return { ok: false, code: "DRAFT_CORRUPT", message: "Draft identity is incomplete and cannot be resumed safely." };
  }
  if (!Number.isInteger(draft.baseVersion) || draft.baseVersion < 1) {
    return { ok: false, code: "DRAFT_INVALID_VERSION", message: "Draft version marker is invalid." };
  }
  if (!/^[a-f0-9]{64}$/i.test(draft.rosterRevision || "")) {
    return { ok: false, code: "DRAFT_INVALID_ROSTER", message: "Draft roster fingerprint is missing or invalid." };
  }
  if (!draft.entries || typeof draft.entries !== "object" || Array.isArray(draft.entries)) {
    return { ok: false, code: "DRAFT_INVALID_ENTRIES", message: "Draft entries are unreadable." };
  }
  if (ctx.actorProfileId && draft.actorProfileId !== ctx.actorProfileId) {
    return { ok: false, code: "DRAFT_WRONG_ACTOR", message: "Draft belongs to a different staff account." };
  }
  if (ctx.schoolId && draft.schoolId !== ctx.schoolId) {
    return { ok: false, code: "DRAFT_WRONG_SCHOOL", message: "Draft belongs to a different school." };
  }
  return { ok: true };
}

export const ALLOWED_HOMEWORK_MIMES = ["application/pdf", "image/jpeg", "image/png"] as const;
export const MAX_HOMEWORK_BYTES = 4 * 1024 * 1024;

export interface PendingAttachmentMeta {
  localUri: string;
  fileName: string;
  fileMime: string;
  fileSize: number;
  fileSha256: string;
}

export function validateHomeworkAttachment(meta: {
  fileName: string;
  fileMime: string;
  fileSize: number;
}): { ok: true } | { ok: false; code: string; message: string } {
  if (!meta.fileName || !meta.fileName.trim()) {
    return { ok: false, code: "INVALID_FILE_NAME", message: "Selected file has no valid name." };
  }
  if (!(ALLOWED_HOMEWORK_MIMES as readonly string[]).includes(meta.fileMime)) {
    return { ok: false, code: "INVALID_FILE_TYPE", message: "Allowed file types: PDF, JPEG, or PNG." };
  }
  if (!Number.isFinite(meta.fileSize) || meta.fileSize <= 0) {
    return { ok: false, code: "EMPTY_FILE", message: "Selected file is empty." };
  }
  if (meta.fileSize > MAX_HOMEWORK_BYTES) {
    return { ok: false, code: "FILE_TOO_LARGE", message: "Maximum upload size is 4 MB." };
  }
  return { ok: true };
}

export type HomeworkSyncState = "draft" | "unsent" | "in_flight" | "conflict" | "rejected" | "confirmed";

export interface HomeworkQueueEntry {
  scopeKey: string; // tuple of schoolId::studentId::assignmentId (NO answer text or file bytes!)
  schoolId: string;
  studentId: string;
  assignmentId: string;
  operationId: string | null;
  draftText: string;
  draftFile: PendingAttachmentMeta | null;
  inFlightText: string | null;
  inFlightFile: PendingAttachmentMeta | null;
  state: HomeworkSyncState;
  lastConfirmedSubmissionId: string | null;
  lastConfirmedRevisionNo: number | null;
  lastConfirmedAtIso: string | null;
  replayed: boolean;
  attemptCount: number;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  updatedAtIso: string;
}

const HW_QUEUE_PREFIX = "skp.hw_queue.v1.";

export function buildHomeworkScopeKey(schoolId: string, studentId: string, assignmentId: string): string {
  const c = (v: string) => String(v || "_").replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${c(schoolId)}::${c(studentId)}::${c(assignmentId)}`;
}

export class HomeworkSubmissionQueue {
  private readonly store: KeyValueStore;
  private readonly storageKey: string;
  private writeChain: Promise<unknown> = Promise.resolve();
  private activeSubmits = new Map<string, Promise<HomeworkQueueEntry>>();

  constructor(store: KeyValueStore, actorProfileId: string) {
    this.store = store;
    this.storageKey = `${HW_QUEUE_PREFIX}${actorProfileId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  }

  /** Serialises all read-modify-write storage updates so rapid edits & multi-assignment ops never clobber. */
  private runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.writeChain.then(fn, fn);
    this.writeChain = next.then(() => undefined, () => undefined);
    return next;
  }

  async list(): Promise<HomeworkQueueEntry[]> {
    try {
      const raw = await this.store.getItem(this.storageKey);
      return raw ? (JSON.parse(raw) as HomeworkQueueEntry[]) : [];
    } catch {
      return [];
    }
  }

  async get(schoolId: string, studentId: string, assignmentId: string): Promise<HomeworkQueueEntry | null> {
    const key = buildHomeworkScopeKey(schoolId, studentId, assignmentId);
    return (await this.list()).find((e) => e.scopeKey === key) ?? null;
  }

  private async writeAll(rows: HomeworkQueueEntry[]): Promise<void> {
    await this.store.setItem(this.storageKey, JSON.stringify(rows));
  }

  async upsert(entry: HomeworkQueueEntry): Promise<void> {
    await this.runSerialized(async () => {
      const all = await this.list();
      const idx = all.findIndex((e) => e.scopeKey === entry.scopeKey);
      if (idx >= 0) all[idx] = entry;
      else all.push(entry);
      await this.writeAll(all);
    });
  }

  async clearAll(deleteLocalFile?: (uri: string) => Promise<void>): Promise<void> {
    await this.runSerialized(async () => {
      if (deleteLocalFile) {
        const rows = await this.list();
        for (const r of rows) {
          if (r.draftFile?.localUri) await deleteLocalFile(r.draftFile.localUri).catch(() => undefined);
          if (r.inFlightFile?.localUri) await deleteLocalFile(r.inFlightFile.localUri).catch(() => undefined);
        }
      }
      await this.store.deleteItem(this.storageKey);
    });
  }

  /**
   * Transitions any orphaned `in_flight` entries left behind by an app termination/crash
   * back to `unsent` while preserving the exact `operationId`, `inFlightText`, and `inFlightFile`
   * so retry confirms the original server receipt without creating duplicate revisions.
   */
  async recoverInFlight(): Promise<number> {
    return this.runSerialized(async () => {
      const all = await this.list();
      let recovered = 0;
      const now = new Date().toISOString();
      const next = all.map((e) => {
        if (e.state === "in_flight" && !this.activeSubmits.has(e.scopeKey)) {
          recovered += 1;
          return {
            ...e,
            state: "unsent" as const,
            lastErrorCode: e.lastErrorCode || "INTERRUPTED_IN_FLIGHT",
            lastErrorMessage:
              "Previous submission was interrupted — your answer and attachment reference are kept safely on this device. Tap Retry to confirm receipt.",
            updatedAtIso: now,
          };
        }
        return e;
      });
      if (recovered > 0) await this.writeAll(next);
      return recovered;
    });
  }

  private static samePayload(
    textA: string,
    fileA: PendingAttachmentMeta | null | undefined,
    textB: string,
    fileB: PendingAttachmentMeta | null | undefined
  ): boolean {
    return (
      textA === textB &&
      (fileA?.fileName ?? "") === (fileB?.fileName ?? "") &&
      (fileA?.fileSha256 ?? "") === (fileB?.fileSha256 ?? "")
    );
  }

  async saveDraft(params: {
    schoolId: string;
    studentId: string;
    assignmentId: string;
    text: string;
    file?: PendingAttachmentMeta | null;
  }): Promise<HomeworkQueueEntry> {
    return this.runSerialized(async () => {
      const scopeKey = buildHomeworkScopeKey(params.schoolId, params.studentId, params.assignmentId);
      const all = await this.list();
      const prev = all.find((e) => e.scopeKey === scopeKey) ?? null;
      const now = new Date().toISOString();
      const nextFile = params.file === undefined ? (prev?.draftFile ?? null) : params.file;
      const keepPendingOp = Boolean(
        prev?.operationId &&
          prev.state === "unsent" &&
          HomeworkSubmissionQueue.samePayload(prev.inFlightText ?? "", prev.inFlightFile, params.text, nextFile)
      );
      const next: HomeworkQueueEntry = {
        scopeKey,
        schoolId: params.schoolId,
        studentId: params.studentId,
        assignmentId: params.assignmentId,
        operationId: keepPendingOp ? prev!.operationId : prev?.state === "in_flight" ? prev.operationId : null,
        draftText: params.text,
        draftFile: nextFile,
        inFlightText: prev?.state === "in_flight" || keepPendingOp ? (prev?.inFlightText ?? null) : null,
        inFlightFile: prev?.state === "in_flight" || keepPendingOp ? (prev?.inFlightFile ?? null) : null,
        state: prev?.state === "in_flight" ? "in_flight" : keepPendingOp ? "unsent" : "draft",
        lastConfirmedSubmissionId: prev?.lastConfirmedSubmissionId ?? null,
        lastConfirmedRevisionNo: prev?.lastConfirmedRevisionNo ?? null,
        lastConfirmedAtIso: prev?.lastConfirmedAtIso ?? null,
        replayed: false,
        attemptCount: keepPendingOp ? (prev?.attemptCount ?? 0) : 0,
        lastErrorCode: null,
        lastErrorMessage: null,
        updatedAtIso: now,
      };
      const idx = all.findIndex((e) => e.scopeKey === scopeKey);
      if (idx >= 0) all[idx] = next;
      else all.push(next);
      await this.writeAll(all);
      return next;
    });
  }

  async submit(
    api: SkpApiClient,
    params: {
      schoolId: string;
      studentId: string;
      assignmentId: string;
      text?: string;
      file?: PendingAttachmentMeta | null;
      readFileBase64?: (localUri: string) => Promise<string>;
      deleteLocalFile?: (localUri: string) => Promise<void>;
    }
  ): Promise<HomeworkQueueEntry> {
    const scopeKey = buildHomeworkScopeKey(params.schoolId, params.studentId, params.assignmentId);
    const existingFlight = this.activeSubmits.get(scopeKey);
    if (existingFlight) return existingFlight;

    const flightPromise = (async () => {
      const sending = await this.runSerialized(async () => {
        const all = await this.list();
        const prev = all.find((e) => e.scopeKey === scopeKey) ?? null;
        const snapshotText = String(params.text !== undefined ? params.text : prev?.draftText ?? "").trim();
        const snapshotFile = params.file === undefined ? (prev?.draftFile ?? null) : params.file;
        if (!snapshotText && !snapshotFile) {
          throw new Error("EMPTY_SUBMISSION");
        }
        if (snapshotFile) {
          const v = validateHomeworkAttachment(snapshotFile);
          if (!v.ok) throw new Error(v.code);
        }
        const canReuseOp =
          Boolean(prev?.operationId) &&
          (prev!.state === "unsent" || prev!.state === "in_flight") &&
          HomeworkSubmissionQueue.samePayload(prev!.inFlightText ?? "", prev!.inFlightFile, snapshotText, snapshotFile);
        const operationId = canReuseOp ? prev!.operationId! : `hwop-${makeRequestId()}`;
        const attemptCount = (canReuseOp ? prev!.attemptCount : 0) + 1;
        const row: HomeworkQueueEntry = {
          scopeKey,
          schoolId: params.schoolId,
          studentId: params.studentId,
          assignmentId: params.assignmentId,
          operationId,
          draftText: prev?.draftText ?? snapshotText,
          draftFile: prev?.draftFile ?? snapshotFile,
          inFlightText: snapshotText,
          inFlightFile: snapshotFile,
          state: "in_flight",
          lastConfirmedSubmissionId: prev?.lastConfirmedSubmissionId ?? null,
          lastConfirmedRevisionNo: prev?.lastConfirmedRevisionNo ?? null,
          lastConfirmedAtIso: prev?.lastConfirmedAtIso ?? null,
          replayed: false,
          attemptCount,
          lastErrorCode: null,
          lastErrorMessage: null,
          updatedAtIso: new Date().toISOString(),
        };
        const idx = all.findIndex((e) => e.scopeKey === scopeKey);
        if (idx >= 0) all[idx] = row;
        else all.push(row);
        await this.writeAll(all);
        return row;
      });

      const snapshotText = sending.inFlightText ?? "";
      const snapshotFile = sending.inFlightFile;
      const operationId = sending.operationId!;

      let fileBase64: string | undefined;
      if (snapshotFile) {
        if (!params.readFileBase64) {
          const missing: HomeworkQueueEntry = {
            ...sending,
            state: "rejected",
            operationId: null,
            inFlightText: null,
            inFlightFile: null,
            lastErrorCode: "FILE_READER_MISSING",
            lastErrorMessage: "Cannot read attached file on this device.",
            updatedAtIso: new Date().toISOString(),
          };
          await this.upsert(missing);
          return missing;
        }
        try {
          fileBase64 = await params.readFileBase64(snapshotFile.localUri);
        } catch {
          const missing: HomeworkQueueEntry = {
            ...sending,
            state: "rejected",
            operationId: null,
            inFlightText: null,
            inFlightFile: null,
            draftFile: null,
            lastErrorCode: "PENDING_FILE_MISSING",
            lastErrorMessage: "Attached file is no longer available on this device. Please select the file again.",
            updatedAtIso: new Date().toISOString(),
          };
          await this.upsert(missing);
          return missing;
        }
      }

      const res = await api.request<{
        replayed?: boolean;
        submission?: { id?: string; revision_no?: number; submitted_at?: string };
      }>("/api/v1/learning", {
        method: "POST",
        body: {
          action: "submit_assignment",
          assignmentId: params.assignmentId,
          studentId: params.studentId,
          ...(snapshotText ? { textBody: snapshotText } : {}),
          ...(snapshotFile && fileBase64 ? { fileName: snapshotFile.fileName, fileBase64 } : {}),
          idempotencyKey: operationId,
        },
      });

      const resultRow = await this.runSerialized(async () => {
        const all = await this.list();
        const latest = all.find((e) => e.scopeKey === scopeKey) ?? sending;
        const userEditedInFlight =
          (latest.draftText.trim() !== "" || latest.draftFile !== null) &&
          !HomeworkSubmissionQueue.samePayload(latest.draftText.trim(), latest.draftFile, snapshotText, snapshotFile);
        const now = new Date().toISOString();
        let nextRow: HomeworkQueueEntry;

        if (res.ok) {
          nextRow = {
            ...latest,
            operationId: null,
            inFlightText: null,
            inFlightFile: null,
            draftText: userEditedInFlight ? latest.draftText : "",
            draftFile: userEditedInFlight ? latest.draftFile : null,
            state: userEditedInFlight ? "draft" : "confirmed",
            lastConfirmedSubmissionId: res.data.submission?.id ?? latest.lastConfirmedSubmissionId,
            lastConfirmedRevisionNo: res.data.submission?.revision_no ?? latest.lastConfirmedRevisionNo,
            lastConfirmedAtIso: res.data.submission?.submitted_at ?? now,
            replayed: Boolean(res.data.replayed),
            lastErrorCode: null,
            lastErrorMessage: null,
            updatedAtIso: now,
          };
        } else if (res.status === 0) {
          nextRow = {
            ...latest,
            operationId,
            inFlightText: snapshotText,
            inFlightFile: snapshotFile,
            state: "unsent",
            lastErrorCode: res.code,
            lastErrorMessage: "Connection interrupted — your answer and attachment are kept safely on this device. Retry to confirm receipt.",
            updatedAtIso: now,
          };
        } else if (res.status === 409) {
          nextRow = {
            ...latest,
            operationId: null,
            inFlightText: null,
            inFlightFile: null,
            state: "conflict",
            lastErrorCode: res.code,
            lastErrorMessage: res.message,
            updatedAtIso: now,
          };
        } else {
          nextRow = {
            ...latest,
            operationId: null,
            inFlightText: null,
            inFlightFile: null,
            state: "rejected",
            lastErrorCode: res.code,
            lastErrorMessage: res.message,
            updatedAtIso: now,
          };
        }
        const idx = all.findIndex((e) => e.scopeKey === scopeKey);
        if (idx >= 0) all[idx] = nextRow;
        else all.push(nextRow);
        await this.writeAll(all);
        return nextRow;
      });

      if (res.ok && snapshotFile && params.deleteLocalFile && resultRow.draftFile?.localUri !== snapshotFile.localUri) {
        await params.deleteLocalFile(snapshotFile.localUri).catch(() => undefined);
      }
      return resultRow;
    })();

    this.activeSubmits.set(scopeKey, flightPromise);
    try {
      return await flightPromise;
    } finally {
      this.activeSubmits.delete(scopeKey);
    }
  }
}

export interface PendingFinaliseOp {
  sessionId: string;
  schoolId: string;
  expectedVersion: number;
  rosterRevision: string;
  fingerprint: string;
  operationId: string;
  createdAtIso: string;
}

const FIN_OP_PREFIX = "skp.att_finop.v1.";

export class FinaliseOperationStore {
  private readonly store: KeyValueStore;
  private readonly storageKey: string;

  constructor(store: KeyValueStore, actorProfileId: string) {
    this.store = store;
    this.storageKey = `${FIN_OP_PREFIX}${actorProfileId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  }

  private async readMap(): Promise<Record<string, PendingFinaliseOp>> {
    try {
      const raw = await this.store.getItem(this.storageKey);
      return raw ? (JSON.parse(raw) as Record<string, PendingFinaliseOp>) : {};
    } catch {
      return {};
    }
  }

  async getOrCreate(params: {
    schoolId: string;
    sessionId: string;
    expectedVersion: number;
    rosterRevision: string;
    entries: Array<{ enrolmentId: string; status: string }>;
  }): Promise<string> {
    const sorted = [...params.entries]
      .sort((a, b) => a.enrolmentId.localeCompare(b.enrolmentId))
      .map((e) => `${e.enrolmentId}=${e.status}`)
      .join(",");
    const fp = `${params.expectedVersion}|${params.rosterRevision}|${sorted}`;
    const map = await this.readMap();
    const existing = map[params.sessionId];
    if (existing && existing.schoolId === params.schoolId && existing.fingerprint === fp) {
      return existing.operationId;
    }
    const opId = `mobfin-${params.sessionId.slice(0, 8)}-${makeRequestId()}`;
    map[params.sessionId] = {
      sessionId: params.sessionId,
      schoolId: params.schoolId,
      expectedVersion: params.expectedVersion,
      rosterRevision: params.rosterRevision,
      fingerprint: fp,
      operationId: opId,
      createdAtIso: new Date().toISOString(),
    };
    await this.store.setItem(this.storageKey, JSON.stringify(map));
    return opId;
  }

  async clear(sessionId: string): Promise<void> {
    const map = await this.readMap();
    if (map[sessionId]) {
      delete map[sessionId];
      await this.store.setItem(this.storageKey, JSON.stringify(map));
    }
  }

  async clearAll(): Promise<void> {
    await this.store.deleteItem(this.storageKey);
  }
}

