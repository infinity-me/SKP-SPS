import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type AppLocale, SCHOOL_IDENTITY_DEFAULT } from "@skp/design";
import { AttendanceDraftQueue, FinaliseOperationStore, SkpApiClient, SkpMobileSession } from "@skp/mobile-core";
import { APP_CONFIG } from "../config";
import { secureStoreAdapter } from "../storage";

export interface StaffCaps {
  schoolId: string | null;
  schoolName: string;
  profileId: string | null;
  displayName: string;
  staffRoles: string[];
  selectedRoleCode: string | null;
  requiresRoleSelection: boolean;
  permissions: string[];
  mfaLevel: string | null;
  mfaRequired: boolean;
  mfaSatisfied: boolean;
  featureFlags: Record<string, boolean>;
}

interface StaffContextValue {
  locale: AppLocale;
  toggleLocale: () => void;
  ready: boolean;
  signedIn: boolean;
  offlineMode: boolean;
  caps: StaffCaps | null;
  activeRole: string | null;
  setActiveRole: (role: string) => void;
  hasPerm: (perm: string) => boolean;
  authError: string | null;
  api: SkpApiClient;
  draftQueue: AttendanceDraftQueue | null;
  finaliseOpStore: FinaliseOperationStore | null;
  signInTeacherId: (teacherId: string, password: string) => Promise<{ ok: boolean; message?: string }>;
  signOut: (scope?: "local" | "global") => Promise<{ serverRevoked: boolean }>;
  refreshIdentity: (roleOverride?: string | null) => Promise<void>;
  listMfaFactors: () => Promise<{ ok: boolean; totp: Array<{ id: string; friendlyName: string; status: string }>; message?: string }>;
  enrollTotp: () => Promise<{ ok: boolean; factorId?: string; secret?: string; uri?: string; message?: string }>;
  verifyTotp: (factorId: string, code: string) => Promise<{ ok: boolean; message?: string }>;
}

const StaffContext = createContext<StaffContextValue | null>(null);
const CACHED_CAPS_KEY = "skp_stf_cached_caps_v1";

/** Persists strictly non-secret UI metadata so offline force-stop relaunch keeps Local Draft Queue reachable. */
function serializeCachedCaps(c: StaffCaps): string {
  return JSON.stringify({
    schoolId: c.schoolId,
    schoolName: c.schoolName,
    profileId: c.profileId,
    displayName: c.displayName,
    staffRoles: c.staffRoles,
    selectedRoleCode: c.selectedRoleCode,
    requiresRoleSelection: c.requiresRoleSelection,
    permissions: c.permissions,
    mfaRequired: c.mfaRequired,
    featureFlags: c.featureFlags,
  });
}

function parseCachedCaps(raw: string | null): StaffCaps | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<StaffCaps>;
    if (!p || typeof p.profileId !== "string" || !Array.isArray(p.staffRoles) || !Array.isArray(p.permissions)) return null;
    return {
      schoolId: typeof p.schoolId === "string" ? p.schoolId : null,
      schoolName: typeof p.schoolName === "string" ? p.schoolName : SCHOOL_IDENTITY_DEFAULT.name,
      profileId: p.profileId,
      displayName: typeof p.displayName === "string" ? p.displayName : "Staff Member",
      staffRoles: p.staffRoles.filter((r): r is string => typeof r === "string"),
      selectedRoleCode: typeof p.selectedRoleCode === "string" ? p.selectedRoleCode : null,
      requiresRoleSelection: Boolean(p.requiresRoleSelection),
      permissions: p.permissions.filter((perm): perm is string => typeof perm === "string"),
      // Never treat offline cache as MFA-satisfied; privileged writes require live server check!
      mfaLevel: null,
      mfaRequired: Boolean(p.mfaRequired),
      mfaSatisfied: false,
      featureFlags: p.featureFlags && typeof p.featureFlags === "object" ? p.featureFlags : {},
    };
  } catch {
    return null;
  }
}

export function StaffProvider({ children }: { children: React.ReactNode }) {
  const session = useMemo(
    () =>
      new SkpMobileSession({
        appKind: "staff",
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

  const [locale, setLocale] = useState<AppLocale>("en");
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [caps, setCaps] = useState<StaffCaps | null>(null);
  const [activeRole, setActiveRoleState] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const reqGenRef = useRef(0);

  const draftQueue = useMemo(
    () => (caps?.profileId ? new AttendanceDraftQueue(secureStoreAdapter, caps.profileId) : null),
    [caps?.profileId]
  );
  const finaliseOpStore = useMemo(
    () => (caps?.profileId ? new FinaliseOperationStore(secureStoreAdapter, caps.profileId) : null),
    [caps?.profileId]
  );

  const refreshIdentity = useCallback(async (roleOverride?: string | null) => {
    const gen = ++reqGenRef.current;
    setAuthError(null);
    const token = await session.getValidAccessToken(false);
    if (gen !== reqGenRef.current) return;
    if (!token) {
      await secureStoreAdapter.deleteItem(CACHED_CAPS_KEY).catch(() => undefined);
      setSignedIn(false);
      setOfflineMode(false);
      setCaps(null);
      setActiveRoleState(null);
      setReady(true);
      return;
    }
    const qs = roleOverride ? `?roleCode=${encodeURIComponent(roleOverride)}` : "";
    const res = await api.request<Record<string, any>>(`/api/v1/mobile/capabilities${qs}`);
    if (gen !== reqGenRef.current) return;
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        await secureStoreAdapter.deleteItem(CACHED_CAPS_KEY).catch(() => undefined);
        await session.signOut("local");
        setSignedIn(false);
        setOfflineMode(false);
        setCaps(null);
        setActiveRoleState(null);
        setAuthError(res.message);
        setReady(true);
        return;
      }
      if (res.status === 0) {
        const cached = parseCachedCaps(await secureStoreAdapter.getItem(CACHED_CAPS_KEY));
        if (cached && cached.profileId) {
          setCaps(cached);
          setActiveRoleState(cached.selectedRoleCode);
          setSignedIn(true);
          setOfflineMode(true);
          setAuthError(null);
          setReady(true);
          return;
        }
      }
      setAuthError(res.message);
      setReady(true);
      return;
    }
    const d = res.data;
    const sRoles: string[] = Array.isArray(d.staffRoles) ? d.staffRoles : [];
    const roleKey = d.profile?.id ? `skp_stf_role_${d.profile.id}` : null;
    const savedRole = roleKey ? await secureStoreAdapter.getItem(roleKey) : null;
    const resolvedRole = typeof d.selectedRoleCode === "string" && sRoles.includes(d.selectedRoleCode)
      ? d.selectedRoleCode
      : savedRole && sRoles.includes(savedRole)
        ? savedRole
        : sRoles.length === 1
          ? sRoles[0]
          : null;
    const nextCaps: StaffCaps = {
      schoolId: d.schoolId ?? null,
      schoolName: d.school?.schoolName || SCHOOL_IDENTITY_DEFAULT.name,
      profileId: d.profile?.id ?? null,
      displayName: d.profile?.displayName || "Staff Member",
      staffRoles: sRoles,
      selectedRoleCode: resolvedRole,
      requiresRoleSelection: Boolean(d.requiresRoleSelection),
      permissions: Array.isArray(d.permissions) ? d.permissions : [],
      mfaLevel: d.mfa?.currentLevel ?? null,
      mfaRequired: Boolean(d.mfa?.mfaRequired),
      mfaSatisfied: Boolean(d.mfa?.satisfied),
      featureFlags: d.featureFlags ?? {},
    };
    setCaps(nextCaps);
    await secureStoreAdapter.setItem(CACHED_CAPS_KEY, serializeCachedCaps(nextCaps)).catch(() => undefined);
    setActiveRoleState(resolvedRole);
    setSignedIn(true);
    setOfflineMode(false);
    setReady(true);
  }, [api, session]);

  useEffect(() => {
    void refreshIdentity(null);
  }, [refreshIdentity]);

  const setActiveRole = useCallback((role: string) => {
    setActiveRoleState(role);
    if (caps?.profileId) {
      void secureStoreAdapter.setItem(`skp_stf_role_${caps.profileId}`, role).catch(() => undefined);
    }
    void refreshIdentity(role);
  }, [caps?.profileId, refreshIdentity]);

  const signInTeacherId = useCallback(
    async (teacherId: string, password: string) => {
      if (!APP_CONFIG.apiBaseUrl) {
        return { ok: false, message: "App API endpoint is not configured for this build." };
      }
      const r = await session.signInWithSchoolId(APP_CONFIG.apiBaseUrl, {
        category: "staff",
        identifier: teacherId,
        password,
      });
      if (!r.ok) return { ok: false, message: r.message };
      await refreshIdentity(null);
      return { ok: true };
    },
    [refreshIdentity, session]
  );

  const signOut = useCallback(async (scope: "local" | "global" = "local") => {
    reqGenRef.current += 1;
    await draftQueue?.clearAll();
    await finaliseOpStore?.clearAll();
    await secureStoreAdapter.deleteItem(CACHED_CAPS_KEY).catch(() => undefined);
    if (caps?.profileId) await secureStoreAdapter.deleteItem(`skp_stf_role_${caps.profileId}`);
    const out = await session.signOut(scope);
    setSignedIn(false);
    setOfflineMode(false);
    setCaps(null);
    setActiveRoleState(null);
    return { serverRevoked: out.serverRevoked };
  }, [caps?.profileId, draftQueue, finaliseOpStore, session]);

  const hasPerm = useCallback(
    (perm: string) => Boolean(caps?.permissions.includes(perm)),
    [caps?.permissions]
  );

  const listMfaFactors = useCallback(async () => {
    const r = await session.listMfaFactors();
    return r.ok ? { ok: true, totp: r.data.totp } : { ok: false, totp: [], message: r.message };
  }, [session]);

  const enrollTotp = useCallback(async () => {
    const r = await session.enrollTotp("SKP Staff App");
    return r.ok ? { ok: true, factorId: r.data.factorId, secret: r.data.secret, uri: r.data.uri } : { ok: false, message: r.message };
  }, [session]);

  const verifyTotp = useCallback(async (factorId: string, code: string) => {
    const r = await session.challengeAndVerifyTotp(factorId, code);
    if (!r.ok) return { ok: false, message: r.message };
    await refreshIdentity(activeRole);
    return { ok: true };
  }, [activeRole, refreshIdentity, session]);

  return (
    <StaffContext.Provider
      value={{
        locale,
        toggleLocale: () => setLocale((l) => (l === "en" ? "hi" : "en")),
        ready,
        signedIn,
        offlineMode,
        caps,
        activeRole,
        setActiveRole,
        hasPerm,
        authError,
        api,
        draftQueue,
        finaliseOpStore,
        signInTeacherId,
        signOut,
        refreshIdentity,
        listMfaFactors,
        enrollTotp,
        verifyTotp,
      }}
    >
      {children}
    </StaffContext.Provider>
  );
}

export function useStaff() {
  const ctx = useContext(StaffContext);
  if (!ctx) throw new Error("useStaff must be used inside StaffProvider");
  return ctx;
}