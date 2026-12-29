"use client";

import Link from "next/link";
import { useLanguage } from "@/shared/i18n";
import { useSitePath } from "../model/use-site-path";
import styles from "./document.module.css";

const TABS = [
  { href: "/policies/policies", label: "site.policies" },
  { href: "/policies/privacy-policy", label: "landing.footer_privacy" },
  { href: "/policies/terms-of-service", label: "landing.footer_terms" },
  { href: "/policies/refund-policy", label: "landing.footer_refunds" },
  { href: "/policies/faq", label: "landing.footer_faq" },
] as const;

export function PolicyTabs() {
  const { t, lang } = useLanguage();
  const { path, href } = useSitePath();
  return (
    <nav className={styles.tabs} aria-label={t("site.policies", "Policies")} lang={lang}>
      {TABS.map((tab) => (
        <Link key={tab.href} href={href(tab.href)} aria-current={path === tab.href ? "page" : undefined}>
          {t(tab.label)}
        </Link>
      ))}
    </nav>
  );
}
