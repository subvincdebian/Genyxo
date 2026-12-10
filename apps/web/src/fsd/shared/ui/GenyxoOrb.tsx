"use client";
import { SafeImage } from "@/shared/ui/SafeImage";
import { useEffect, useRef, type CSSProperties } from "react";
import { createOrbRenderer, type OrbInput, type OrbState } from "./orb-renderer";

export type { OrbState };

type Bridge = { update(input: OrbInput): void; setRunning(running: boolean): void; dispose(): void };

/** Runs the renderer in a worker on an OffscreenCanvas, or on the page where that is unavailable. */
function startOrb(canvas: HTMLCanvasElement, pixels: number, reduced: boolean, input: OrbInput, onReady: () => void): Bridge | null {
  if ("transferControlToOffscreen" in canvas && typeof Worker !== "undefined") {
    try {
      const offscreen = canvas.transferControlToOffscreen();
      const worker = new Worker(new URL("./orb.worker.ts", import.meta.url));
      worker.onmessage = ({ data }) => { if (data === "ready") onReady(); else worker.terminate(); };
      worker.postMessage({ type: "init", canvas: offscreen, pixels, reduced, input }, [offscreen]);
      return {
        update: next => worker.postMessage({ type: "update", input: next }),
        setRunning: running => worker.postMessage({ type: "running", running }),
        dispose: () => { worker.postMessage({ type: "dispose" }); setTimeout(() => worker.terminate(), 1000); },
      };
    } catch { return null; }
  }
  return createOrbRenderer(canvas, pixels, reduced, input, onReady);
}

/**
 * Genyxo's orb: a WebGL glass sphere with a living interior, over the layered
 * CSS orb that shows until the shader is ready, and stays where WebGL would
 * run without a GPU. Rendering starts once the orb is on screen and the
 * browser is idle, off the main thread where supported. `level` (0..1) lets
 * audio drive its glow; it pauses off screen and holds one frame under
 * reduced motion.
 */
export function GenyxoOrb({ size = 76, state = "idle", level = 0, logo = true, className = "" }: { size?: number; state?: OrbState; level?: number; logo?: boolean; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const root = useRef<HTMLSpanElement>(null);
  const bridge = useRef<Bridge | null>(null);
  const live = useRef<OrbInput>({ state, level });
  useEffect(() => { live.current = { state, level }; bridge.current?.update(live.current); }, [state, level]);

  useEffect(() => {
    const element = canvas.current;
    const host = root.current;
    if (!element || !host) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pixels = Math.round(size * Math.min(window.devicePixelRatio || 1, 2));
    let visible = false, idle = 0, started = false;
    const running = () => visible && !document.hidden;
    const sync = () => bridge.current?.setRunning(running());
    // A canvas can hand its control to a worker only once, so start once,
    // after the first sighting and an idle moment; React's dev double-run of
    // effects cancels the pending start before it happens.
    const start = () => {
      idle = 0;
      if (started) return;
      started = true;
      bridge.current = startOrb(element, pixels, reduced, live.current, () => host.classList.add("is-gl"));
      sync();
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !started && !idle) idle = typeof requestIdleCallback === "function" ? requestIdleCallback(start, { timeout: 1500 }) : window.setTimeout(start, 200);
      sync();
    });
    observer.observe(element);
    document.addEventListener("visibilitychange", sync);
    return () => {
      if (idle && typeof cancelIdleCallback === "function") cancelIdleCallback(idle);
      else if (idle) clearTimeout(idle);
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      bridge.current?.dispose();
      bridge.current = null;
      host.classList.remove("is-gl");
    };
  }, [size]);

  return <span ref={root} className={`gx-orb ${className}`} data-state={state} style={{ "--gx-orb-size": `${size}px`, "--gx-orb-level": Math.min(1, Math.max(0, level)).toFixed(3) } as CSSProperties} aria-hidden="true">
    <span className="gx-orb-aura" />
    <span className="gx-orb-body">
      <span className="gx-orb-field gx-orb-field-1" />
      <span className="gx-orb-field gx-orb-field-2" />
      <span className="gx-orb-field gx-orb-field-3" />
      <span className="gx-orb-field gx-orb-field-4" />
      <span className="gx-orb-sheen" />
    </span>
    <canvas key={size} ref={canvas} className="gx-orb-canvas" width={size} height={size} />
    {logo && <SafeImage className="gx-orb-logo" src="/images/logo.svg" alt="" width={Math.round(size * 0.34)} height={Math.round(size * 0.34)} />}
  </span>;
}
