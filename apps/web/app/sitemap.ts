import type { MetadataRoute } from "next";
import { PUBLIC_PAGES, SITE_URL } from "@/shared/config/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return PUBLIC_PAGES.map(page => ({
    url: `${SITE_URL}${page.path === "/" ? "/" : page.path}`,
    lastModified,
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }));
}
