import type { Metadata } from "next";
import {
  OPEN_GRAPH_LOCALES,
  SITE_IMAGE,
  SITE_LANGUAGES,
  SITE_NAME,
  SITE_TWITTER_HANDLE,
  SITE_URL,
  hasTranslation,
  languageAlternates,
  localizedPath,
  type SiteLanguage,
} from "@/shared/config/site";

export function pageMetadata({
  path,
  language = "en",
  title,
  description,
  absoluteTitle = false,
  image,
  rss = false,
}: {
  path: string;
  language?: SiteLanguage;
  title: string;
  description: string;
  absoluteTitle?: boolean;
  image?: string;
  rss?: boolean;
}): Metadata {
  const url = localizedPath(language, path);
  const shared = absoluteTitle ? title : `${title} | ${SITE_NAME}`;
  const picture = image
    ? { url: image, width: 1200, height: 630, alt: shared }
    : SITE_IMAGE;
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: {
      canonical: url,
      languages: languageAlternates(path),
      ...(rss ? { types: { "application/rss+xml": "/changelog/feed.xml" } } : {}),
    },
    robots: {
      index: true,
      follow: true,
      googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 },
    },
    openGraph: {
      type: "website",
      url,
      siteName: SITE_NAME,
      title: shared,
      description,
      locale: OPEN_GRAPH_LOCALES[language],
      alternateLocale: hasTranslation(path)
        ? SITE_LANGUAGES.filter((item) => item !== language).map((item) => OPEN_GRAPH_LOCALES[item])
        : undefined,
      images: [picture],
    },
    twitter: {
      card: "summary_large_image",
      site: SITE_TWITTER_HANDLE,
      creator: SITE_TWITTER_HANDLE,
      title: shared,
      description,
      images: [picture.url],
    },
  };
}

export function pageGraph({
  path,
  language = "en",
  title,
  description,
  trail,
  extra = [],
}: {
  path: string;
  language?: SiteLanguage;
  title: string;
  description: string;
  trail: readonly { name: string; path: string }[];
  extra?: readonly Record<string, unknown>[];
}) {
  const absolute = (target: string) => `${SITE_URL}${localizedPath(language, target)}`;
  const url = absolute(path);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${url}#webpage`,
        url,
        name: title,
        description,
        inLanguage: language,
        isPartOf: { "@id": `${SITE_URL}/#website` },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [{ name: SITE_NAME, path: "/" }, ...trail].map((item, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: item.name,
          item: absolute(item.path),
        })),
      },
      ...extra,
    ],
  };
}
