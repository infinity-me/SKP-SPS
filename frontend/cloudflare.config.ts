import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "skp-school-os-staging",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-20",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: true,
    previewUrls: true,
    // Production domain `skpsps.in` is attached ONLY after DNS cutover & owner sign-off.
    // Zone ID (pending): d548e117b511dbfcedb6168db74a8063
    observability: {
      enabled: true,
      redactQueryString: true,
      logs: {
        enabled: true,
        headSamplingRate: 1,
        invocationLogs: true,
      },
      traces: {
        enabled: true,
        headSamplingRate: 1,
      },
      issues: {
        enabled: true,
      },
    },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
    },
  }),
});
