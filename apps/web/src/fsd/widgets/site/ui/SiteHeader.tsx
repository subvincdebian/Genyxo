"use client";

import { useState } from "react";
import Link from "next/link";
import { AvatarNavbar, useSessionProfile } from "@/entities/session";
import { useLanguage } from "@/shared/i18n";
import { GenyxoIcon } from "@/shared/ui/genyxo-icons";
import { SafeImage } from "@/shared/ui/SafeImage";
import { useSitePath } from "../model/use-site-path";
import { NavGlass } from "./NavGlass";
import { SiteMenu } from "./SiteMenu";
import styles from "./site.module.css";

const HOME_LINKS = [
  { href: "#home", label: "nav.home" },
  { href: "/models", label: "site.models" },
  { href: "#products", label: "nav.products" },
  { href: "/chat", label: "nav.chat" },
  { href: "#about", label: "nav.about" },
] as const;
const PAGE_LINKS = [
  { href: "/models", label: "site.models" },
  { href: "/pricing", label: "site.pricing" },
  { href: "/download", label: "site.download" },
  { href: "/chat", label: "nav.chat" },
] as const;

export function SiteHeader({ home = false }: { home?: boolean }) {
  const { t } = useLanguage();
  const { path, pathname, href } = useSitePath();
  const profile = useSessionProfile();
  const [open, setOpen] = useState(false);
  const signIn = profile
    ? null
    : `/sign-in?next=${encodeURIComponent(home ? "/chat" : pathname)}`;

  const burger = (
    <button
      type="button"
      id="burger"
      className={home ? "burger" : `${styles.iconButton} ${styles.burger}`}
      aria-label={t("nav.open_menu", "Open navigation menu")}
      aria-haspopup="dialog"
      aria-controls="mobileMenu"
      aria-expanded={open}
      onClick={() => setOpen(true)}
    >
      {home ? (
        <>
          <span />
          <span />
          <span />
        </>
      ) : (
        <GenyxoIcon name="menu" size={22} />
      )}
    </button>
  );
  const account = signIn ? (
    <a id="loginBtn" className={home ? "login-btn gx-sign-in" : styles.signIn} href={signIn}
      onClick={(event) => {
        const { pathname, search, hash } = window.location;
        event.currentTarget.href = search || hash ? "/sign-in?next=" + encodeURIComponent(pathname + search + hash) : signIn;
      }}>
      {t("nav.sign_in", "Sign in")}
    </a>
  ) : (
    <AvatarNavbar />
  );
  const menu = <SiteMenu open={open} signIn={signIn} onClose={() => setOpen(false)} />;

  if (home)
    return (
      <header>
        <nav className="navbar" aria-label={t("nav.navigation", "Main navigation")}>
          <NavGlass />
          <div className="nav-container">
            {burger}
            <div className="left-side">
              <a className="nav-logo" href="#home" aria-label={t("site.home_link", "Genyxo home")}>
                <SafeImage src="/images/logo.svg" width="40" height="40" fetchPriority="high" className="logo-icon" alt="" />
                <span>Genyxo</span>
              </a>
            </div>
            <div className="right-side">
              <div className="nav-links">
                <SafeImage className="gx-nav-brain" src="/images/logo.svg" width="34" height="34" alt="" aria-hidden="true" />
                <span className="gx-nav-bubble" aria-hidden="true" />
                {HOME_LINKS.map((link) => (
                  <a key={link.href} href={href(link.href)} className={link.href === "#home" ? "nav-link active" : "nav-link"}>
                    {t(link.label)}
                  </a>
                ))}
              </div>
              {account}
            </div>
          </div>
        </nav>
        {menu}
      </header>
    );

  return (
    <header className={styles.header}>
      <nav className={styles.bar} aria-label={t("nav.navigation", "Main navigation")}>
        {burger}
        <Link className={styles.brand} href={href("/")} aria-label={t("site.home_link", "Genyxo home")}>
          <SafeImage src="/images/logo.svg" width="28" height="28" alt="" />
          <span>Genyxo</span>
        </Link>
        <div className={styles.links}>
          {PAGE_LINKS.map((link) => (
            <Link key={link.href} href={href(link.href)} aria-current={path === link.href ? "page" : undefined}>
              {t(link.label)}
            </Link>
          ))}
        </div>
        <div className={styles.account}>{account}</div>
      </nav>
      {menu}
    </header>
  );
}
