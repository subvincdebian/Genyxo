"use client";

import { usePathname } from "next/navigation";
import { localizedPath, splitLocale } from "@/shared/config/site";
import { useLanguage } from "@/shared/i18n";

export function useSitePath() {
  const pathname = usePathname() ?? "/";
  const { lang } = useLanguage();
  const { path } = splitLocale(pathname);
  return {
    pathname,
    path,
    href: (target: string) => localizedPath(lang, target),
  };
}
