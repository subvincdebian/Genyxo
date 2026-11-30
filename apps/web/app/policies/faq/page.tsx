import type { Metadata } from "next";
import { FaqPage } from "@/pages/faq";
import { faqStructuredData } from "@/widgets/faq";
import "@/shared/styles/policies.css";
import "@/shared/styles/profile.css";
import "@/shared/styles/style.css";
import { RouteScope } from "@/shared/ui/route-scope";

import { DeferredStylesheet } from "@/shared/ui/deferred-stylesheet";
export const metadata: Metadata = {
  openGraph: {
    type: "website",
    title: "Frequently Asked Questions - Genyxo",
    description:
      "Find answers to common questions about Genyxo, our AI models, credit system, billing, and privacy policies.",
    url: "https://genyxo.com/policies/faq",
    siteName: "Genyxo",
    images: [
      {
        url: "https://genyxo.com/images/mainbanner2.png",
        width: 1200,
        height: 630,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    site: "@genyxo",
    creator: "@genyxo_ai",
    title: "Frequently Asked Questions - Genyxo",
    description:
      "Find answers to common questions about Genyxo, our AI models, credit system, billing, and privacy policies.",
    images: ["https://genyxo.com/images/mainbanner2.png"],
  },
  title: "Frequently Asked Questions - Genyxo",
  description:
    "Find answers to common questions about Genyxo, our AI models, credit system, billing, and privacy policies.",
  robots: { index: true, follow: true },
  alternates: { canonical: "https://genyxo.com/policies/faq" },
};
export default function Page() {
  return (
    <RouteScope name="policies">
      <DeferredStylesheet href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqStructuredData()).replace(/</g, "\\u003c") }} />
      <FaqPage />
    </RouteScope>
  );
}
