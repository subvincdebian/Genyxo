import type { Metadata } from "next";
import { TermsOfServicePage } from "@/pages/terms-of-service";
import { SITE_IMAGE, SITE_NAME, SITE_URL } from "@/shared/config/site";
import "@/shared/styles/policies.css";
import "@/shared/styles/profile.css";
import "@/shared/styles/style.css";
import { RouteScope } from "@/shared/ui/route-scope";
import { DeferredStylesheet } from "@/shared/ui/deferred-stylesheet";

const PAGE_URL = `${SITE_URL}/policies/terms-of-service`;
const DESCRIPTION =
  "Learn more about our Terms of Service, including user responsibilities, content guidelines, and support policies for Genyxo AI workspace.";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: DESCRIPTION,
  openGraph: {
    type: "website",
    title: `Terms of Service — ${SITE_NAME}`,
    description: DESCRIPTION,
    url: PAGE_URL,
    siteName: SITE_NAME,
    images: [SITE_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    site: "@genyxo",
    creator: "@genyxo",
    title: `Terms of Service — ${SITE_NAME}`,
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
      name: `Terms of Service — ${SITE_NAME}`,
      description: DESCRIPTION,
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: SITE_NAME, item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Policies", item: `${SITE_URL}/policies/policies` },
        { "@type": "ListItem", position: 3, name: "Terms of Service", item: PAGE_URL },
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
      <TermsOfServicePage />
    </RouteScope>
  );
}
