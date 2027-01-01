import type { MetadataRoute } from "next";
import { isInformationalPreviewMode, isPreviewBlockedHtml } from "@/lib/preview-policy";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://skpsps.in";
  const allRoutes = [
    "", "/about", "/principal", "/academics", "/facilities", "/faculty",
    "/school-life", "/clubs", "/scholarships", "/admission", "/prospectus",
    "/visit", "/fees", "/notices", "/circulars", "/calendar", "/rules",
    "/gallery", "/achievements", "/toppers", "/disclosures", "/policies",
    "/faq", "/contact", "/alumni", "/careers", "/store",
  ];
  const preview = isInformationalPreviewMode();
  const routes = preview
    ? allRoutes.filter((r) => !isPreviewBlockedHtml(r || "/"))
    : allRoutes;
  return routes.map((r) => ({
    url: `${base}${r}`,
    changeFrequency: r === "" || r === "/notices" ? "daily" : "weekly",
    priority: r === "" ? 1.0 : r === "/admission" ? 0.9 : 0.7,
  }));
}
