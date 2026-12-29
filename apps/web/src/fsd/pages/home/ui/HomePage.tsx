"use client";
import { useLocalizedMetadata } from "@/shared/i18n";
import { HomeScrollExperience } from "../model/home-scroll-experience";
import {
  HomeHome,
  HomeProducts,
  HomeCompare,
  HomeFunnel,
  HomeFreeModels,
  HomeAbout,
} from "@/widgets/home";
import { LanguageOffer, SiteFooter, SiteHeader } from "@/widgets/site";

export function HomePage() {
  useLocalizedMetadata("landing.meta_title", "landing.meta_description");
  return (
    <div className="gx-home">
      <HomeScrollExperience />
      <HomeFunnel />
      <SiteHeader home />
      <main id="content">
        <HomeHome />
        <HomeCompare />
        <HomeFreeModels />
        <HomeProducts />
        <HomeAbout />
      </main>
      <SiteFooter home />
      <LanguageOffer />
    </div>
  );
}
