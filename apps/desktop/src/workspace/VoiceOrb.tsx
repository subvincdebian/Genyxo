import { useEffect, useRef } from "react";
import { drawSphere, stillness, toTone, type Tone } from "./sphere";
import type { VoiceName, VoicePhase } from "./voice-call";

const tones: Readonly<Record<VoiceName, readonly [Tone, Tone, Tone]>> = {
  Kore: [toTone("#5fd6bd"), toTone("#146a86"), toTone("#e3fff4")],
  Sulafat: [toTone("#ff9d5c"), toTone("#b8324a"), toTone("#ffe9c4")],
  Puck: [toTone("#ffc83d"), toTone("#e8602c"), toTone("#fff7c9")],
  Charon: [toTone("#5b8def"), toTone("#1b2a6b"), toTone("#cfe2ff")],
  Aoede: [toTone("#8fd3ff"), toTone("#5b74e0"), toTone("#fbfdff")],
  Fenrir: [toTone("#ff6a55"), toTone("#7d1746"), toTone("#ffd6b8")],
  Leda: [toTone("#ff9fc4"), toTone("#9a4fd0"), toTone("#fff0f5")],
  Zephyr: [toTone("#a4e35f"), toTone("#12805c"), toTone("#f7ffd2")],
};

const moods: Readonly<
  Record<
    VoicePhase,
    Readonly<{
      think: number;
      talk: number;
      hear: number;
      dim: number;
      pace: number;
    }>
  >
> = {
  starting: { think: 0.4, talk: 0, hear: 0, dim: 0.6, pace: 0.7 },
  listening: { think: 0, talk: 0, hear: 0.35, dim: 1, pace: 0.42 },
  hearing: { think: 0, talk: 0, hear: 1, dim: 1, pace: 0.8 },
  thinking: { think: 1, talk: 0, hear: 0, dim: 0.96, pace: 1.7 },
  speaking: { think: 0, talk: 1, hear: 0, dim: 1, pace: 0.95 },
  waiting: { think: 0, talk: 0, hear: 0, dim: 0.5, pace: 0.2 },
};

export function Orb({
  voice,
  phase,
  meter,
}: {
  voice: VoiceName;
  phase: VoicePhase;
  meter?: () => number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const root = useRef<HTMLSpanElement>(null);
  const input = useRef({ voice, phase, meter });
  useEffect(() => {
    input.current = { voice, phase, meter };
  });
  useEffect(() => {
    let frame = 0;
    let before = performance.now();
    const now = {
      ...moods[input.current.phase],
      level: 0,
      flow: Math.random() * 40,
    };
    let colors = tones[input.current.voice].map((tone) => [...tone]);
    const draw = (time: number) => {
      const seconds = Math.min(0.05, (time - before) / 1_000);
      before = time;
      const mood = moods[input.current.phase];
      const calm = stillness();
      const ease = 1 - Math.exp(-seconds * 6);
      for (const key of ["think", "talk", "hear", "dim", "pace"] as const)
        now[key] += (mood[key] - now[key]) * ease;
      const heard = input.current.meter?.() ?? 0;
      const follow = heard > now.level ? 22 : 7;
      now.level += (heard - now.level) * (1 - Math.exp(-seconds * follow));
      now.flow +=
        seconds *
        (calm ? 0.08 : now.pace + now.level * 1.4 * (now.talk + now.hear));
      const target = tones[input.current.voice];
      colors = colors.map((tone, index) =>
        tone.map((part, at) => part + (target[index][at] - part) * ease),
      );
      const [one, two, three] = colors.map(([red, green, blue]): Tone => [
        red,
        green,
        blue,
      ]);
      const drawn =
        canvas.current !== null &&
        drawSphere(canvas.current, {
          flow: now.flow,
          level: calm ? now.level * 0.25 : now.level,
          think: calm ? 0 : now.think,
          talk: now.talk,
          hear: now.hear,
          dim: now.dim,
          tones: [one, two, three],
        });
      if (root.current) root.current.dataset.live = String(drawn);
      if (drawn) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <span
      ref={root}
      className="gx-orb"
      data-voice={voice}
      data-phase={phase}
      aria-hidden="true"
    >
      <span>
        <i />
        <i />
        <i />
      </span>
      <canvas ref={canvas} />
    </span>
  );
}
