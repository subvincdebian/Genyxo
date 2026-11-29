"use client";
import { useEffect } from "react";

// Loads a non-critical stylesheet (e.g. an icon font) without blocking the
// first paint. `idle` waits until the browser is idle, for styles that only
// appear after interaction.
export function DeferredStylesheet({ href, idle = false }: { href: string; idle?: boolean }) {
  useEffect(() => {
    if (document.querySelector(`link[rel="stylesheet"][href="${href}"]`)) return;
    let link: HTMLLinkElement | null = null;
    const load = () => {
      link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      document.head.append(link);
    };
    if (!idle) { load(); return; }
    const schedule = window.requestIdleCallback ?? ((callback: () => void) => window.setTimeout(callback, 1200));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = schedule(load, { timeout: 2500 });
    return () => cancel(id);
  }, [href, idle]);
  return null;
}
