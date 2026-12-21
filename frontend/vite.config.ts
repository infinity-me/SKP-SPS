import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import nextConfig from "./next.config.mjs";

export default defineConfig({
  plugins: [
    // Pass nextConfig inline so vinext skips its secondary loader hook
    // (avoids Node 24.11 registerHooks conflict with @cloudflare/config).
    vinext({ nextConfig: { images: nextConfig.images } }),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
});
