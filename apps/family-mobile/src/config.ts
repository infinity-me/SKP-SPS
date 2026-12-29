import Constants from "expo-constants";

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string>;

export const APP_CONFIG = {
  appKind: "family" as const,
  appEnv: extra.appEnv || process.env.EXPO_PUBLIC_APP_ENV || "staging",
  appVersion: Constants.expoConfig?.version || "0.1.0",
  apiBaseUrl: (extra.apiBaseUrl || process.env.EXPO_PUBLIC_API_BASE_URL || "https://skp-school-os-staging.mauryaman2005.workers.dev").replace(/\/$/, ""),
  supabaseUrl: (extra.supabaseUrl || process.env.EXPO_PUBLIC_SUPABASE_URL || "").replace(/\/$/, ""),
  supabasePublishableKey: extra.supabasePublishableKey || process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "",
  deepLinkDomain: extra.deepLinkDomain || "skp-school-os-staging.mauryaman2005.workers.dev",
  isStaging: (extra.appEnv || process.env.EXPO_PUBLIC_APP_ENV || "staging") !== "production",
} as const;
