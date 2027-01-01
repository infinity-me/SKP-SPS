import type { MetadataRoute } from "next";
import { isInformationalPreviewMode } from "@/lib/preview-policy";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const appOrigin = process.env.NEXT_PUBLIC_APP_ORIGIN || "";
  const isProd =
    !isInformationalPreviewMode() &&
    appOrigin.includes("skpsps.in") &&
    !appOrigin.includes("staging") &&
    !appOrigin.includes("workers.dev");

  if (!isProd) {
    return {
      rules: [{ userAgent: "*", disallow: "/" }],
    };
  }

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/staff", "/cms", "/api", "/auth", "/dashboard", "/student", "/teacher", "/login", "/signup"],
      },
    ],
    sitemap: "https://skpsps.in/sitemap.xml",
  };
}
