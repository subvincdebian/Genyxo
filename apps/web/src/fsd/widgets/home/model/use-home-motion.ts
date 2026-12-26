"use client";
import { useEffect, type RefObject } from "react";

type Particle = { x: number; y: number; born: number; glyph: string; drift: number };
export function useHomeMotion(root: RefObject<HTMLElement | null>, canvasRef: RefObject<HTMLCanvasElement | null>) {
  useEffect(() => {
    const element = root.current, canvas = canvasRef.current;
    if (!element || !canvas) return;
    const hero: HTMLElement = element;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const page = hero.closest<HTMLElement>(".gx-home")!;
    const nav = page.querySelector<HTMLElement>(".navbar .nav-links")!;
    const bubble = nav.querySelector<HTMLElement>(".gx-nav-bubble")!;
    const navLinks = [...nav.querySelectorAll<HTMLAnchorElement>("a")];
    const navbar = nav.closest<HTMLElement>(".navbar") ?? page;
    const moveBubble = () => {
      const link = nav.querySelector<HTMLElement>(".active") ?? navLinks[0];
      bubble.style.width = link.offsetWidth + "px";
      bubble.style.transform = "translateX(" + link.offsetLeft + "px)";
      navbar.style.setProperty("--links-width", nav.offsetWidth + "px");
    };
    const navSize = new ResizeObserver(moveBubble);
    navSize.observe(nav);
    navLinks.forEach(link => navSize.observe(link));
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const fine = matchMedia("(pointer: fine)");
    let particles: Particle[] = [], paint = 0, scrollFrame = 0, last = 0, onScreen = true;
    let width = 0, height = 0;
    const glyphs = ["_", ">", "/", "{", "}", "+", ";"];
    const clear = () => { cancelAnimationFrame(paint); paint = 0; particles = []; ctx.clearRect(0, 0, width, height); };
    const enabled = () => !reduced.matches && !document.hidden && onScreen;
    const sync = () => { hero.classList.toggle("gx-motion-still", !enabled()); if (!enabled()) clear(); updateScroll(); };
    // Avoid layout reads between changes of the active link. Section
    // offsets are measured on resize, and the navbar morph variable lives on the
    // navbar itself so a scroll frame restyles only the navbar.
    let sections = { about: Infinity, products: Infinity, compare: Infinity, footer: Infinity };
    let lastProgress = -1, lastCompact: boolean | null = null, lastHref = "";
    const measureSections = () => {
      const top = (id: string) => { const el = page.querySelector<HTMLElement>(id); return el ? el.getBoundingClientRect().top + window.scrollY : Infinity; };
      sections = { about: top("#about"), products: top("#products"), compare: top("#compare"), footer: top(".gx-footer") };
    };
    function updateScroll() {
      scrollFrame = 0;
      const y = window.scrollY;
      const fraction = Math.max(0, Math.min(1, (y - 28) / 150));
      const smooth = fraction * fraction * (3 - 2 * fraction);
      const progress = reduced.matches ? Number(y > 96) : Math.round(smooth * 1000) / 1000;
      if (progress !== lastProgress) {
        lastProgress = progress;
        navbar.style.setProperty("--nav-progress", String(progress));
        navbar.toggleAttribute("data-condensed", progress === 1);
        navbar.toggleAttribute("data-hide-brand", progress >= .225);
      }
      const compact = progress > 0;
      if (compact !== lastCompact) { lastCompact = compact; page.classList.toggle("gx-nav-compact", compact); }
      const center = y + 46;
      const surface = center >= sections.footer ? "footer"
        : center >= sections.about ? "light"
        : center >= sections.products ? "packs"
        : center >= sections.compare ? "dark"
        : y > innerHeight * .67 ? "demo" : "hero";
      if (navbar.dataset.surface !== surface) navbar.dataset.surface = surface;
      const edge = innerHeight * .35;
      const activeHref = y >= sections.about - edge ? "#about" : y >= sections.products - edge ? "#products" : "#home";
      if (activeHref === lastHref) return;
      lastHref = activeHref;
      for (const link of navLinks) {
        const active = link.getAttribute("href") === activeHref;
        link.classList.toggle("active", active);
        if (active) link.setAttribute("aria-current", "location"); else link.removeAttribute("aria-current");
      }
      moveBubble();
      if (!reduced.matches && nav.offsetWidth) {
        bubble.animate([{ scale: "1" }, { scale: "1.08 0.97", offset: .38 }, { scale: "1" }], {
          duration: 320, easing: "ease-out",
        });
      }
    }
    const scroll = () => { if (!scrollFrame) scrollFrame = requestAnimationFrame(updateScroll); };
    const resize = () => { measureSections(); const r = hero.getBoundingClientRect(); width = r.width; height = Math.min(r.height, innerHeight * 1.4); const dpr = Math.min(devicePixelRatio, 1.5); canvas.width = width * dpr; canvas.height = height * dpr; canvas.style.height = `${height}px`; ctx.setTransform(dpr,0,0,dpr,0,0); updateScroll(); };
    const draw = (now: number) => {
      paint = 0; ctx.clearRect(0, 0, width, height);
      if (!enabled()) return;
      particles = particles.filter(p => now - p.born < 1050);
      ctx.font = "13px ui-monospace, Consolas, monospace";
      for (const p of particles) { const age = (now - p.born) / 1050; ctx.fillStyle = `rgba(232,255,246,${Math.min(age * 7, 1) * (1-age) * .62})`; ctx.fillText(p.glyph, p.x + p.drift * age * 12, p.y - age * 10); }
      if (particles.length) paint = requestAnimationFrame(draw);
    };
    const pointer = (e: PointerEvent) => {
      if (!enabled() || !fine.matches || e.pointerType === "touch" || (e.target as HTMLElement).closest("a,button,input,nav")) return;
      const now = performance.now(); if (now-last < 55) return; last = now;
      const r = hero.getBoundingClientRect(), x=e.clientX-r.left, y=e.clientY-r.top;
      if (y > height-30) return;
      const protectedAreas = [...hero.querySelectorAll(".gx-hero-copy h1,.gx-hero-copy p,.gx-hero-copy a,.gx-hero-copy button,.gx-workspace-frame")].map(el=>el.getBoundingClientRect());
      for (let col=0;col<2;col++) {
        const px=Math.round((x-16-col*18)/16)*16, py=Math.round((y+col*12)/16)*16;
        if (protectedAreas.some(area=>px+r.left>area.left-14&&px+r.left<area.right+14&&py+r.top>area.top-14&&py+r.top<area.bottom+14)) continue;
        particles.push({x:px,y:py,born:now-col*90,glyph:glyphs[Math.floor(Math.random()*glyphs.length)],drift:Math.random()-.5});
      }
      particles=particles.slice(-48); if (!paint) paint=requestAnimationFrame(draw);
    };
    const observer = new IntersectionObserver(entries => { onScreen=entries[0].isIntersecting; sync(); }); observer.observe(hero);
    const size = new ResizeObserver(resize); size.observe(hero);
    hero.addEventListener("pointermove",pointer,{passive:true}); window.addEventListener("scroll",scroll,{passive:true}); window.addEventListener("resize",resize); document.addEventListener("visibilitychange",sync); reduced.addEventListener("change",sync);
    // Sections move when products load or the scene resizes.
    const sectionSize = new ResizeObserver(() => { measureSections(); updateScroll(); }); sectionSize.observe(page);
    window.addEventListener("load", measureSections);
    resize(); sync();
    return () => { navSize.disconnect(); clear(); cancelAnimationFrame(scrollFrame); observer.disconnect(); size.disconnect(); hero.removeEventListener("pointermove",pointer); window.removeEventListener("scroll",scroll); window.removeEventListener("resize",resize); document.removeEventListener("visibilitychange",sync); reduced.removeEventListener("change",sync); page.classList.remove("gx-nav-compact"); navbar.style.removeProperty("--nav-progress"); navbar.style.removeProperty("--links-width"); delete navbar.dataset.surface; navbar.removeAttribute("data-condensed"); navbar.removeAttribute("data-hide-brand"); window.removeEventListener("load", measureSections); sectionSize.disconnect(); };
  }, [root, canvasRef]);
}
