import path from "path";

/** @type {import("next").NextConfig} */
const nextConfig = {
  // Trace & bundle shared monorepo packages (@skp/school-bot, @skp/contracts, @skp/domain)
  outputFileTracingRoot: path.resolve(import.meta.dirname, ".."),
  turbopack: {
    root: path.resolve(import.meta.dirname, ".."),
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "www.gstatic.com",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "**.onrender.com", // Legacy Render avatars — remove after P9 Supabase Storage migration
      },
    ],
  },
};

export default nextConfig;
