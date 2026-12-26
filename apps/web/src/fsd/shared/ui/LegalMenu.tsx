"use client";

import { useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useLanguage } from "@/shared/i18n";
import { useHydrated } from "@/shared/lib/use-hydrated";

const documents = [
  ["policies", "Review"],
  ["privacy-policy", "Privacy Policy"],
  ["terms-of-service", "Terms of Service"],
  ["refund-policy", "Refund Policy"],
  ["faq", "FAQ"],
];

export function LegalMenu() {
  const hydrated = useHydrated();
  const { t } = useLanguage();
  const pathname = usePathname();
  const panel = useRef<HTMLDialogElement>(null);
  const [sections, setSections] = useState<{ id: string; label: string }[]>([]);
  const [open, setOpen] = useState(false);

  function showMenu() {
    // Build the outline from the current document, including the refund page
    // which shares a navbar with the terms page.
    const headings = document.querySelectorAll(".privacy-layout section[id]");
    setSections(Array.from(headings, (section) => ({
      id: section.id,
      label: section.querySelector("h1, h2")?.textContent?.trim() || "",
    })).filter((section) => section.label));
    panel.current?.showModal();
    setOpen(true);
  }

  return (
    <div className="burger">
      <button type="button" id="toggleMobileMenu" disabled={!hydrated}
        aria-controls="mobileSidebar" aria-haspopup="dialog" aria-expanded={open}
        aria-label={t("nav.open_menu", "Open navigation menu")} onClick={showMenu}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" strokeWidth="2" />
        </svg>
      </button>
      <dialog ref={panel} id="mobileSidebar" aria-label={t("nav.navigation", "Main navigation")}
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.clientX > event.currentTarget.getBoundingClientRect().right ||
              (event.target as Element).closest("a")) panel.current?.close();
        }}>
        <header>
          <strong>Genyxo</strong>
          <button type="button" aria-label={t("nav.close_menu", "Close menu")}
            onClick={() => panel.current?.close()}>×</button>
        </header>
        {documents.map(([slug, label]) => {
          const href = "/policies/" + slug;
          return <a key={slug} href={href} aria-current={pathname === href ? "page" : undefined}>{label}</a>;
        })}
        {sections.length > 0 && <nav>
          {sections.map(({ id, label }) => <a key={id} href={"#" + id}>{label}</a>)}
        </nav>}
      </dialog>
    </div>
  );
}
