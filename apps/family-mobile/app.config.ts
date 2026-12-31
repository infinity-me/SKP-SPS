import type { ExpoConfig } from "expo/config";

const appEnv = process.env.EXPO_PUBLIC_APP_ENV || "staging";
const isIsolated = appEnv === "isolated";
const isStaging = appEnv === "staging";
const apiBaseUrl = isIsolated
  ? process.env.EXPO_PUBLIC_API_BASE_URL || ""
  : process.env.EXPO_PUBLIC_API_BASE_URL || "https://skp-school-os-staging.mauryaman2005.workers.dev";

const config: ExpoConfig = {
  name: isIsolated ? "SKP Family (Isolated)" : isStaging ? "SKP Family (Staging)" : "SKP Family",
  slug: "skp-family-mobile",
  version: "0.1.11",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  scheme: isIsolated ? "skpfamilyiso" : "skpfamily",
  // Paper (newArchEnabled: false) + removeFontScale:true lets Android cleanly recreate MainActivity
  // on live font_scale changes (1.0->1.3->1.5->1.0) so ALL mounted text genuinely enlarges without
  // RN #52895 Fabric clipping. Session, drafts, activeMode & selectedChild survive via SecureStore.
  newArchEnabled: false,
  splash: {
    image: "./assets/splash-icon.png",
    resizeMode: "contain",
    backgroundColor: "#183451",
  },
  ios: {
    supportsTablet: true,
    bundleIdentifier: isIsolated ? "in.skpsps.family.isolated" : isStaging ? "in.skpsps.family.staging" : "in.skpsps.family",
    buildNumber: "12",
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSFaceIDUsageDescription: "Optional local convenience unlock only; server roles and MFA remain enforced.",
      ...(isIsolated
        ? { NSAppTransportSecurity: { NSAllowsLocalNetworking: true } }
        : {}),
    },
  },
  android: {
    package: isIsolated ? "in.skpsps.family.isolated" : isStaging ? "in.skpsps.family.staging" : "in.skpsps.family",
    versionCode: 12,
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#183451",
    },
    allowBackup: false,
    permissions: ["INTERNET"],
    blockedPermissions: [
      "android.permission.ACCESS_FINE_LOCATION",
      "android.permission.ACCESS_COARSE_LOCATION",
      "android.permission.ACCESS_BACKGROUND_LOCATION",
      "android.permission.READ_CONTACTS",
      "android.permission.READ_MEDIA_IMAGES",
      "android.permission.READ_MEDIA_VIDEO",
      "android.permission.SYSTEM_ALERT_WINDOW",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
    ],
  },
  plugins: [
    "expo-secure-store",
    [
      "expo-font",
      {
        fonts: ["./assets/fonts/NotoSansDevanagari-Regular.ttf"],
      },
    ],
    ["../../tools/mobile/withSkpAndroidConfig.js", { appEnv, removeFontScale: true }],
    "../../tools/mobile/withSkpPdfRenderer.js",
  ],
  extra: {
    appKind: "family",
    appEnv,
    apiBaseUrl,
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL || "",
    supabasePublishableKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "",
    runMarker: process.env.EXPO_PUBLIC_RUN_MARKER || "",
    deepLinkDomain: isIsolated ? "10.0.2.2" : "skp-school-os-staging.mauryaman2005.workers.dev",
  },
};

export default config;
