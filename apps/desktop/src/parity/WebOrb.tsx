import { useEffect, useRef, useState } from "react";
import { createOrbRenderer } from "./orb-renderer";
import logo from "../../../web/public/images/logo.svg";
export function WebOrb({ reduce }: { reduce: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    root = useRef<HTMLDivElement>(null);
  const [gl, ready] = useState(false);
  useEffect(() => {
    const target = canvas.current,
      node = root.current;
    if (!target || !node) return;
    let active = true,
      displayed = true;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const renderer = createOrbRenderer(
      target,
      Math.round(112 * Math.min(window.devicePixelRatio || 1, 2)),
      reduce || motion.matches,
      { state: "idle", level: 0 },
      () => {
        if (active) ready(true);
      },
    );
    if (!renderer) return;
    const sync = () => renderer.setRunning(displayed && !document.hidden);
    const observe = new IntersectionObserver(([entry]) => {
      displayed = entry.isIntersecting;
      sync();
    });
    observe.observe(node);
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      active = false;
      observe.disconnect();
      document.removeEventListener("visibilitychange", sync);
      renderer.dispose();
    };
  }, [reduce]);
  return (
    <div
      aria-hidden="true"
      ref={root}
      className={gl ? "web-orb is-gl" : "web-orb"}
    >
      <canvas ref={canvas} />
      <img src={logo} alt="" />
    </div>
  );
}
