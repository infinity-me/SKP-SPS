import type { ExpoConfig } from "expo/config";

const appEnv = process.env.EXPO_PUBLIC_APP_ENV || "staging";
const isStaging = appEnv !== "production";

const config: ExpoConfig = {
  name: isStaging ? "SKP Family (Staging)" : "SKP Family",
  slug: "skp-family-mobile",
  version: "0.1.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  scheme: "skpfamily",
  newArchEnabled: true,
  splash: {
    image: "./assets/splash-icon.png",
    resizeMode: "contain",
    backgroundColor: "#183451",
  },
  ios: {
    supportsTablet: true,
    bundleIdentifier: isStaging ? "in.skpsps.family.staging" : "in.skpsps.family",
    buildNumber: "1",
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSFaceIDUsageDescription: "Optional local convenience unlock only; server roles and MFA remain enforced.",
    },
  },
  android: {
    package: isStaging ? "in.skpsps.family.staging" : "in.skpsps.family",
    versionCode: 1,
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
  ],
  extra: {
    appKind: "family",
    appEnv,
    apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL || "https://skp-school-os-staging.mauryaman2005.workers.dev",
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL || "",
    supabasePublishableKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "",
    deepLinkDomain: "skp-school-os-staging.mauryaman2005.workers.dev",
  },
};

export default config;
