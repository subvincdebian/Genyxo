import type { Metadata } from "next";
import { PoliciesPage } from "@/pages/policies";
import { SITE_IMAGE, SITE_NAME, SITE_URL } from "@/shared/config/site";
import "@/shared/styles/policies.css";
import "@/shared/styles/profile.css";
import "@/shared/styles/style.css";
import { RouteScope } from "@/shared/ui/route-scope";
import { DeferredStylesheet } from "@/shared/ui/deferred-stylesheet";

const PAGE_URL = `${SITE_URL}/policies/policies`;
const DESCRIPTION =
  "Review Genyxo legal policies, including our Privacy Policy, Terms of Service, data protection commitments, and acceptable use guidelines.";

export const metadata: Metadata = {
  title: "Policies & Legal Hub",
  description: DESCRIPTION,
  openGraph: {
    type: "website",
    title: `Policies & Legal Hub — ${SITE_NAME}`,
    description: DESCRIPTION,
    url: PAGE_URL,
    siteName: SITE_NAME,
    images: [SITE_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    site: "@genyxo",
    creator: "@genyxo",
    title: `Policies & Legal Hub — ${SITE_NAME}`,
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
      name: `Policies & Legal Hub — ${SITE_NAME}`,
      description: DESCRIPTION,
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: SITE_NAME, item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Policies", item: PAGE_URL },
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
      <PoliciesPage />
    </RouteScope>
  );
}
