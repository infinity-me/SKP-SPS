import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://skpsps.in";
  const routes = [
    "", "/about", "/principal", "/academics", "/facilities", "/faculty",
    "/school-life", "/clubs", "/scholarships", "/admission", "/prospectus",
    "/visit", "/fees", "/notices", "/circulars", "/calendar", "/rules",
    "/gallery", "/achievements", "/toppers", "/disclosures", "/policies",
    "/faq", "/contact", "/alumni", "/careers", "/store",
  ];
  return routes.map((r) => ({
    url: `${base}${r}`,
    changeFrequency: r === "" || r === "/notices" ? "daily" : "weekly",
    priority: r === "" ? 1.0 : r === "/admission" ? 0.9 : 0.7,
  }));
}
