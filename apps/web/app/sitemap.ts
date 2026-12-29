import type { MetadataRoute } from "next";
import {
  PUBLIC_PAGES,
  SITE_LANGUAGES,
  SITE_URL,
  languageAlternates,
  localizedPath,
  type PublicPage,
} from "@/shared/config/site";
import { PUBLIC_MODELS } from "@/widgets/site/server";

const MODEL_PAGES: readonly PublicPage[] = PUBLIC_MODELS.map((model) => ({
  path: `/models/${model.slug}`,
  priority: 0.5,
  changeFrequency: "monthly",
  lastModified: "2026-12-28",
  translated: true,
}));

export default function sitemap(): MetadataRoute.Sitemap {
  return [...PUBLIC_PAGES, ...MODEL_PAGES].flatMap((page) => {
    const alternates = languageAlternates(page.path);
    const languages = alternates
      ? Object.fromEntries(
          Object.entries(alternates).map(([language, path]) => [language, `${SITE_URL}${path}`]),
        )
      : undefined;
    return (page.translated ? SITE_LANGUAGES : (["en"] as const)).map((language) => ({
      url: `${SITE_URL}${localizedPath(language, page.path)}`,
      lastModified: page.lastModified,
      changeFrequency: page.changeFrequency,
      priority: page.priority,
      ...(languages ? { alternates: { languages } } : {}),
    }));
  });
}
