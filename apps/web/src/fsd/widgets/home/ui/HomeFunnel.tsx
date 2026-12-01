"use client";
import { useEffect } from "react";
import { track } from "@/shared/lib/funnel";

// Landing-page funnel: the visit, sections seen, and which call to action was
// used. Chapters, the preview and the comparison report their own steps.

const CTAS: [selector: string, label: string][] = [
  [".gx-hero-copy a[href='/chat']", "hero_chat"],
  [".gx-hero-copy a[href='#products']", "hero_credits"],
  [".navbar a[href*='chat']", "nav_chat"],
  [".gx-window-open", "demo_window"],
  [".gxd-cta", "demo_try"],
  [".gxd-hint a", "demo_hint"],
  [".gx-cmp-outro a", "compare_chat"],
  [".gx-free-actions a", "free_chat"],
  [".buy-btn", "pack_buy"],
];
const SECTIONS: [selector: string, event: "compare_view" | "free_view" | "pricing_view"][] = [
  ["#compare", "compare_view"],
  ["#free", "free_view"],
  ["#products", "pricing_view"],
];

export function HomeFunnel() {
  useEffect(() => {
    track("landing_view");
    const page = document.querySelector<HTMLElement>(".gx-home");
    if (!page) return;
    const click = (event: MouseEvent) => {
      const target = event.target as Element | null;
      for (const [selector, label] of CTAS) if (target?.closest(selector)) { track("cta_click", label); return; }
    };
    page.addEventListener("click", click, { capture: true });
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const match = SECTIONS.find(([selector]) => entry.target.matches(selector));
        if (match) track(match[1]);
        observer.unobserve(entry.target);
      }
    }, { threshold: .35 });
    for (const [selector] of SECTIONS) { const element = page.querySelector(selector); if (element) observer.observe(element); }
    return () => { page.removeEventListener("click", click, { capture: true }); observer.disconnect(); };
  }, []);
  return null;
}
