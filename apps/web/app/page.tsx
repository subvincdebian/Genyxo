import type { Metadata } from "next";
import { headers } from "next/headers";
import { HomePage, homeStructuredData } from "@/pages/home";
import { SITE_DESCRIPTION, SITE_IMAGE, SITE_NAME, SITE_TITLE } from "@/shared/config/site";
import "@/shared/styles/style.css";
import "@/shared/styles/home-premium.css";
import "@/shared/styles/genyxo-icons.css";
import "@/shared/styles/genyxo-orb.css";
import "@/shared/styles/home-workspace-demo.css";
import "@/shared/styles/home-sections.css";
import "lenis/dist/lenis.css";
import { RouteScope } from "@/shared/ui/route-scope";

import { DeferredStylesheet } from "@/shared/ui/deferred-stylesheet";
// Title and description target what people search for: free AI chat, and
// Gemini / Claude / GPT / other models in one place.
export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  description: SITE_DESCRIPTION,
  keywords: ["AI chat", "free AI chat", "all AI models in one place", "Gemini", "Claude", "GPT", "Llama", "Mistral", "Nemotron", "Qwen", "AI image generator", "AI voice chat", "Genyxo"],
  alternates: { canonical: "/" },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 } },
  openGraph: { type: "website", url: "/", siteName: SITE_NAME, title: SITE_TITLE, description: SITE_DESCRIPTION, images: [SITE_IMAGE] },
  twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION, images: [SITE_IMAGE.url] },
};
export default async function Page() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <RouteScope name="home">
      {/* Touch screens, low-core or low-memory devices get the lite visual tier
          (home-premium.css): static light instead of live blur, no backdrop
          blur, softer shadows. Set before first paint, so nothing flips. */}
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: "(function(){var n=navigator,m=window.matchMedia;if(m('(pointer:coarse)').matches||m('(max-width:850px)').matches||(n.hardwareConcurrency||8)<=4||(n.deviceMemory||8)<=4)document.documentElement.classList.add('gx-lite')})()" }} />
      <DeferredStylesheet href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" idle />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeStructuredData()).replace(/</g, "\\u003c") }} />
      <HomePage />
    </RouteScope>
  );
}
