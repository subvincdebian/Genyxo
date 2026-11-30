import type { Metadata } from "next";
import { HomePage } from "@/pages/home";
import "@/shared/styles/style.css";
import "@/shared/styles/home-premium.css";
import "@/shared/styles/genyxo-icons.css";
import "@/shared/styles/genyxo-orb.css";
import "@/shared/styles/home-workspace-demo.css";
import "@/shared/styles/home-sections.css";
import "lenis/dist/lenis.css";
import { RouteScope } from "@/shared/ui/route-scope";

import { DeferredStylesheet } from "@/shared/ui/deferred-stylesheet";
export const metadata: Metadata = {
  keywords: "AI chat, AI models, AI credits, Genyxo",
  openGraph: {
    type: "website",
    title: "Genyxo — Different AI models. One place to work.",
    description:
      "Choose an AI model for your next task in one chat with one credit balance.",
    url: "https://genyxo.com/",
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
    title: "Genyxo — Different AI models. One place to work.",
    description:
      "Choose an AI model for your next task in one chat with one credit balance.",
    images: ["https://genyxo.com/images/mainbanner2.png"],
  },
  title: "Genyxo — Different AI models. One place to work.",
  description:
    "Choose an AI model for your next task in one chat with one credit balance.",
  robots: { index: true, follow: true },
  alternates: { canonical: "https://genyxo.com/" },
};
export default function Page() {
  return (
    <RouteScope name="home">
      {/* Touch screens, low-core or low-memory devices get the lite visual tier
          (home-premium.css): static light instead of live blur, no backdrop
          blur, softer shadows. Set before first paint, so nothing flips. */}
      <script dangerouslySetInnerHTML={{ __html: "(function(){var n=navigator,m=window.matchMedia;if(m('(pointer:coarse)').matches||m('(max-width:850px)').matches||(n.hardwareConcurrency||8)<=4||(n.deviceMemory||8)<=4)document.documentElement.classList.add('gx-lite')})()" }} />
      <DeferredStylesheet href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" idle />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: "Genyxo",
        url: "https://genyxo.com/",
        description: "Different AI models. One place to work.",
      }) }} />
      <HomePage />
    </RouteScope>
  );
}
