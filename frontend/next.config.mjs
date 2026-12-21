import path from "path";
import { LEGACY_IMAGE_REDIRECTS } from "./legacy-redirects.mjs";

/** @type {import("next").NextConfig} */
const nextConfig = {
  // Trace & bundle shared monorepo packages (@skp/school-bot, @skp/contracts, @skp/domain)
  outputFileTracingRoot: path.resolve(import.meta.dirname, ".."),
  turbopack: {
    root: path.resolve(import.meta.dirname, ".."),
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.supabase.co",
      },
    ],
  },
  async redirects() {
    return LEGACY_IMAGE_REDIRECTS;
  },
};

export default nextConfig;
