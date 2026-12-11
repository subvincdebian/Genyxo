import type { Metadata } from "next";
import { RefundPolicyPage } from "@/pages/refund-policy";
import "@/shared/styles/policies.css";
import "@/shared/styles/profile.css";
import "@/shared/styles/style.css";
import { RouteScope } from "@/shared/ui/route-scope";
import { DeferredStylesheet } from "@/shared/ui/deferred-stylesheet";

const description =
  "When you can get a refund for Genyxo credits, how to request it and how refunds for cryptocurrency and card payments are paid.";

export const metadata: Metadata = {
  title: "Refund Policy - Genyxo",
  description,
  openGraph: {
    type: "website",
    title: "Refund Policy - Genyxo",
    description,
    url: "https://genyxo.com/policies/refund-policy",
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
    title: "Refund Policy - Genyxo",
    description,
    images: ["https://genyxo.com/images/mainbanner2.png"],
  },
  robots: { index: true, follow: true },
  alternates: { canonical: "https://genyxo.com/policies/refund-policy" },
};

export default function Page() {
  return (
    <RouteScope name="policies">
      <DeferredStylesheet href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" />
      <RefundPolicyPage />
    </RouteScope>
  );
}
