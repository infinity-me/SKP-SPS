import Constants from "expo-constants";

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string>;
const appEnv = extra.appEnv || process.env.EXPO_PUBLIC_APP_ENV || "staging";
const isIsolated = appEnv === "isolated";
const rawApiBase = (extra.apiBaseUrl || process.env.EXPO_PUBLIC_API_BASE_URL || "").replace(/\/$/, "");

export const APP_CONFIG = {
  appKind: "family" as const,
  appEnv,
  appVersion: Constants.expoConfig?.version || "0.1.2",
  // Isolated builds NEVER silently fall back to hosted staging!
  apiBaseUrl: isIsolated
    ? rawApiBase
    : rawApiBase || "https://skp-school-os-staging.mauryaman2005.workers.dev",
  supabaseUrl: (extra.supabaseUrl || process.env.EXPO_PUBLIC_SUPABASE_URL || "").replace(/\/$/, ""),
  supabasePublishableKey: extra.supabasePublishableKey || process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "",
  runMarker: extra.runMarker || process.env.EXPO_PUBLIC_RUN_MARKER || "",
  deepLinkDomain: extra.deepLinkDomain || (isIsolated ? "10.0.2.2" : "skp-school-os-staging.mauryaman2005.workers.dev"),
  isIsolated,
  isStaging: appEnv === "staging",
} as const;
