import { SITE_DESCRIPTION, SITE_LANGUAGES, SITE_NAME, SITE_URL } from "@/shared/config/site";
import { freeChatModels, freeImageModels } from "@/widgets/home/model/compare-script";

/**
 * schema.org graph for the home page: who publishes the site, the site
 * itself, and the web app with its free tier. Every claim here is visible on
 * the page (model names, free models, languages).
 */
export function homeStructuredData() {
  const organization = `${SITE_URL}/#organization`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": organization,
        name: SITE_NAME,
        url: `${SITE_URL}/`,
        logo: {
          "@type": "ImageObject",
          url: `${SITE_URL}/images/icon-512.png`,
          width: 512,
          height: 512,
        },
        email: "info@genyxo.com",
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: SITE_NAME,
        url: `${SITE_URL}/`,
        description: SITE_DESCRIPTION,
        publisher: { "@id": organization },
        inLanguage: [...SITE_LANGUAGES],
      },
      {
        "@type": "WebApplication",
        "@id": `${SITE_URL}/#app`,
        name: `${SITE_NAME} AI workspace`,
        url: `${SITE_URL}/chat`,
        applicationCategory: "BusinessApplication",
        applicationSubCategory: "AI chat",
        operatingSystem: "Web browser",
        browserRequirements: "Requires JavaScript",
        description: SITE_DESCRIPTION,
        publisher: { "@id": organization },
        inLanguage: [...SITE_LANGUAGES],
        offers: {
          "@type": "Offer",
          name: "Free models",
          price: "0",
          priceCurrency: "USD",
          description: `${freeChatModels.length} chat models and ${freeImageModels.length} image models at 0 credits per message.`,
        },
        featureList: [
          "Choose between Gemini, Claude, GPT, Llama, Mistral, Nemotron, Qwen and more in one chat",
          `${freeChatModels.length + freeImageModels.length} free AI models`,
          "Voice conversations",
          "Image generation",
          "Plugins such as Gmail with confirmation before any action",
          "One credit balance across models",
        ],
      },
    ],
  };
}
