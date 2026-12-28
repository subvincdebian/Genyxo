import { playOrbFilm } from "@/shared/lib/orb-film";
import { useLayoutEffect, useRef, useState } from "react";
import logo from "../../../web/public/images/logo.svg";
import film from "../../../web/public/images/orb-film.webp";
import { createOrbRenderer } from "../parity/orb-renderer";
import { stillness } from "./sphere";

const SIZE = 224;
type Ball = {
  canvas: HTMLCanvasElement;
  ready: boolean;
  told: (() => void) | null;
  setRunning: (running: boolean) => void;
};
const spare: Ball[] = [];

function makeBall(): Ball {
  const ball: Ball = {
    canvas: document.createElement("canvas"),
    ready: false,
    told: null,
    setRunning: () => undefined,
  };
  const show = () => {
    ball.ready = true;
    ball.told?.();
  };
  const renderer =
    createOrbRenderer(
      ball.canvas,
      SIZE,
      false,
      { state: "idle", level: 0 },
      show,
    ) ?? playOrbFilm(ball.canvas, film, SIZE, show);
  if (renderer) ball.setRunning = renderer.setRunning;
  return ball;
}
function takeBall() {
  const ball = spare.pop();
  return ball && !ball.canvas.getContext("webgl")?.isContextLost()
    ? ball
    : makeBall();
}

export function HomeOrb() {
  const host = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);
  useLayoutEffect(() => {
    if (!host.current) return;
    const ball = takeBall();
    host.current.prepend(ball.canvas);
    setLive(ball.ready);
    ball.told = () => setLive(true);
    let seen = false;
    const sync = () =>
      ball.setRunning(
        seen && !document.hidden && document.hasFocus() && !stillness(),
      );
    const sight = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      sync();
    });
    sight.observe(host.current);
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
      ball.setRunning(false);
      ball.told = null;
      ball.canvas.remove();
      spare.push(ball);
    };
  }, []);
  return (
    <div ref={host} className="gx-home-orb" data-live={live} aria-hidden="true">
      <img src={logo} alt="" />
    </div>
  );
}
