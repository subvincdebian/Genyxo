import { HomeRoute, homeMetadata } from "@/pages/home";
import { pageLanguage, type LanguageParams } from "@/shared/lib/page-language";
import "@/shared/styles/style.css";
import "@/shared/styles/home-premium.css";
import "@/shared/styles/genyxo-icons.css";
import "@/shared/styles/genyxo-orb.css";
import "@/shared/styles/home-workspace-demo.css";
import "@/shared/styles/home-sections.css";
import "@/shared/styles/home-packs.css";
import "@/shared/styles/home-nav.css";
import "lenis/dist/lenis.css";

export async function generateMetadata({ params }: { params: LanguageParams }) {
  return homeMetadata(await pageLanguage(params));
}

export default async function Page({ params }: { params: LanguageParams }) {
  return <HomeRoute language={await pageLanguage(params)} />;
}
