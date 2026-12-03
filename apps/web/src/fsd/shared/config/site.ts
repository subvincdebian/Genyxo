// Public identity of the site for metadata, sitemaps and structured data.
export const SITE_URL = "https://genyxo.com";
export const SITE_NAME = "Genyxo";
export const SITE_TITLE = "Genyxo - Gemini, Claude and 30 free AI models in one chat";
export const SITE_DESCRIPTION =
  "Chat with Gemini, Claude, GPT, Llama, Mistral, Nemotron and more in one AI workspace. 30 models are free to use; one credit balance covers the rest.";
export const SITE_IMAGE = { url: "/images/mainbanner2.png", width: 1200, height: 630, alt: "Genyxo - different AI models, one place to work" };
/** Interface languages (the page language is chosen in the browser). */
export const SITE_LANGUAGES = ["en", "uk", "de", "es", "fr"] as const;

/** Public pages for the sitemap; everything else is private or a redirect. */
export const PUBLIC_PAGES: { path: string; priority: number; changeFrequency: "daily" | "weekly" | "monthly" | "yearly" }[] = [
  { path: "/", priority: 1, changeFrequency: "weekly" },
  { path: "/chat", priority: .9, changeFrequency: "weekly" },
  { path: "/policies/faq", priority: .6, changeFrequency: "monthly" },
  { path: "/policies/privacy-policy", priority: .3, changeFrequency: "yearly" },
  { path: "/policies/terms-of-service", priority: .3, changeFrequency: "yearly" },
  { path: "/policies/refund-policy", priority: .3, changeFrequency: "yearly" },
  { path: "/policies/policies", priority: .3, changeFrequency: "yearly" },
];

/** Paths search engines should not crawl: accounts, admin, APIs, private chats. */
export const PRIVATE_PATHS = ["/api/", "/auth/", "/admin", "/dashboard", "/profile", "/notifications", "/support", "/library", "/scheduled", "/maps", "/plugins", "/c/", "/share/", "/sign-in"];
