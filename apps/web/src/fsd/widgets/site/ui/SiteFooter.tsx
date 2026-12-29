"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLanguage } from "@/shared/i18n";
import { SafeImage } from "@/shared/ui/SafeImage";
import { useSitePath } from "../model/use-site-path";
import { LanguageSelect } from "./LanguageSelect";
import styles from "./site.module.css";

const GROUPS = [
  {
    key: "explore",
    title: "landing.footer_explore",
    links: [
      { href: "/chat", label: "nav.chat" },
      { href: "/models", label: "site.models" },
      { href: "/pricing", label: "site.pricing" },
      { href: "/download", label: "site.download" },
      { href: "/changelog", label: "site.changelog" },
    ],
  },
  {
    key: "help",
    title: "landing.footer_help",
    links: [
      { href: "/support", label: "nav.help_center" },
      { href: "/policies/faq", label: "landing.footer_faq" },
      { href: "mailto:info@genyxo.com", text: "info@genyxo.com" },
      { href: "https://t.me/gmblessed", text: "Telegram" },
    ],
  },
  {
    key: "legal",
    title: "landing.footer_legal",
    links: [
      { href: "/policies/privacy-policy", label: "landing.footer_privacy" },
      { href: "/policies/terms-of-service", label: "landing.footer_terms" },
      { href: "/policies/refund-policy", label: "landing.footer_refunds" },
    ],
  },
] as const;

type FooterLink = (typeof GROUPS)[number]["links"][number];

function FooterAnchor({ link }: { link: FooterLink }) {
  const { t } = useLanguage();
  const { href } = useSitePath();
  if ("text" in link)
    return (
      <a href={link.href} rel={link.href.startsWith("https") ? "noopener noreferrer" : undefined}>
        {link.text}
      </a>
    );
  return <Link href={href(link.href)}>{t(link.label)}</Link>;
}

function HomeFooterView() {
  const { t } = useLanguage();
  const [compact, setCompact] = useState(false);
  const [expanded, setExpanded] = useState<readonly string[]>([]);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 799px)");
    const sync = () => setCompact(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  const toggle = (key: string) =>
    setExpanded((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );

  return (
    <footer className="footer gx-footer">
      <div className="gx-footer-top">
        <div className="gx-footer-identity">
          <a className="gx-footer-brand" href="#home" aria-label={t("site.home_link", "Genyxo home")}>
            <SafeImage src="/images/logo.svg" width="42" height="42" alt="" />
            <strong>Genyxo</strong>
          </a>
          <p>{t("landing.footer_description")}</p>
          <LanguageSelect className="gx-footer-language" />
        </div>
        <nav className="gx-footer-nav" aria-label={t("landing.footer_explore")}>
          {GROUPS.map((group) => {
            const open = !compact || expanded.includes(group.key);
            return (
              <section className="gx-footer-column" key={group.key}>
                <h3>
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={`footer-${group.key}`}
                    tabIndex={compact ? 0 : -1}
                    onClick={() => compact && toggle(group.key)}
                  >
                    {t(group.title)}
                    <svg viewBox="0 0 20 20" aria-hidden="true">
                      <path d="m5 7.5 5 5 5-5" />
                    </svg>
                  </button>
                </h3>
                <div className="gx-footer-links" id={`footer-${group.key}`} hidden={!open}>
                  {group.links.map((link) => (
                    <FooterAnchor key={link.href} link={link} />
                  ))}
                </div>
              </section>
            );
          })}
        </nav>
      </div>
      <div className="gx-footer-bottom">
        <span>© {new Date().getFullYear()} Genyxo</span>
        <a href="#home">
          {t("landing.back_to_top")}
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M10 16V4m0 0L5 9m5-5 5 5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </a>
      </div>
      <div className="gx-footer-wordmark" aria-hidden="true">
        Genyxo
      </div>
    </footer>
  );
}

export function SiteFooter({ home = false }: { home?: boolean }) {
  const { t } = useLanguage();
  if (home) return <HomeFooterView />;
  return (
    <footer className={styles.footer}>
      <div className={styles.footerTop}>
        <div className={styles.footerIdentity}>
          <p className={styles.footerBrand}>Genyxo</p>
          <p>{t("landing.footer_description")}</p>
          <LanguageSelect className={styles.language} />
        </div>
        <nav className={styles.footerNav} aria-label={t("landing.footer_explore")}>
          {GROUPS.map((group) => (
            <section key={group.key}>
              <h2>{t(group.title)}</h2>
              <ul>
                {group.links.map((link) => (
                  <li key={link.href}>
                    <FooterAnchor link={link} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>
      </div>
      <p className={styles.copyright}>© {new Date().getFullYear()} Genyxo</p>
    </footer>
  );
}
