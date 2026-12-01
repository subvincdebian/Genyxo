"use client";

import { useEffect } from "react";

// GSAP, ScrollTrigger and Lenis load in their own chunk once the page is idle,
// so they never compete with the first paint or the first scroll. The hero
// intro is pure CSS (home-premium.css) and plays without them.
type Engine = {
  Lenis: typeof import("lenis").default;
  gsap: typeof import("gsap").gsap;
  ScrollTrigger: typeof import("gsap/ScrollTrigger").ScrollTrigger;
};
const loadEngine = (): Promise<Engine> => Promise.all([import("lenis"), import("gsap"), import("gsap/ScrollTrigger")])
  .then(([lenis, core, trigger]) => {
    core.gsap.registerPlugin(trigger.ScrollTrigger);
    return { Lenis: lenis.default, gsap: core.gsap, ScrollTrigger: trigger.ScrollTrigger };
  });

export function HomeScrollExperience() {
  useEffect(() => {
    let disposed = false, teardown: (() => void) | void = undefined;
    const begin = () => void loadEngine().then(engine => { if (!disposed) teardown = run(engine); });
    const idle = "requestIdleCallback" in window;
    const id = idle ? window.requestIdleCallback(begin, { timeout: 900 }) : window.setTimeout(begin, 250);
    return () => {
      disposed = true;
      if (idle) window.cancelIdleCallback(id); else window.clearTimeout(id);
      teardown?.();
    };
  }, []);

  return null;
}

function run({ Lenis, gsap, ScrollTrigger }: Engine) {
  {
    const root = document.querySelector<HTMLElement>(".gx-home");
    if (!root) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    // Phones and portrait tablets get the stacked preview with tappable chapters.
    const narrow = window.matchMedia("(max-width: 900px)");
    let cleanupExperience = () => {};

    const setup = () => {
      cleanupExperience();
      if (reduced.matches) {
        root.classList.remove("gx-scroll-ready");
        return;
      }

      const desktop = !narrow.matches;
      const lenis = desktop ? new Lenis({
        duration: 1.15,
        smoothWheel: true,
        anchors: true,
        prevent: node => Boolean(node.closest(".modal-overlay,.menu-overlay,.demo-modal-overlay,[data-lenis-prevent]")),
      }) : null;
      const ticker = (time: number) => lenis?.raf(time * 1000);
      if (lenis) {
        lenis.on("scroll", ScrollTrigger.update);
        gsap.ticker.add(ticker);
        gsap.ticker.lagSmoothing(0);
      }

      // Reveals replay in both directions. The footer is the exception: at the
      // bottom of a wide window its upper part scrolls out of view and the page
      // cannot scroll further, so undoing it on leave hid it for good.
      const REVEAL = "play reverse play reverse";
      const FOOTER_REVEAL = "play none none reverse";
      const context = gsap.context(() => {
        const fadeUp = (selector: string, y = 40, stagger = 0, toggleActions = REVEAL) => {
          const nodes = gsap.utils.toArray<HTMLElement>(selector);
          if (!nodes.length) return;
          gsap.fromTo(nodes, { y, opacity: 0 }, {
            y: 0, opacity: 1, duration: 1, stagger, ease: "power3.out",
            scrollTrigger: { trigger: nodes[0], start: "top 85%", toggleActions },
          });
        };

        gsap.fromTo(".gx-scene-heading .gx-eyebrow", { x: -52, opacity: 0 }, {
          x: 0, opacity: 1, duration: 1.05, ease: "power3.out",
          scrollTrigger: { trigger: ".gx-scene-heading", start: "top 85%", toggleActions: REVEAL },
        });
        gsap.fromTo(".gx-scene-heading .gx-scroll-cue", { x: 52, opacity: 0 }, {
          x: 0, opacity: 1, duration: 1.05, ease: "power3.out",
          scrollTrigger: { trigger: ".gx-scene-heading", start: "top 85%", toggleActions: REVEAL },
        });
        fadeUp(".gx-product-statement .gx-eyebrow", 25);
        fadeUp(".gx-statement-detail", 30);
        gsap.fromTo(".gx-product-statement h2", { y: 65, scale: .94, opacity: 0 }, {
          y: 0, scale: 1, opacity: 1, duration: 1.3, ease: "power3.out",
          scrollTrigger: { trigger: ".gx-product-statement", start: "top 85%", toggleActions: REVEAL },
        });
        fadeUp(".products .section-title", 40);
        fadeUp(".products .search-container", 30);
        gsap.fromTo(".gx-about-intro .gx-eyebrow, .gx-about-intro h2, .gx-about-intro p, .gx-about-link", { x: desktop ? -55 : 0, y: desktop ? 0 : 35, opacity: 0 }, {
          x: 0, y: 0, opacity: 1, duration: 1.05, stagger: .11, ease: "power3.out",
          scrollTrigger: { trigger: ".gx-about-intro", start: "top 85%", toggleActions: REVEAL },
        });
        gsap.fromTo(".gx-about-step", { x: desktop ? 55 : 0, y: desktop ? 0 : 35, opacity: 0 }, {
          x: 0, y: 0, opacity: 1, duration: 1.05, stagger: .13, ease: "power3.out",
          scrollTrigger: { trigger: ".gx-about-flow", start: "top 85%", toggleActions: REVEAL },
        });
        fadeUp(".gx-footer-identity, .gx-footer-nav", 35, .1, FOOTER_REVEAL);
        fadeUp(".gx-footer-bottom", 24, 0, FOOTER_REVEAL);
        gsap.fromTo(".gx-footer-wordmark", { y: 50, opacity: 0 }, {
          y: 0, opacity: 1, duration: 1.2, ease: "power3.out",
          scrollTrigger: { trigger: ".gx-footer-bottom", start: "top 95%", toggleActions: FOOTER_REVEAL },
        });

        if (desktop) {
          const workspace = root.querySelector<HTMLElement>(".gx-workspace-scene")!;
          const sticky = root.querySelector<HTMLElement>(".gx-workspace-sticky")!;
          const stage = root.querySelector<HTMLElement>(".gx-scene-stage")!;
          const frame = root.querySelector<HTMLElement>(".gx-workspace-frame")!;
          const card = root.querySelector<HTMLElement>(".gx-story-one")!;
          const chapterScale = () => Math.min(.94, (stage.clientWidth - card.offsetWidth - 28) / frame.offsetWidth);
          const shift = () => (stage.clientWidth - frame.offsetWidth * chapterScale()) / 2;
          // Tell the live preview which chapter is on screen; it stages a scene for each.
          const chapters = ["model", "composer", "voice", "plugins"];
          let chapter = "none";
          const announce = () => {
            const time = scene.time(), labels = scene.labels;
            const next = chapters.find(name => time >= labels[`${name}In`] && time < labels[`${name}Out`]) ?? "none";
            if (next === chapter) return;
            chapter = next;
            frame.dispatchEvent(new CustomEvent("gxdemo:step", { detail: next }));
          };
          const scene = gsap.timeline({
            onUpdate: announce,
            scrollTrigger: {
              trigger: workspace, start: "top 85%",
              end: () => workspace.getBoundingClientRect().top + window.scrollY + workspace.offsetHeight
                - sticky.offsetHeight - parseFloat(getComputedStyle(sticky).top) - 180,
              scrub: .7, invalidateOnRefresh: true,
            },
          });
          // side 1: frame slides right and the card enters from the left; -1 mirrors it.
          const story = (card: string, side: 1 | -1, name: string, hold: number) => scene
            .to(".gx-workspace-frame", { scale: chapterScale, x: () => side * shift(), y: -32, duration: .8, ease: "power2.inOut" })
            .fromTo(card, { x: -48 * side, opacity: 0 }, { x: 0, opacity: 1, duration: .4, ease: "power3.out" }, "<+.25")
            .addLabel(`${name}In`, "<")
            .to(card, { opacity: 1, duration: hold })
            .addLabel(`${name}Out`)
            .to(card, { x: -42 * side, opacity: 0, duration: .3, ease: "power2.in" });
          scene.fromTo(".gx-workspace-frame", { scale: .78, y: 110, x: 0 }, {
            scale: 1.04, y: 0, x: 0, duration: .8, ease: "power2.out",
          })
            .to(".gx-scene-heading", { autoAlpha: 0, y: -16, duration: .35, ease: "power2.in" }, .3);
          story(".gx-story-one", 1, "model", .7);
          story(".gx-story-two", -1, "composer", .8);
          story(".gx-story-three", 1, "voice", 1);
          story(".gx-story-four", -1, "plugins", 1.1);
          scene.to(".gx-workspace-frame", { scale: 1.14, x: 0, y: -20, duration: .85, ease: "power2.inOut" });
        } else {
          gsap.fromTo(".gx-workspace-frame", { scale: .94, y: 35 }, {
            scale: 1, y: 0, duration: 1, ease: "power3.out",
            scrollTrigger: { trigger: ".gx-workspace-frame", start: "top 85%", toggleActions: REVEAL },
          });
          for (const card of [".gx-story-one", ".gx-story-two", ".gx-story-three", ".gx-story-four"]) fadeUp(card, 32);
        }
      }, root);

      const grid = root.querySelector<HTMLElement>("#productsGrid");
      let cardsTween: gsap.core.Tween | null = null;
      const animateCards = () => {
        if (!grid) return;
        const cards = [...grid.querySelectorAll<HTMLElement>(".product-card")];
        if (!cards.length || cards.every(card => card.dataset.gxRevealed === "true")) return;
        cardsTween?.scrollTrigger?.kill();
        cardsTween?.revert();
        cards.forEach(card => { card.dataset.gxRevealed = "true"; });
        cardsTween = gsap.fromTo(cards, { y: 65, rotationX: desktop ? 7 : 0, scale: .97, opacity: 0 }, {
          y: 0, rotationX: 0, scale: 1, opacity: 1, duration: 1.05, stagger: .13, ease: "power3.out",
          scrollTrigger: { trigger: grid, start: "top 85%", toggleActions: REVEAL },
        });
        ScrollTrigger.refresh();
      };
      const cardsObserver = grid ? new MutationObserver(animateCards) : null;
      if (grid && cardsObserver) cardsObserver.observe(grid, { childList: true });
      animateCards();

      // Trigger positions go stale whenever anything changes the page height
      // (products, the signed-in state, lazy sections), so watch the whole page.
      let refreshFrame = 0;
      const refresh = () => {
        if (refreshFrame) return;
        refreshFrame = requestAnimationFrame(() => { refreshFrame = 0; ScrollTrigger.refresh(); });
      };
      window.addEventListener("load", refresh);
      let lastHeight = root.offsetHeight;
      const resizeObserver = new ResizeObserver(() => {
        if (root.offsetHeight === lastHeight) return;
        lastHeight = root.offsetHeight;
        refresh();
      });
      resizeObserver.observe(root);
      root.classList.add("gx-scroll-ready");
      requestAnimationFrame(refresh);

      cleanupExperience = () => {
        root.classList.remove("gx-scroll-ready");
        cardsObserver?.disconnect();
        cardsTween?.scrollTrigger?.kill();
        cardsTween?.revert();
        grid?.querySelectorAll<HTMLElement>(".product-card").forEach(card => {
          delete card.dataset.gxRevealed;
        });
        resizeObserver.disconnect();
        cancelAnimationFrame(refreshFrame);
        window.removeEventListener("load", refresh);
        context.revert();
        if (lenis) {
          lenis.off("scroll", ScrollTrigger.update);
          gsap.ticker.remove(ticker);
          lenis.destroy();
        }
      };
    };

    setup();
    reduced.addEventListener("change", setup);
    narrow.addEventListener("change", setup);
    return () => {
      reduced.removeEventListener("change", setup);
      narrow.removeEventListener("change", setup);
      cleanupExperience();
    };
  }
}
