"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useLanguage } from "@/shared/i18n";
import { GenyxoIcon } from "@/shared/ui/genyxo-icons";
import { useSitePath } from "../model/use-site-path";
import { LanguageSelect } from "./LanguageSelect";
import styles from "./site.module.css";

const LINKS = [
  { path: "/", label: "nav.home" },
  { path: "/models", label: "site.models" },
  { path: "/pricing", label: "site.pricing" },
  { path: "/download", label: "site.download" },
  { path: "/changelog", label: "site.changelog" },
  { path: "/policies/faq", label: "landing.footer_faq" },
  { path: "/chat", label: "nav.chat" },
] as const;

export function SiteMenu({
  open,
  signIn,
  onClose,
}: {
  open: boolean;
  signIn: string | null;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const { path, href } = useSitePath();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      id="mobileMenu"
      className={styles.menu}
      aria-label={t("nav.navigation", "Main navigation")}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      data-lenis-prevent=""
    >
      <div className={styles.menuBody}>
        <button
          type="button"
          id="closeMobileMenu"
          className={styles.iconButton}
          aria-label={t("nav.close_menu", "Close menu")}
          onClick={onClose}
        >
          <GenyxoIcon name="close" size={20} />
        </button>
        <ul className={styles.menuLinks}>
          {LINKS.map((link) => (
            <li key={link.path}>
              <Link
                href={href(link.path)}
                aria-current={path === link.path ? "page" : undefined}
                onClick={onClose}
              >
                {t(link.label)}
              </Link>
            </li>
          ))}
        </ul>
        <LanguageSelect className={styles.language} />
        {signIn && (
          <a className={styles.primary} href={signIn}>
            {t("nav.sign_in", "Sign in")}
          </a>
        )}
      </div>
    </dialog>
  );
}
