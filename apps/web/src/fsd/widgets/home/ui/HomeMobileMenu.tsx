"use client";
import { useEffect, useRef } from "react";
import { useFocusTrap } from "@/shared/lib/use-focus-trap";
import { usePlatformStore } from "@/shared/model/platform-store";
import type { SyntheticEvent } from "react";
import { useLanguage } from "@/shared/i18n";

export function HomeMobileMenu({}: {
  dispatch: (name: string, event: SyntheticEvent<Element>) => unknown;
  ready: boolean;
}) {
  const open = usePlatformStore((s) => s.mobileMenuOpen);
  const setOpen = usePlatformStore((s) => s.setMobileMenuOpen);
  const panel = useRef<HTMLDivElement>(null);
  useFocusTrap(panel, open, () => setOpen(false));
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 901px)");
    const close = () => setOpen(false);
    desktop.addEventListener("change", close);
    return () => {
      desktop.removeEventListener("change", close);
      close();
    };
  }, [setOpen]);
  const { t } = useLanguage();
  return (
    <div ref={panel} inert={!open} className={open ? "mobile-menu active" : "mobile-menu"} id="mobileMenu" role="dialog" aria-modal="true" aria-label={t("nav.navigation", "Main navigation")}>
      <button className="gx-menu-close" id="closeMobileMenu" onClick={() => setOpen(false)} type="button" aria-label={t("nav.close_menu", "Close menu")}>×</button>
      {"\n        "}
      <ul>
        {"\n            "}
        <li>
          <a onClick={() => setOpen(false)} href="#home">
            {t("nav.home")}
          </a>
        </li>
        {"\n            "}
        <li>
          <a onClick={() => setOpen(false)} href="#products">
            {t("nav.products")}
          </a>
        </li>
        {"\n            "}
        <li>
          <a onClick={() => setOpen(false)} href="/chat">
            {t("nav.chat")}
          </a>
        </li>
        {"\n            "}
        <li>
          <a onClick={() => setOpen(false)} href="#about" aria-label="About Us">
            {t("nav.about")}
          </a>
        </li>
        {"\n        "}
      </ul>
      {"\n    "}
    </div>
  );
}
