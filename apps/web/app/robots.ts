import type { MetadataRoute } from "next";
import { SITE_URL, UNCRAWLED_PATHS } from "@/shared/config/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: UNCRAWLED_PATHS }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
