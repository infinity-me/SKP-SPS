import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { type AppLocale, SCHOOL_IDENTITY_DEFAULT } from "@skp/design";
import { AttendanceDraftQueue, SkpApiClient, SkpMobileSession } from "@skp/mobile-core";
import { APP_CONFIG } from "../config";
import { secureStoreAdapter } from "../storage";

export interface StaffCaps {
  schoolId: string | null;
  schoolName: string;
  profileId: string | null;
  displayName: string;
  staffRoles: string[];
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
  caps: StaffCaps | null;
  activeRole: string | null;
  setActiveRole: (role: string) => void;
  hasPerm: (perm: string) => boolean;
  authError: string | null;
  api: SkpApiClient;
  draftQueue: AttendanceDraftQueue | null;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; message?: string }>;
  signOut: () => Promise<{ serverRevoked: boolean }>;
  refreshIdentity: () => Promise<void>;
}

const StaffContext = createContext<StaffContextValue | null>(null);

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
  const [caps, setCaps] = useState<StaffCaps | null>(null);
  const [activeRole, setActiveRole] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const draftQueue = useMemo(
    () => (caps?.profileId ? new AttendanceDraftQueue(secureStoreAdapter, caps.profileId) : null),
    [caps?.profileId]
  );

  const refreshIdentity = useCallback(async () => {
    setAuthError(null);
    const token = await session.getValidAccessToken(false);
    if (!token) {
      setSignedIn(false);
      setCaps(null);
      setActiveRole(null);
      setReady(true);
      return;
    }
    const res = await api.request<Record<string, any>>("/api/v1/mobile/capabilities");
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        await session.signOut();
        setSignedIn(false);
        setCaps(null);
        setActiveRole(null);
      }
      setAuthError(res.message);
      setReady(true);
      return;
    }
    const d = res.data;
    const sRoles: string[] = Array.isArray(d.staffRoles) ? d.staffRoles : [];
    setCaps({
      schoolId: d.schoolId ?? null,
      schoolName: d.school?.schoolName || SCHOOL_IDENTITY_DEFAULT.name,
      profileId: d.profile?.id ?? null,
      displayName: d.profile?.displayName || "Staff Member",
      staffRoles: sRoles,
      permissions: Array.isArray(d.permissions) ? d.permissions : [],
      mfaLevel: d.mfa?.currentLevel ?? null,
      mfaRequired: Boolean(d.mfa?.mfaRequired),
      mfaSatisfied: Boolean(d.mfa?.satisfied),
      featureFlags: d.featureFlags ?? {},
    });
    setActiveRole((prev) => (prev && sRoles.includes(prev) ? prev : sRoles.length === 1 ? sRoles[0] : null));
    setSignedIn(true);
    setReady(true);
  }, [api, session]);

  useEffect(() => {
    void refreshIdentity();
  }, [refreshIdentity]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!APP_CONFIG.supabaseUrl || !APP_CONFIG.supabasePublishableKey) {
        return { ok: false, message: "App authentication settings are missing for this build." };
      }
      const r = await session.signInWithPassword(email, password);
      if (!r.ok) return { ok: false, message: r.message };
      await refreshIdentity();
      return { ok: true };
    },
    [refreshIdentity, session]
  );

  const signOut = useCallback(async () => {
    await draftQueue?.clearAll();
    const out = await session.signOut();
    setSignedIn(false);
    setCaps(null);
    setActiveRole(null);
    return { serverRevoked: out.serverRevoked };
  }, [draftQueue, session]);

  const hasPerm = useCallback(
    (perm: string) => Boolean(caps?.permissions.includes(perm)),
    [caps?.permissions]
  );

  return (
    <StaffContext.Provider
      value={{
        locale,
        toggleLocale: () => setLocale((l) => (l === "en" ? "hi" : "en")),
        ready,
        signedIn,
        caps,
        activeRole,
        setActiveRole,
        hasPerm,
        authError,
        api,
        draftQueue,
        signIn,
        signOut,
        refreshIdentity,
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
