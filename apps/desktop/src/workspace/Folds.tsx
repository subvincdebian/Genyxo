import { useEffect, useRef } from "react";

const CELL = 8;
const SCALE = 150;
const STEP = 0.42;
const FRAME_MS = 1000 / 60;
const POINTER_REACH = 150;

const field = (
  x: number,
  y: number,
  time: number,
  flow: number,
  phase: number,
) => {
  const side = Math.sqrt(x * x + 0.05);
  const u = side + 0.55 * Math.sin(y * 1.25 + time * 0.31);
  const v = y + 0.6 * Math.sin(side * 1.4 - time * 0.23);
  const folds =
    Math.sin(u * 1.55 + time * 0.17) +
    Math.sin(v * 1.35 - time * 0.13) +
    0.6 * Math.sin((u + v) * 1.05 + time * 0.11);
  const drift =
    0.75 * Math.sin(x * 0.9 + y * 0.55 + time * 0.09) +
    0.45 * Math.sin(x * 1.7 - y * 0.8 - time * 0.07);
  const rings = Math.sin(Math.hypot(x, y) * 2.6 - phase);
  return folds + drift + flow * 0.42 * rings;
};

const still = () => {
  const choice = document.documentElement.dataset.motion;
  if (choice === "reduced") return true;
  return (
    choice !== "full" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
};

export function Folds({ active }: { active: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const activeNow = useRef(active);
  useEffect(() => {
    activeNow.current = active;
  }, [active]);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    let width = 0;
    let height = 0;
    let columns = 0;
    let rows = 0;
    let values = new Float32Array(0);
    let frame = 0;
    let last = 0;
    let time = 40;
    let flow = 0;
    let phase = 0;
    const pointer = { x: 0, y: 0, toX: 0, toY: 0, press: 0, to: 0 };

    const draw = () => {
      const centerX = width / 2;
      const centerY = height / 2;
      for (let row = 0; row < rows; row += 1)
        for (let column = 0; column < columns; column += 1) {
          const x = column * CELL;
          const y = row * CELL;
          const near =
            ((x - pointer.x) ** 2 + (y - pointer.y) ** 2) / POINTER_REACH ** 2;
          values[row * columns + column] =
            field(
              (x - centerX) / SCALE,
              (y - centerY) / SCALE,
              time,
              flow,
              phase,
            ) +
            (near < 6 ? pointer.press * Math.exp(-near) : 0);
        }
      const fine = new Path2D();
      const strong = new Path2D();
      for (let row = 0; row < rows - 1; row += 1)
        for (let column = 0; column < columns - 1; column += 1) {
          const at = row * columns + column;
          const a = values[at] ?? 0;
          const b = values[at + 1] ?? 0;
          const c = values[at + columns + 1] ?? 0;
          const d = values[at + columns] ?? 0;
          const first = Math.ceil(Math.min(a, b, c, d) / STEP);
          const final = Math.floor(Math.max(a, b, c, d) / STEP);
          const x = column * CELL;
          const y = row * CELL;
          for (let index = first; index <= final; index += 1) {
            const level = index * STEP;
            const path = index % 4 === 0 ? strong : fine;
            let points = 0;
            const mark = (pointX: number, pointY: number) => {
              if (points % 2 === 0) path.moveTo(pointX, pointY);
              else path.lineTo(pointX, pointY);
              points += 1;
            };
            if (a < level !== b < level)
              mark(x + (CELL * (level - a)) / (b - a), y);
            if (b < level !== c < level)
              mark(x + CELL, y + (CELL * (level - b)) / (c - b));
            if (d < level !== c < level)
              mark(x + (CELL * (level - d)) / (c - d), y + CELL);
            if (a < level !== d < level)
              mark(x, y + (CELL * (level - a)) / (d - a));
          }
        }
      context.clearRect(0, 0, width, height);
      context.strokeStyle = getComputedStyle(element).color;
      context.lineWidth = 1;
      context.lineCap = "round";
      context.globalAlpha = 0.13;
      context.stroke(fine);
      context.globalAlpha = 0.3;
      context.stroke(strong);
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const elapsed = now - last;
      if (elapsed < FRAME_MS - 2) return;
      last = now;
      const seconds = Math.min(elapsed, 50) / 1000;
      const follow = 1 - Math.exp(-seconds * 7);
      const settle = 1 - Math.exp(-seconds * 2.5);
      flow += ((activeNow.current ? 1 : 0) - flow) * settle;
      time += seconds;
      phase += seconds * 1.1;
      pointer.x += (pointer.toX - pointer.x) * follow;
      pointer.y += (pointer.toY - pointer.y) * follow;
      pointer.press += (pointer.to - pointer.press) * settle;
      draw();
    };

    const run = () => {
      cancelAnimationFrame(frame);
      if (still()) {
        pointer.press = 0;
        draw();
        return;
      }
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const resize = new ResizeObserver(() => {
      const ratio = Math.min(window.devicePixelRatio, 2);
      width = element.clientWidth;
      height = element.clientHeight;
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      columns = Math.ceil(width / CELL) + 1;
      rows = Math.ceil(height / CELL) + 1;
      values = new Float32Array(columns * rows);
      draw();
    });
    resize.observe(element);

    const move = (event: PointerEvent) => {
      const box = element.getBoundingClientRect();
      pointer.toX = event.clientX - box.left;
      pointer.toY = event.clientY - box.top;
      if (pointer.press < 0.02) {
        pointer.x = pointer.toX;
        pointer.y = pointer.toY;
      }
      pointer.to = 0.9;
    };
    const leave = () => {
      pointer.to = 0;
    };
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const theme = window.matchMedia("(prefers-color-scheme: light)");
    const root = new MutationObserver(run);
    root.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-motion", "data-theme"],
    });
    window.addEventListener("pointermove", move);
    document.documentElement.addEventListener("pointerleave", leave);
    motion.addEventListener("change", run);
    theme.addEventListener("change", run);
    run();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      root.disconnect();
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      motion.removeEventListener("change", run);
      theme.removeEventListener("change", run);
    };
  }, []);

  return <canvas ref={canvas} className="gx-folds" aria-hidden="true" />;
}
