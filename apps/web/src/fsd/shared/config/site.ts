export const SITE_URL = "https://genyxo.com";
export const SITE_NAME = "Genyxo";
export const SITE_TITLE = "Genyxo - Gemini, Claude and 30 free AI models in one chat";
export const SITE_DESCRIPTION =
  "Chat with Gemini, Claude, GPT, Llama, Mistral, Nemotron and more in one AI workspace. 30 models are free to use; one credit balance covers the rest.";
export const SITE_IMAGE = { url: "/images/mainbanner2.png", width: 1200, height: 630, alt: "Genyxo - different AI models, one place to work" };
export const SITE_TWITTER_HANDLE = "@genyxo_ai";
export const SITE_LANGUAGES = ["en", "uk", "de", "es", "fr"] as const;
export type SiteLanguage = (typeof SITE_LANGUAGES)[number];
export const TRANSLATED_LANGUAGES = SITE_LANGUAGES.filter(
  (language): language is Exclude<SiteLanguage, "en"> => language !== "en",
);
export const OPEN_GRAPH_LOCALES: Readonly<Record<SiteLanguage, string>> = {
  en: "en_US",
  uk: "uk_UA",
  de: "de_DE",
  es: "es_ES",
  fr: "fr_FR",
};

type ChangeFrequency = "daily" | "weekly" | "monthly" | "yearly";
export interface PublicPage {
  readonly path: string;
  readonly priority: number;
  readonly changeFrequency: ChangeFrequency;
  readonly lastModified: string;
  readonly translated: boolean;
}

export const PUBLIC_PAGES: readonly PublicPage[] = [
  { path: "/", priority: 1, changeFrequency: "weekly", lastModified: "2026-12-28", translated: true },
  { path: "/chat", priority: 0.9, changeFrequency: "weekly", lastModified: "2026-12-28", translated: false },
  { path: "/models", priority: 0.8, changeFrequency: "weekly", lastModified: "2026-12-28", translated: true },
  { path: "/pricing", priority: 0.8, changeFrequency: "monthly", lastModified: "2026-12-28", translated: true },
  { path: "/download", priority: 0.8, changeFrequency: "weekly", lastModified: "2026-12-28", translated: true },
  { path: "/changelog", priority: 0.6, changeFrequency: "weekly", lastModified: "2026-12-28", translated: true },
  { path: "/policies/faq", priority: 0.6, changeFrequency: "monthly", lastModified: "2026-12-28", translated: true },
  { path: "/policies/policies", priority: 0.3, changeFrequency: "yearly", lastModified: "2026-12-28", translated: true },
  { path: "/policies/privacy-policy", priority: 0.3, changeFrequency: "yearly", lastModified: "2026-03-06", translated: false },
  { path: "/policies/terms-of-service", priority: 0.3, changeFrequency: "yearly", lastModified: "2026-03-06", translated: false },
  { path: "/policies/refund-policy", priority: 0.3, changeFrequency: "yearly", lastModified: "2026-12-03", translated: false },
];

export const UNCRAWLED_PATHS = ["/api/", "/auth/"];

export function isSiteLanguage(value: string): value is SiteLanguage {
  return SITE_LANGUAGES.some((language) => language === value);
}

export function hasTranslation(path: string): boolean {
  return (
    path.startsWith("/models/") ||
    PUBLIC_PAGES.some((page) => page.translated && page.path === path)
  );
}

export function localizedPath(language: SiteLanguage, path: string): string {
  const [pathname] = path.split(/[?#]/);
  if (language === "en" || !hasTranslation(pathname)) return path;
  return path === "/" ? `/${language}` : `/${language}${path}`;
}

export function splitLocale(pathname: string): { language: SiteLanguage; path: string } {
  const [, first = "", ...rest] = pathname.split("/");
  return first !== "en" && isSiteLanguage(first)
    ? { language: first, path: `/${rest.join("/")}` }
    : { language: "en", path: pathname };
}

export function languageAlternates(path: string): Record<string, string> | undefined {
  if (!hasTranslation(path)) return undefined;
  return Object.fromEntries([
    ...SITE_LANGUAGES.map((language) => [language, localizedPath(language, path)]),
    ["x-default", path],
  ]);
}
