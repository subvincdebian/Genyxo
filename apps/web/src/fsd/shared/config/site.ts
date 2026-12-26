// Public identity of the site for metadata, sitemaps and structured data.
export const SITE_URL = "https://genyxo.com";
export const SITE_NAME = "Genyxo";
export const SITE_TITLE = "Genyxo - Gemini, Claude and 30 free AI models in one chat";
export const SITE_DESCRIPTION =
  "Chat with Gemini, Claude, GPT, Llama, Mistral, Nemotron and more in one AI workspace. 30 models are free to use; one credit balance covers the rest.";
export const SITE_IMAGE = { url: "/images/mainbanner2.png", width: 1200, height: 630, alt: "Genyxo - different AI models, one place to work" };
export const SITE_TWITTER_HANDLE = "@genyxo_ai";
/** Interface languages (the page language is chosen in the browser). */
export const SITE_LANGUAGES = ["en", "uk", "de", "es", "fr"] as const;

/** Public pages for the sitemap; everything else is private or a redirect. */
export const PUBLIC_PAGES: { path: string; priority: number; changeFrequency: "daily" | "weekly" | "monthly" | "yearly"; lastModified: string }[] = [
  { path: "/", priority: 1, changeFrequency: "weekly", lastModified: "2026-04-01T00:00:00.000Z" },
  { path: "/chat", priority: .9, changeFrequency: "weekly", lastModified: "2026-04-01T00:00:00.000Z" },
  { path: "/policies/faq", priority: .6, changeFrequency: "monthly", lastModified: "2026-03-15T00:00:00.000Z" },
  { path: "/policies/privacy-policy", priority: .3, changeFrequency: "yearly", lastModified: "2026-03-01T00:00:00.000Z" },
  { path: "/policies/terms-of-service", priority: .3, changeFrequency: "yearly", lastModified: "2026-03-01T00:00:00.000Z" },
  { path: "/policies/refund-policy", priority: .3, changeFrequency: "yearly", lastModified: "2026-12-06T00:00:00.000Z" },
  { path: "/policies/policies", priority: .3, changeFrequency: "yearly", lastModified: "2026-03-01T00:00:00.000Z" },
];

/** Paths search engines should not crawl: accounts, admin, APIs, private chats. */
export const PRIVATE_PATHS = ["/api/", "/auth/", "/admin", "/dashboard", "/profile", "/notifications", "/support", "/library", "/projects", "/scheduled", "/maps", "/plugins", "/c/", "/share/", "/remote/", "/sign-in"];
