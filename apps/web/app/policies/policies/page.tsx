import type { Metadata } from "next";
import { PoliciesPage } from "@/pages/policies";
import "@/shared/styles/policies.css";
import "@/shared/styles/profile.css";
import "@/shared/styles/style.css";
import { RouteScope } from "@/shared/ui/route-scope";

import { DeferredStylesheet } from "@/shared/ui/deferred-stylesheet";
export const metadata: Metadata = {
  openGraph: {
    type: "website",
    title: "Privacy Policy and Terms of Service - Genyxo",
    description: "Manage your account and subscriptions.",
    url: "https://genyxo.com/policies/policies",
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
    title: "Privacy Policy and Terms of Service - Genyxo",
    description: "Manage your Genyxo account settings and preferences.",
    images: ["https://genyxo.com/images/mainbanner2.png"],
  },
  title: "Privacy Policy and Terms of Service - Genyxo",
  description:
    "Manage your Genyxo account settings, security options, billing history, and affiliate dashboard in one place.",
  robots: { index: true, follow: true },
  alternates: { canonical: "https://genyxo.com/policies/policies" },
};
export default function Page() {
  return (
    <RouteScope name="policies">
      <DeferredStylesheet href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" />
      <PoliciesPage />
    </RouteScope>
  );
}
