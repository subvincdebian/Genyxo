"use client";
import { useEffect, useRef, useState } from "react";
import styles from "./AnimatedNumber.module.css";

function motionOff() {
  const setting = document.documentElement.dataset.gxMotion;
  return setting === "on" || (setting !== "off" && matchMedia("(prefers-reduced-motion: reduce)").matches);
}

/**
 * A number whose digits roll like a counter. By default it counts up from 0
 * once, when it first appears. With `animateChanges` it also rolls from the
 * old value to each new one; `countIn={false}` shows the first value at once.
 */
export function AnimatedNumber({
  value,
  locale,
  currency,
  countIn = true,
  animateChanges = false,
  maximumFractionDigits = 2,
}: {
  value: number;
  locale: string;
  currency?: string;
  countIn?: boolean;
  animateChanges?: boolean;
  maximumFractionDigits?: number;
}) {
  const [shown, setShown] = useState(countIn ? 0 : value);
  const [moving, setMoving] = useState(false);
  const current = useRef(shown);
  const played = useRef(!countIn);
  useEffect(() => {
    if (!Number.isFinite(value)) return;
    if (played.current && !animateChanges) {
      // Later values simply replace the number.
      current.current = value;
      queueMicrotask(() => setShown(value));
      return;
    }
    const from = current.current;
    if (from === value) {
      played.current = true;
      return;
    }
    if (motionOff()) {
      played.current = true;
      current.current = value;
      queueMicrotask(() => setShown(value));
      return;
    }
    // A change between two values is quicker than the first count-in.
    const duration = played.current ? 560 : 760;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      // A frame's timestamp can precede `start`; never run the roll backwards.
      const p = Math.min(1, Math.max(0, (now - start) / duration));
      const next = from + (value - from) * (1 - Math.pow(1 - p, 4));
      current.current = p < 1 ? next : value;
      setShown(current.current);
      setMoving(p < 1);
      if (p < 1) frame = requestAnimationFrame(tick);
      else played.current = true;
    };
    frame = requestAnimationFrame(tick);
    // An interrupted roll continues from where it stopped on the next run.
    return () => cancelAnimationFrame(frame);
  }, [value, animateChanges]);
  const formatter = new Intl.NumberFormat(
    locale,
    currency ? { style: "currency", currency } : { maximumFractionDigits },
  );
  const text = formatter.format(shown);
  const glyphs = Array.from(text);
  return (
    <span className={styles.number} role="img" aria-label={formatter.format(value)}>
      <span aria-hidden="true">
        {glyphs.map((digit, index) => (
          // Keyed from the right, so cents stay put while the dollars grow.
          <span className={styles.slot} key={glyphs.length - index}>
            <span
              className={/\d/.test(digit) && moving ? styles.rolling : undefined}
              key={digit}
            >
              {digit}
            </span>
          </span>
        ))}
      </span>
    </span>
  );
}
