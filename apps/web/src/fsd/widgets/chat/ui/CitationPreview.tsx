"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./CitationPreview.module.css";

export type CitedSource = { title: string; url: string; snippet?: string; n?: number };

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/**
 * The card a citation opens on hover or keyboard focus, like Perplexity and
 * Claude: the site, the page title and the passage it came from. It stays
 * open while the pointer moves onto it and closes on Escape.
 */
export function CitationPreview({ scope, sources }: { scope: HTMLElement | null; sources: CitedSource[] }) {
  const [shown, setShown] = useState<{ link: HTMLAnchorElement; source: CitedSource } | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number; above: boolean } | null>(null);

  useEffect(() => {
    if (!scope) return;
    let openTimer = 0;
    let closeTimer = 0;
    const sourceFor = (link: HTMLAnchorElement) =>
      sources.find((source) => source.url === link.href) || { title: "", url: link.href };
    const open = (link: HTMLAnchorElement, delay: number) => {
      window.clearTimeout(closeTimer);
      window.clearTimeout(openTimer);
      openTimer = window.setTimeout(() => setShown({ link, source: sourceFor(link) }), delay);
    };
    const close = (delay: number) => {
      window.clearTimeout(openTimer);
      closeTimer = window.setTimeout(() => setShown(null), delay);
    };
    const citeOf = (target: EventTarget | null) => (target as Element | null)?.closest?.("a.gx-cite") as HTMLAnchorElement | null;
    const over = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const link = citeOf(event.target);
      if (link) open(link, 260);
    };
    const out = (event: PointerEvent) => {
      if (citeOf(event.target) && !card.current?.contains(event.relatedTarget as Node)) close(160);
    };
    const focus = (event: FocusEvent) => {
      const link = citeOf(event.target);
      if (link) open(link, 0);
    };
    const blur = (event: FocusEvent) => {
      if (citeOf(event.target)) close(0);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(0);
    };
    const hide = () => close(0);
    scope.addEventListener("pointerover", over);
    scope.addEventListener("pointerout", out);
    scope.addEventListener("focusin", focus);
    scope.addEventListener("focusout", blur);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", hide, true);
    return () => {
      window.clearTimeout(openTimer);
      window.clearTimeout(closeTimer);
      scope.removeEventListener("pointerover", over);
      scope.removeEventListener("pointerout", out);
      scope.removeEventListener("focusin", focus);
      scope.removeEventListener("focusout", blur);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", hide, true);
    };
  }, [scope, sources]);

  // Below the citation, or above it when there is no room; always inside the window.
  useLayoutEffect(() => {
    if (!shown || !card.current) return setPosition(null);
    const anchor = shown.link.getBoundingClientRect();
    const box = card.current.getBoundingClientRect();
    const above = anchor.bottom + 8 + box.height > window.innerHeight - 8 && anchor.top - 8 - box.height > 8;
    setPosition({
      top: above ? anchor.top - 8 - box.height : anchor.bottom + 8,
      left: Math.min(Math.max(8, anchor.left + anchor.width / 2 - box.width / 2), window.innerWidth - box.width - 8),
      above,
    });
  }, [shown]);

  useEffect(() => {
    if (!shown) return;
    shown.link.setAttribute("aria-describedby", "gx-citation-preview");
    return () => shown.link.removeAttribute("aria-describedby");
  }, [shown]);

  if (!shown) return null;
  const { source } = shown;
  const host = hostOf(source.url);
  return createPortal(
    <div
      ref={card}
      id="gx-citation-preview"
      role="tooltip"
      className={styles.card}
      data-above={position?.above || undefined}
      style={position ? { top: position.top, left: position.left } : { visibility: "hidden", top: 0, left: 0 }}
      onPointerLeave={() => setShown(null)}
    >
      <div className={styles.site}>
        <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`} width={16} height={16} alt="" referrerPolicy="no-referrer" />
        <span>{host}</span>
        {source.n ? <span className={styles.number}>{source.n}</span> : null}
      </div>
      {source.title && <strong className={styles.title}>{source.title}</strong>}
      {source.snippet && <p className={styles.snippet}>{source.snippet}</p>}
    </div>,
    document.body,
  );
}
