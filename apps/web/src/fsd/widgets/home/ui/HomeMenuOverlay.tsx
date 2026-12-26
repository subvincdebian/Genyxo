"use client";
import { usePlatformStore } from "@/shared/model/platform-store";
import type { SyntheticEvent } from "react";

export function HomeMenuOverlay({ dispatch }: {
  dispatch: (name: string, event: SyntheticEvent<Element>) => unknown;
  ready: boolean;
}) {
  const open = usePlatformStore((s) => s.mobileMenuOpen);
  return <div onClick={(event) => dispatch("closeMobileMenu", event)} className={open ? "menu-overlay active" : "menu-overlay"} id="menuOverlay"></div>;
}
