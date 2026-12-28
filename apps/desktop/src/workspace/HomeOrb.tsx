import { playOrbFilm } from "@/shared/lib/orb-film";
import { useEffect, useRef, useState } from "react";
import logo from "../../../web/public/images/logo.svg";
import film from "../../../web/public/images/orb-film.webp";
import { createOrbRenderer } from "../parity/orb-renderer";
import { stillness } from "./sphere";

export function HomeOrb() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const pixels = Math.round(
      element.clientWidth * Math.min(window.devicePixelRatio, 2),
    );
    const show = () => setLive(true);
    const renderer =
      createOrbRenderer(
        element,
        pixels,
        false,
        { state: "idle", level: 0 },
        show,
      ) ?? playOrbFilm(element, film, pixels, show);
    if (!renderer) return;
    let seen = false;
    const sync = () =>
      renderer.setRunning(
        seen && !document.hidden && document.hasFocus() && !stillness(),
      );
    const sight = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      sync();
    });
    sight.observe(element);
    const motion = new MutationObserver(sync);
    motion.observe(document.documentElement, {
      attributeFilter: ["data-motion"],
    });
    const calls = new AbortController();
    const { signal } = calls;
    document.addEventListener("visibilitychange", sync, { signal });
    window.addEventListener("focus", sync, { signal });
    window.addEventListener("blur", sync, { signal });
    window
      .matchMedia("(prefers-reduced-motion: reduce)")
      .addEventListener("change", sync, { signal });
    return () => {
      calls.abort();
      sight.disconnect();
      motion.disconnect();
      renderer.dispose();
      setTimeout(() => {
        if (!element.isConnected)
          element
            .getContext("webgl")
            ?.getExtension("WEBGL_lose_context")
            ?.loseContext();
      });
    };
  }, []);
  return (
    <div className="gx-home-orb" data-live={live} aria-hidden="true">
      <canvas ref={canvas} />
      <img src={logo} alt="" />
    </div>
  );
}
