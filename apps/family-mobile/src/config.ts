import Constants from "expo-constants";

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string>;
const appEnv = extra.appEnv || process.env.EXPO_PUBLIC_APP_ENV || "staging";
const isIsolated = appEnv === "isolated";

export const APP_CONFIG = {
  appKind: "family" as const,
  appEnv,
  appVersion: Constants.expoConfig?.version || "0.1.11",
  // Configured strictly via app.config.ts extra.* (never embeds hosted staging URLs inside isolated bundles!).
  apiBaseUrl: (extra.apiBaseUrl || process.env.EXPO_PUBLIC_API_BASE_URL || "").replace(/\/$/, ""),
  supabaseUrl: (extra.supabaseUrl || process.env.EXPO_PUBLIC_SUPABASE_URL || "").replace(/\/$/, ""),
  supabasePublishableKey: extra.supabasePublishableKey || process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "",
  runMarker: extra.runMarker || process.env.EXPO_PUBLIC_RUN_MARKER || "",
  deepLinkDomain: extra.deepLinkDomain || "",
  isIsolated,
  isStaging: appEnv === "staging",
} as const;
