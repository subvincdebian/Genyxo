"use client";
import { usePlatformActions } from "@/shared/lib/use-platform-actions";
import { useLocalizedMetadata } from "@/shared/i18n";
import { HomeScrollExperience } from "../model/home-scroll-experience";
import {
  HomeToastContainer,
  HomeNavbar,
  HomeMobileMenu,
  HomeMenuOverlay,
  HomeHome,
  HomeProducts,
  HomeCompare,
  HomeFunnel,
  HomeFreeModels,
  HomeAbout,
  HomeFooter,
  HomeLangModal,
  HomeFaqWindow,
  HomeAiModelModal,
  HomeCategoryModal,
} from "@/widgets/home";
export function HomePage() {
  useLocalizedMetadata("landing.meta_title", "landing.meta_description");
  const { dispatch, ready } = usePlatformActions();
  return (
    <div className="gx-home">
      <HomeScrollExperience />
      <HomeFunnel />
      <HomeToastContainer dispatch={dispatch} ready={ready} />
      <HomeNavbar dispatch={dispatch} ready={ready} />
      <HomeMobileMenu dispatch={dispatch} ready={ready} />
      <HomeMenuOverlay dispatch={dispatch} ready={ready} />
      <HomeHome dispatch={dispatch} ready={ready} />
      <HomeCompare />
      <HomeFreeModels />
      <HomeProducts dispatch={dispatch} ready={ready} />
      <HomeAbout dispatch={dispatch} ready={ready} />
      <HomeFooter dispatch={dispatch} ready={ready} />
      <HomeLangModal dispatch={dispatch} ready={ready} />
      <HomeFaqWindow dispatch={dispatch} ready={ready} />
      <HomeAiModelModal dispatch={dispatch} ready={ready} />
      <HomeCategoryModal dispatch={dispatch} ready={ready} />
    </div>
  );
}
