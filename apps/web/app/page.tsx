import { HomeRoute, homeMetadata } from "@/pages/home";
import "@/shared/styles/style.css";
import "@/shared/styles/home-premium.css";
import "@/shared/styles/genyxo-icons.css";
import "@/shared/styles/genyxo-orb.css";
import "@/shared/styles/home-workspace-demo.css";
import "@/shared/styles/home-sections.css";
import "@/shared/styles/home-packs.css";
import "@/shared/styles/home-nav.css";
import "lenis/dist/lenis.css";

export const metadata = homeMetadata();

export default function Page() {
  return <HomeRoute />;
}
