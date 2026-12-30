/**
 * Shared Expo config plugin for SKP Family & SKP Staff (v0.1.2+).
 *
 * 1. Removes `fontScale` from MainActivity's `android:configChanges` so Android
 *    recreates the Activity cleanly on live 1.0 -> 1.3 -> 1.5 -> 1.0 font-scale
 *    changes. This avoids stale Fabric/Yoga text measure boxes on Android 13+
 *    (reproduced on iQOO I2011) WITHOUT capping accessibility scaling or forcing
 *    a manual user restart. Session (SecureStore) and unsaved drafts persist
 *    across Activity recreation.
 * 2. Sets `android:usesCleartextTraffic="true"` STRICTLY when
 *    `EXPO_PUBLIC_APP_ENV === "isolated"` so loopback `http://127.0.0.1` / `10.0.2.2`
 *    works in isolated tests; sets `"false"` explicitly for staging/production.
 */
function applySkpAndroidManifestConfig(manifest, isIsolated, removeFontScale = false) {
  const app = manifest && manifest.application && manifest.application[0];
  if (!app || !app.$) return manifest;

  app.$["android:usesCleartextTraffic"] = isIsolated ? "true" : "false";

  const activities = app.activity || [];
  for (const act of activities) {
    if (!act || !act.$) continue;
    if (act.$["android:name"] === ".MainActivity" && typeof act.$["android:configChanges"] === "string") {
      const tokens = act.$["android:configChanges"]
        .split("|")
        .map((t) => t.trim())
        .filter(Boolean);
      if (removeFontScale) {
        act.$["android:configChanges"] = tokens.filter((t) => t !== "fontScale").join("|");
      } else {
        if (!tokens.includes("fontScale")) tokens.push("fontScale");
        act.$["android:configChanges"] = tokens.join("|");
      }
    }
  }
  return manifest;
}

function withSkpAndroidConfig(config, props = {}) {
  // Lazy-require so unit tests in non-Expo CI jobs can verify pure manifest logic directly.
  const { withAndroidManifest } = require("expo/config-plugins");
  const isIsolated = String(props.appEnv || process.env.EXPO_PUBLIC_APP_ENV || "") === "isolated";
  // On Paper (newArchEnabled: false), keep `fontScale` in configChanges so Android delivers
  // live configuration changes in-process without destroying MainActivity, active keyboard
  // focus, or unsaved in-memory form/attendance drafts.
  const removeFontScale = Boolean(props.removeFontScale);

  return withAndroidManifest(config, (modConfig) => {
    applySkpAndroidManifestConfig(modConfig.modResults.manifest, isIsolated, removeFontScale);
    return modConfig;
  });
}

withSkpAndroidConfig.applySkpAndroidManifestConfig = applySkpAndroidManifestConfig;
module.exports = withSkpAndroidConfig;
