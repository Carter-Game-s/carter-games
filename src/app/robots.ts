import type { MetadataRoute } from "next";
import { SITE_ORIGIN } from "@/lib/site/urls";
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/browser", "/settings", "/migration-recovery"],
    },
    sitemap: SITE_ORIGIN + "/sitemap.xml",
    host: SITE_ORIGIN,
  };
}
