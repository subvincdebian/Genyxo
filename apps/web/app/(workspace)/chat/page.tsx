import type { Metadata } from "next";
import { SITE_IMAGE, SITE_NAME, SITE_TWITTER_HANDLE, SITE_URL } from "@/shared/config/site";

const CHAT_TITLE = "AI Chat — Your AI workspace";
const CHAT_DESCRIPTION =
  "Choose a model and work in one AI chat with one credit balance.";

export const metadata: Metadata = {
  keywords: "AI chat, AI models, Genyxo workspace",
  openGraph: {
    type: "website",
    title: `${SITE_NAME} Chat — Your AI workspace`,
    description: CHAT_DESCRIPTION,
    url: `${SITE_URL}/chat`,
    siteName: SITE_NAME,
    images: [SITE_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    site: SITE_TWITTER_HANDLE,
    creator: SITE_TWITTER_HANDLE,
    title: `${SITE_NAME} Chat — Your AI workspace`,
    description: CHAT_DESCRIPTION,
    images: [SITE_IMAGE.url],
  },
  title: CHAT_TITLE,
  description: CHAT_DESCRIPTION,
  robots: { index: true, follow: true },
  alternates: { canonical: `${SITE_URL}/chat` },
};

const chatStructuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      "@id": `${SITE_URL}/chat#webpage`,
      url: `${SITE_URL}/chat`,
      name: `${SITE_NAME} AI Chat — Intelligent assistant`,
      description: CHAT_DESCRIPTION,
    },
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/images/icon-512.png`,
        width: 512,
        height: 512,
      },
      contactPoint: {
        "@type": "ContactPoint",
        email: "info@genyxo.com",
        contactType: "customer service",
      },
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: `${SITE_URL}/`,
      name: `${SITE_NAME} AI`,
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "BreadcrumbList",
      "@id": `${SITE_URL}/chat#breadcrumb`,
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: "Home",
          item: `${SITE_URL}/`,
        },
        {
          "@type": "ListItem",
          position: 2,
          name: "AI Chat",
          item: `${SITE_URL}/chat`,
        },
      ],
    },
  ],
};

export default function Page() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(chatStructuredData).replace(/</g, "\\u003c"),
      }}
    />
  );
}
