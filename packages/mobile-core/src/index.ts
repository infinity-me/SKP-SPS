/**
 * @skp/mobile-core — Portable Native Session, API Client, Scoped Cache,
 * Offline Attendance Draft Queue & Conflict Engine (P8-B, P8-D, P8-I, P8-J).
 *
 * Zero React Native imports in core modules so 100% of session, caching,
 * request cancellation, and conflict logic runs in Node unit tests too!
 */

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
   * Immediately wipes local session first, then attempts server logout (discloses offline residual risk).
   */
  async signOut(): Promise<{ localCleared: true; serverRevoked: boolean }> {
    const prev = await this.load();
    await this.save(null);
    if (!prev?.accessToken) return { localCleared: true, serverRevoked: true };
    try {
      const res = await fetch(`${this.supabaseUrl}/auth/v1/logout?scope=local`, {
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
export type DraftSyncState = "draft" | "unsent" | "syncing" | "conflict" | "committed" | "expired" | "cancelled";

export interface OfflineAttendanceDraft {
  operationId: string;
  actorProfileId: string;
  schoolId: string;
  branchId: string | null;
  sectionId: string;
  sessionId: string;
  sessionDate: string; // YYYY-MM-DD
  period: number | null;
  baseVersion: number;
  rosterRevision: string;
  entries: Record<string, AttendanceStatus>;
  state: DraftSyncState;
  savedAtIso: string;
  expiresAtIso: string;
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

    const syncing: OfflineAttendanceDraft = { ...draft, state: "syncing" };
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
        ...draft,
        state: "committed",
        baseVersion: Number(res.data.version ?? draft.baseVersion + 1),
        conflictDetail: undefined,
      };
      await this.upsert(done);
      return done;
    }

    if (res.status === 0) {
      const unsent: OfflineAttendanceDraft = { ...draft, state: "unsent" };
      await this.upsert(unsent);
      return unsent;
    }

    if (res.status === 409) {
      const c = (res.conflict || {}) as { currentVersion?: number; serverEntries?: Array<{ enrolmentId: string; status: AttendanceStatus; version: number }> };
      const conflicted: OfflineAttendanceDraft = {
        ...draft,
        state: "conflict",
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
        ...draft,
        state: "cancelled",
        conflictDetail: { code: res.code, message: res.message },
      };
      await this.upsert(cancelled);
      return cancelled;
    }

    const failed: OfflineAttendanceDraft = {
      ...draft,
      state: "unsent",
      conflictDetail: { code: res.code, message: res.message },
    };
    await this.upsert(failed);
    return failed;
  }
}
