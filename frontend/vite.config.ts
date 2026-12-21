import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import nextConfig from "./next.config.mjs";
import { LEGACY_IMAGE_REDIRECTS } from "./legacy-redirects.mjs";

export default defineConfig({
  plugins: [
    // Pass nextConfig inline so vinext skips its secondary loader hook
    // (avoids Node 24.11 registerHooks conflict with @cloudflare/config).
    vinext({
      nextConfig: {
        images: nextConfig.images,
        redirects: async () => LEGACY_IMAGE_REDIRECTS,
      },
    }),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
});
