"use client";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useLanguage } from "@/shared/i18n";
import { ROUTINE_STEPS, type Reasoning } from "../model/thinking";
import styles from "./ReasoningBlock.module.css";

/** "**Bold**" inside a line of the model's reasoning, as text (never HTML). */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, index) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (/^`[^`]+`$/.test(part)) return <code key={index}>{part.slice(1, -1)}</code>;
    return part;
  });
}

/** The reasoning summary as headings, paragraphs and lists. */
function Thoughts({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);
  return (
    <>
      {blocks.map((block, index) => {
        const heading = /^\*\*([^*]+)\*\*$/.exec(block) || /^#{1,4}\s+(.+)$/.exec(block);
        if (heading) return <h4 key={index}>{heading[1]}</h4>;
        const lines = block.split("\n");
        if (lines.every((line) => /^\s*([-*•]|\d+[.)])\s+/.test(line)))
          return <ul key={index}>{lines.map((line, item) => <li key={item}>{inline(line.replace(/^\s*([-*•]|\d+[.)])\s+/, ""))}</li>)}</ul>;
        return <p key={index}>{lines.flatMap((line, item) => (item ? [<br key={`b${item}`} />, ...inline(line)] : inline(line)))}</p>;
      })}
    </>
  );
}

/** The latest heading of the reasoning ("Comparing the options"), for the collapsed line. */
function latestHeading(text: string) {
  const headings = [...text.matchAll(/^\*\*([^*\n]{3,80})\*\*\s*$/gm)];
  return headings.at(-1)?.[1] || "";
}

/**
 * "How the model got there": a quiet line above the answer that opens into
 * the steps it took, each with its time, and the model's own reasoning
 * summary when the provider shares one. Nothing of it enters the answer.
 */
export function ReasoningBlock({ reasoning }: { reasoning: Reasoning }) {
  const { t, lang } = useLanguage();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => performance.now());
  const panel = useId();
  const thoughtsEnd = useRef<HTMLDivElement>(null);
  const live = reasoning.live;
  const writing = reasoning.firstTokenMs !== null;

  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setNow(performance.now()), 250);
    return () => window.clearInterval(timer);
  }, [live]);
  useEffect(() => {
    if (open && live) thoughtsEnd.current?.scrollIntoView({ block: "nearest" });
  }, [open, live, reasoning.thoughts]);

  const seconds = useMemo(() => new Intl.NumberFormat(lang, { maximumFractionDigits: 1, minimumFractionDigits: 0 }), [lang]);
  const duration = (ms: number) => {
    if (ms < 60_000) return t("chat.reasoning.seconds", "{n} s").replace("{n}", seconds.format(ms < 10_000 ? Math.round(ms / 100) / 10 : Math.round(ms / 1000)));
    const minutes = Math.floor(ms / 60_000);
    return t("chat.reasoning.minutes", "{m} min {s} s").replace("{m}", String(minutes)).replace("{s}", String(Math.round((ms % 60_000) / 1000)));
  };

  const elapsed = live && reasoning.startedAt !== null ? Math.max(0, now - reasoning.startedAt) : null;
  const thinkingMs = reasoning.firstTokenMs ?? (live ? elapsed : reasoning.totalMs);
  const steps = reasoning.steps.filter((step) => !ROUTINE_STEPS.has(step.title));
  const thoughts = reasoning.thoughts.trim();
  if (!steps.length && !thoughts) return null;

  const current = live && !writing ? latestHeading(thoughts) || steps.at(-1)?.title || "" : "";
  const title =
    live && !writing
      ? t("chat.reasoning.thinking", "Thinking")
      : thinkingMs !== null
        ? t("chat.reasoning.thought_for", "Thought for {time}").replace("{time}", duration(thinkingMs))
        : t("chat.reasoning.thought_process", "Thought process");
  const stepCount = !steps.length ? "" : steps.length === 1 ? t("chat.reasoning.one_step", "1 step") : t("chat.reasoning.steps", "{n} steps").replace("{n}", String(steps.length));

  // The timeline: each step with when it started and how long it took.
  const timeline = [
    ...steps.map((step, index) => {
      const next = steps[index + 1]?.ms ?? reasoning.firstTokenMs ?? reasoning.totalMs;
      return { title: step.title, at: step.ms, took: step.ms !== null && next !== null && next !== undefined ? Math.max(0, next - step.ms) : null };
    }),
    ...(reasoning.firstTokenMs !== null
      ? [{ title: t("chat.reasoning.writing", "Wrote the answer"), at: reasoning.firstTokenMs, took: reasoning.totalMs !== null ? Math.max(0, reasoning.totalMs - reasoning.firstTokenMs) : null, final: true }]
      : []),
  ];

  return (
    <div className={styles.block} data-live={live || undefined}>
      <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={panel} onClick={() => setOpen((value) => !value)}>
        <span className={styles.icon} aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 20 20">
            <path d="M10 2.75a5.25 5.25 0 0 0-3.2 9.42c.5.38.8.96.8 1.6v.48h4.8v-.48c0-.64.3-1.22.8-1.6A5.25 5.25 0 0 0 10 2.75Z M7.9 17.25h4.2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <span className={styles.title}>
          {title}
          {live && !writing && elapsed !== null && <span className={styles.timer}> · {duration(elapsed)}</span>}
        </span>
        {current ? <span className={styles.current}>{current}</span> : stepCount && <span className={styles.meta}>{stepCount}</span>}
        <svg className={styles.chevron} width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div id={panel} className={styles.panel} role="region" aria-label={t("chat.reasoning.label", "How the model got to the answer")}>
          {timeline.length > 0 && (
            <ol className={styles.timeline}>
              {timeline.map((step, index) => {
                const active = live && index === timeline.length - 1;
                return (
                  <li key={index} data-active={active || undefined}>
                    <span className={styles.dot} aria-hidden="true" />
                    <span className={styles.stepTitle}>{step.title}</span>
                    <span className={styles.stepTime}>
                      {step.took !== null ? duration(step.took) : step.at !== null ? `+${duration(step.at)}` : ""}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          {thoughts && (
            <section className={styles.thoughts} aria-label={t("chat.reasoning.model_thoughts", "The model's reasoning")}>
              <h3>{t("chat.reasoning.model_thoughts", "The model's reasoning")}</h3>
              <div className={styles.thoughtsBody}>
                <Thoughts text={thoughts} />
                <div ref={thoughtsEnd} />
              </div>
            </section>
          )}
          {reasoning.totalMs !== null && !live && (
            <p className={styles.total}>{t("chat.reasoning.total", "Answered in {time}").replace("{time}", duration(reasoning.totalMs))}</p>
          )}
        </div>
      )}
    </div>
  );
}
