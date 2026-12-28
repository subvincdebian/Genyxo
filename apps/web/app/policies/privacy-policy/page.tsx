import type { Metadata } from "next";
import { PrivacyPolicyPage } from "@/pages/privacy-policy";
import { SITE_IMAGE, SITE_NAME, SITE_URL } from "@/shared/config/site";
import "@/shared/styles/policies.css";
import "@/shared/styles/profile.css";
import "@/shared/styles/style.css";
import { RouteScope } from "@/shared/ui/route-scope";
import { DeferredStylesheet } from "@/shared/ui/deferred-stylesheet";

const PAGE_URL = `${SITE_URL}/policies/privacy-policy`;
const DESCRIPTION =
  "Read the Genyxo Privacy Policy to understand how we collect, use, protect, and store your personal data and AI workspace interactions.";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: DESCRIPTION,
  openGraph: {
    type: "website",
    title: `Privacy Policy — ${SITE_NAME}`,
    description: DESCRIPTION,
    url: PAGE_URL,
    siteName: SITE_NAME,
    images: [SITE_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    site: "@genyxo",
    creator: "@genyxo",
    title: `Privacy Policy — ${SITE_NAME}`,
    description: DESCRIPTION,
    images: [SITE_IMAGE.url],
  },
  robots: { index: true, follow: true },
  alternates: { canonical: PAGE_URL },
};

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      "@id": `${PAGE_URL}#webpage`,
      url: PAGE_URL,
      name: `Privacy Policy — ${SITE_NAME}`,
      description: DESCRIPTION,
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: SITE_NAME, item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Policies", item: `${SITE_URL}/policies/policies` },
        { "@type": "ListItem", position: 3, name: "Privacy Policy", item: PAGE_URL },
      ],
    },
  ],
};

export default function Page() {
  return (
    <RouteScope name="policies">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }}
      />
      <DeferredStylesheet href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" />
      <PrivacyPolicyPage />
    </RouteScope>
  );
}
