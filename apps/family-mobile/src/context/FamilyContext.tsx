import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type AppLocale, SCHOOL_IDENTITY_DEFAULT } from "@skp/design";
import { HomeworkSubmissionQueue, ScopedSubjectCache, SkpApiClient, SkpMobileSession } from "@skp/mobile-core";
import { APP_CONFIG } from "../config";
import { secureStoreAdapter } from "../storage";
import { deletePendingAttachmentFile } from "../lib/pendingFiles";
import { purgePrivatePdfCache } from "../screens/FamilyReportsSection";

export interface LinkedChild {
  studentId: string;
  schoolId: string;
  fullName: string;
  admissionNo: string;
  relationship: string;
  scopes: string[];
}

export interface CapabilitiesState {
  schoolId: string | null;
  schoolName: string;
  schoolAddress: string;
  profileId: string | null;
  displayName: string;
  familyModes: string[];
  activeRoles: string[];
  permissions: string[];
  featureFlags: Record<string, boolean>;
  liveFinanceEnabled: boolean;
  pushDeliveryEnabled: boolean;
}

interface FamilyContextValue {
  locale: AppLocale;
  toggleLocale: () => void;
  ready: boolean;
  signedIn: boolean;
  caps: CapabilitiesState | null;
  activeMode: "student" | "guardian" | null;
  authEntryMode: string | null;
  setActiveMode: (mode: "student" | "guardian") => void;
  childrenList: LinkedChild[];
  selectedStudentId: string | null;
  selectStudent: (studentId: string | null) => void;
  lastRefreshIso: string | null;
  authError: string | null;
  api: SkpApiClient;
  cache: ScopedSubjectCache;
  homeworkQueue: HomeworkSubmissionQueue | null;
  subjectGen: number;
  signInStudent: (registrationNo: string, password: string) => Promise<{ ok: boolean; message?: string }>;
  signInGuardian: (email: string, password: string) => Promise<{ ok: boolean; message?: string }>;
  signOut: (scope?: "local" | "global") => Promise<{ serverRevoked: boolean }>;
  getAccessToken: () => Promise<string | null>;
  refreshIdentity: () => Promise<void>;
  clearLocalCache: () => void;
}

const FamilyContext = createContext<FamilyContextValue | null>(null);

export function FamilyProvider({ children }: { children: React.ReactNode }) {
  const session = useMemo(
    () =>
      new SkpMobileSession({
        appKind: "family",
        store: secureStoreAdapter,
        supabaseUrl: APP_CONFIG.supabaseUrl,
        supabaseAnonKey: APP_CONFIG.supabasePublishableKey,
      }),
    []
  );
  const api = useMemo(
    () => new SkpApiClient({ baseUrl: APP_CONFIG.apiBaseUrl, appVersion: APP_CONFIG.appVersion, session }),
    [session]
  );
  const cache = useMemo(() => new ScopedSubjectCache(), []);
  const [caps, setCaps] = useState<CapabilitiesState | null>(null);
  const homeworkQueue = useMemo(
    () => (caps?.profileId ? new HomeworkSubmissionQueue(secureStoreAdapter, caps.profileId) : null),
    [caps?.profileId]
  );

  const [locale, setLocale] = useState<AppLocale>("en");
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [activeMode, setActiveModeState] = useState<"student" | "guardian" | null>(null);
  const [authEntryMode, setAuthEntryMode] = useState<string | null>(null);
  const [childrenList, setChildrenList] = useState<LinkedChild[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [lastRefreshIso, setLastRefreshIso] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [subjectGen, setSubjectGen] = useState(0);

  const abortRef = useRef<AbortController | null>(null);

  const resetProtectedState = useCallback(() => {
    abortRef.current?.abort();
    cache.clearAll();
    void purgePrivatePdfCache();
    setSignedIn(false);
    setCaps(null);
    setActiveModeState(null);
    setAuthEntryMode(null);
    setChildrenList([]);
    setSelectedStudentId(null);
    setLastRefreshIso(null);
    setSubjectGen((g) => g + 1);
  }, [cache]);

  const refreshIdentity = useCallback(async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setAuthError(null);

    const token = await session.getValidAccessToken(false);
    if (!token) {
      resetProtectedState();
      setReady(true);
      return;
    }

    const [capRes, chRes] = await Promise.all([
      api.request<Record<string, any>>("/api/v1/mobile/capabilities", { signal: ctrl.signal }),
      api.request<{ items?: LinkedChild[] }>("/api/v1/me/children", { signal: ctrl.signal }),
    ]);
    if (ctrl.signal.aborted) return;

    if (!capRes.ok) {
      if (capRes.status === 401 || capRes.status === 403) {
        await session.signOut();
        resetProtectedState();
        setAuthError(capRes.message);
      } else {
        setAuthError(capRes.message);
      }
      setReady(true);
      return;
    }

    const d = capRes.data;
    const entryModeVal = typeof d.authEntryMode === "string" ? d.authEntryMode : null;
    const rawModes: string[] = Array.isArray(d.familyModes) ? d.familyModes : [];
    // Enforce server entry mode on UI too (never show student mode on a guardian email session!)
    const fModes =
      entryModeVal === "student_id"
        ? rawModes.filter((m) => m === "student")
        : entryModeVal === "guardian_email"
        ? rawModes.filter((m) => m === "guardian")
        : rawModes;
    setAuthEntryMode(entryModeVal);
    const nextCaps: CapabilitiesState = {
      schoolId: d.schoolId ?? null,
      schoolName: d.school?.schoolName || SCHOOL_IDENTITY_DEFAULT.name,
      schoolAddress: d.school?.addressLine || SCHOOL_IDENTITY_DEFAULT.address,
      profileId: d.profile?.id ?? null,
      displayName: d.profile?.displayName || "Family Member",
      familyModes: fModes,
      activeRoles: Array.isArray(d.activeRoles) ? d.activeRoles : [],
      permissions: Array.isArray(d.permissions) ? d.permissions : [],
      featureFlags: d.featureFlags ?? {},
      liveFinanceEnabled: Boolean(d.liveFinanceEnabled),
      pushDeliveryEnabled: Boolean(d.pushDeliveryEnabled),
    };
    const items = chRes.ok && Array.isArray(chRes.data.items) ? chRes.data.items : [];
    setCaps(nextCaps);
    setChildrenList(items);
    setSignedIn(true);
    setLastRefreshIso(new Date().toISOString());

    // Select mode strictly from server-verified grants — never trust client guesses.
    const uiKey = d.profile?.id ? `skp_fam_ui_${d.profile.id}` : null;
    const savedUiRaw = uiKey ? await secureStoreAdapter.getItem(uiKey) : null;
    let savedUi: { mode?: string; studentId?: string | null } | null = null;
    if (savedUiRaw) {
      try { savedUi = JSON.parse(savedUiRaw); } catch { savedUi = null; }
    }

    setActiveModeState((prev) => {
      if (prev && fModes.includes(prev)) return prev;
      if (savedUi?.mode && fModes.includes(savedUi.mode)) return savedUi.mode as "student" | "guardian";
      if (fModes.length === 1) return fModes[0] as "student" | "guardian";
      if (fModes.includes("guardian") && items.length > 0 && !fModes.includes("student")) return "guardian";
      return null;
    });

    // Preserve valid selected child (incl. across fontScale Activity recreation); clear immediately if revoked; NEVER fall back to sibling[0]!
    setSelectedStudentId((prev) => {
      if (prev && items.some((c) => c.studentId === prev)) return prev;
      if (savedUi?.studentId && items.some((c) => c.studentId === savedUi!.studentId)) return savedUi.studentId;
      if (items.length === 1 && !fModes.includes("student")) return items[0].studentId;
      return null;
    });
    setReady(true);
  }, [api, resetProtectedState, session]);

  useEffect(() => {
    void purgePrivatePdfCache();
    void refreshIdentity();
    return () => abortRef.current?.abort();
  }, [refreshIdentity]);

  const setActiveMode = useCallback(
    (mode: "student" | "guardian") => {
      cache.clearAll();
      setSubjectGen(cache.nextGeneration());
      const nextChild = mode === "guardian" && childrenList.length === 1 ? childrenList[0].studentId : null;
      setSelectedStudentId(nextChild);
      setActiveModeState(mode);
      if (caps?.profileId) {
        void secureStoreAdapter.setItem(`skp_fam_ui_${caps.profileId}`, JSON.stringify({ mode, studentId: nextChild })).catch(() => undefined);
      }
    },
    [cache, caps?.profileId, childrenList]
  );

  const selectStudent = useCallback(
    (studentId: string | null) => {
      abortRef.current?.abort();
      cache.clearAll();
      void purgePrivatePdfCache();
      setSubjectGen(cache.nextGeneration());
      setSelectedStudentId(studentId);
      if (caps?.profileId) {
        void secureStoreAdapter.setItem(`skp_fam_ui_${caps.profileId}`, JSON.stringify({ mode: activeMode || "guardian", studentId })).catch(() => undefined);
      }
    },
    [activeMode, cache, caps?.profileId]
  );

  const signInStudent = useCallback(
    async (registrationNo: string, password: string) => {
      if (!APP_CONFIG.apiBaseUrl) {
        return { ok: false, message: "App API endpoint is not configured for this build." };
      }
      const res = await session.signInWithSchoolId(APP_CONFIG.apiBaseUrl, {
        category: "student",
        identifier: registrationNo,
        password,
      });
      if (!res.ok) return { ok: false, message: res.message };
      await refreshIdentity();
      return { ok: true };
    },
    [refreshIdentity, session]
  );

  const signInGuardian = useCallback(
    async (email: string, password: string) => {
      if (!APP_CONFIG.apiBaseUrl) {
        return { ok: false, message: "App API endpoint is not configured for this build." };
      }
      const res = await session.signInGuardianViaBff(APP_CONFIG.apiBaseUrl, email, password);
      if (!res.ok) return { ok: false, message: res.message };
      await refreshIdentity();
      return { ok: true };
    },
    [refreshIdentity, session]
  );

  const getAccessToken = useCallback(() => session.getValidAccessToken(false), [session]);

  const signOut = useCallback(async (scope: "local" | "global" = "local") => {
    await homeworkQueue?.clearAll(deletePendingAttachmentFile);
    if (caps?.profileId) await secureStoreAdapter.deleteItem(`skp_fam_ui_${caps.profileId}`);
    const out = await session.signOut(scope);
    resetProtectedState();
    return { serverRevoked: out.serverRevoked };
  }, [caps?.profileId, homeworkQueue, resetProtectedState, session]);

  const clearLocalCache = useCallback(() => {
    cache.clearAll();
    setSubjectGen(cache.nextGeneration());
  }, [cache]);

  return (
    <FamilyContext.Provider
      value={{
        locale,
        toggleLocale: () => setLocale((l) => (l === "en" ? "hi" : "en")),
        ready,
        signedIn,
        caps,
        activeMode,
        authEntryMode,
        setActiveMode,
        childrenList,
        selectedStudentId,
        selectStudent,
        lastRefreshIso,
        authError,
        api,
        cache,
        homeworkQueue,
        subjectGen,
        signInStudent,
        signInGuardian,
        signOut,
        getAccessToken,
        refreshIdentity,
        clearLocalCache,
      }}
    >
      {children}
    </FamilyContext.Provider>
  );
}

export function useFamily() {
  const ctx = useContext(FamilyContext);
  if (!ctx) throw new Error("useFamily must be used inside FamilyProvider");
  return ctx;
}
