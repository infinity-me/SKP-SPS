import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const validatorPath = path.resolve("tools/mobile/validate-target.mjs");
const withSkpAndroidConfig = require(path.resolve("tools/mobile/withSkpAndroidConfig.js"));

function runValidator(extraEnv) {
  return spawnSync(process.execPath, [validatorPath], {
    env: { ...process.env, ...extraEnv },
    encoding: "utf8",
  });
}

test("v0.1.2 validate-target rejects missing, mixed, hosted-in-isolated, secret keys & missing runMarker", () => {
  // Missing env (even if legacy ALLOW_SMOKE_ONLY_NO_AUTH=true is passed — bypass removed!)
  const rEmpty = runValidator({
    EXPO_PUBLIC_APP_ENV: "",
    EXPO_PUBLIC_API_BASE_URL: "",
    EXPO_PUBLIC_SUPABASE_URL: "",
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
    ALLOW_SMOKE_ONLY_NO_AUTH: "true",
  });
  assert.notEqual(rEmpty.status, 0);

  const rBypass = runValidator({
    EXPO_PUBLIC_APP_ENV: "staging",
    EXPO_PUBLIC_API_BASE_URL: "https://skp-school-os-staging.mauryaman2005.workers.dev",
    EXPO_PUBLIC_SUPABASE_URL: "",
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
    ALLOW_SMOKE_ONLY_NO_AUTH: "true",
  });
  assert.notEqual(rBypass.status, 0, "ALLOW_SMOKE_ONLY_NO_AUTH bypass must be removed!");

  // Isolated pointing to hosted staging API
  const rHostedApi = runValidator({
    EXPO_PUBLIC_APP_ENV: "isolated",
    EXPO_PUBLIC_API_BASE_URL: "https://skp-school-os-staging.mauryaman2005.workers.dev",
    EXPO_PUBLIC_SUPABASE_URL: "http://10.0.2.2:54321",
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "local-anon-key",
  });
  assert.notEqual(rHostedApi.status, 0);

  // Isolated pointing to hosted Supabase
  const rHostedSb = runValidator({
    EXPO_PUBLIC_APP_ENV: "isolated",
    EXPO_PUBLIC_API_BASE_URL: "http://10.0.2.2:3000",
    EXPO_PUBLIC_SUPABASE_URL: "https://pbabwsihoffmlujgykdp.supabase.co",
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "local-anon-key",
  });
  assert.notEqual(rHostedSb.status, 0);

  // Isolated carrying sb_publishable_ hosted key
  const rPubKey = runValidator({
    EXPO_PUBLIC_APP_ENV: "isolated",
    EXPO_PUBLIC_API_BASE_URL: "http://10.0.2.2:3000",
    EXPO_PUBLIC_SUPABASE_URL: "http://10.0.2.2:54321",
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_forbidden_in_isolated",
  });
  assert.notEqual(rPubKey.status, 0);

  // Server secret key blocked in any target
  const rSecret = runValidator({
    EXPO_PUBLIC_APP_ENV: "isolated",
    EXPO_PUBLIC_API_BASE_URL: "http://10.0.2.2:3000",
    EXPO_PUBLIC_SUPABASE_URL: "http://10.0.2.2:54321",
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_secret_never_allow",
  });
  assert.notEqual(rSecret.status, 0);

  // Staging pointing at loopback
  const rMix = runValidator({
    EXPO_PUBLIC_APP_ENV: "staging",
    EXPO_PUBLIC_API_BASE_URL: "http://127.0.0.1:3000",
    EXPO_PUBLIC_SUPABASE_URL: "https://pbabwsihoffmlujgykdp.supabase.co",
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_dummy",
  });
  assert.notEqual(rMix.status, 0);

  // Missing runMarker when REQUIRE_RUN_MARKER=true
  const rNoMarker = runValidator({
    EXPO_PUBLIC_APP_ENV: "isolated",
    EXPO_PUBLIC_API_BASE_URL: "http://10.0.2.2:3000",
    EXPO_PUBLIC_SUPABASE_URL: "http://10.0.2.2:54321",
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.sig",
    REQUIRE_RUN_MARKER: "true",
    EXPO_PUBLIC_RUN_MARKER: "",
  });
  assert.notEqual(rNoMarker.status, 0);

  // Valid isolated config succeeds without printing key
  const rOk = runValidator({
    EXPO_PUBLIC_APP_ENV: "isolated",
    EXPO_PUBLIC_API_BASE_URL: "http://10.0.2.2:3000",
    EXPO_PUBLIC_SUPABASE_URL: "http://10.0.2.2:54321",
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.sig",
    REQUIRE_RUN_MARKER: "true",
    EXPO_PUBLIC_RUN_MARKER: "n25run_123456",
  });
  assert.equal(rOk.status, 0, rOk.stderr);
  assert.match(rOk.stdout, /TARGET_VALIDATED:/);
  assert.equal(rOk.stdout.includes("eyJhbGci"), false);
});

test("v0.1.3 withSkpAndroidConfig isolates usesCleartextTraffic & preserves fontScale on Paper (removes only if opted in)", () => {
  const makeManifest = () => ({
    application: [
      {
        $: { "android:usesCleartextTraffic": "false" },
        activity: [
          {
            $: {
              "android:name": ".MainActivity",
              "android:configChanges": "keyboard|keyboardHidden|orientation|screenSize|screenLayout|uiMode|fontScale",
            },
          },
        ],
      },
    ],
  });

  // Default (Paper / newArchEnabled: false): keeps fontScale in configChanges so live
  // changes deliver in-process without destroying MainActivity, keyboard focus, or drafts.
  const iso = withSkpAndroidConfig.applySkpAndroidManifestConfig(makeManifest(), true);
  assert.equal(iso.application[0].$["android:usesCleartextTraffic"], "true");
  assert.equal(iso.application[0].activity[0].$["android:configChanges"].includes("fontScale"), true);
  assert.equal(iso.application[0].activity[0].$["android:configChanges"].includes("screenSize"), true);

  // Staging/prod strictly disable cleartext transport
  const stg = withSkpAndroidConfig.applySkpAndroidManifestConfig(makeManifest(), false);
  assert.equal(stg.application[0].$["android:usesCleartextTraffic"], "false");
  assert.equal(stg.application[0].activity[0].$["android:configChanges"].includes("fontScale"), true);

  // Explicit opt-in removeFontScale=true still works cleanly if Fabric is ever re-enabled
  const noFs = withSkpAndroidConfig.applySkpAndroidManifestConfig(makeManifest(), true, true);
  assert.equal(noFs.application[0].activity[0].$["android:configChanges"].includes("fontScale"), false);
});
