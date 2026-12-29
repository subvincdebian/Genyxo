"use client";
import { SafeImage } from "@/shared/ui/SafeImage";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { useLanguage } from "@/shared/i18n";
import { HomeArrow } from "./HomeArrow";
import { track } from "@/shared/lib/funnel";
import { compareCopy, compareModels, type CompareModel } from "../model/compare-script";

// One question, three models answering side by side. The cards deal out of a
// stack in 3D when the section comes into view, then stream written answers
// in each model's usual style at its own pace, with its price per message
// and what it is best at. Nothing is sent to a model.

const reduced = () => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const PROMPT_MS = 22;
/** Called from effects and event handlers only. */
const clock = () => performance.now();

/** Inline `code` becomes <code>; lines keep their breaks. */
function rich(text: string): ReactNode {
  return text.split(/(`[^`]+`)/).map((part, index) => part.startsWith("`") && part.endsWith("`") && part.length > 1
    ? <code key={index}>{part.slice(1, -1)}</code>
    : <span key={index}>{part}</span>);
}

function Card({ model, index, answer, tag, best, price, thought, elapsed, live }: { model: CompareModel; index: number; answer: string; tag: string; best: string; price: string; thought: string; elapsed: number; live: boolean }) {
  const card = useRef<HTMLElement>(null);
  const local = elapsed - model.delay;
  const chars = local <= 0 ? 0 : Math.floor(local / model.charMs);
  const done = chars >= answer.length;
  const text = done ? answer : answer.slice(0, chars);
  const waiting = live && local <= 0;
  // Pointer tilt: the card leans toward the cursor and a soft light follows it.
  const tilt = (event: PointerEvent<HTMLElement>) => {
    const element = card.current;
    if (!element || event.pointerType !== "mouse" || document.documentElement.classList.contains("gx-lite")) return;
    const box = element.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
    element.style.setProperty("--tx", `${(x - .5) * 10}deg`);
    element.style.setProperty("--ty", `${(.5 - y) * 8}deg`);
    element.style.setProperty("--lx", `${x * 100}%`);
    element.style.setProperty("--ly", `${y * 100}%`);
  };
  const reset = () => { for (const name of ["--tx", "--ty"]) card.current?.style.setProperty(name, "0deg"); };
  return <article ref={card} className={`gx-cmp-card is-${model.id}${done ? " is-done" : ""}`} style={{ "--i": index } as CSSProperties}
    onPointerMove={tilt} onPointerLeave={reset}>
    <span className="gx-cmp-shine" aria-hidden="true" />
    <header className="gx-cmp-head">
      <span className="gx-cmp-logo"><SafeImage src={model.logo} width="22" height="22" style={{ width: 22, height: 22 }} className={model.mono ? "is-mono" : ""} alt="" /></span>
      <span className="gx-cmp-name"><strong>{model.name}</strong><small>{model.provider}</small></span>
      <span className="gx-cmp-free">{price}</span>
    </header>
    <p className="gx-cmp-tag">{tag}</p>
    <div className="gx-cmp-body" aria-live="polite">
      {model.thinks && local > -900 && <p className={`gx-cmp-thought${waiting ? " is-live" : ""}`}>{thought}</p>}
      {waiting && !model.thinks ? <span className="gx-cmp-dots" aria-hidden="true"><i /><i /><i /></span>
        : <p className="gx-cmp-answer">{rich(text)}{live && !done && local > 0 && <span className="gx-cmp-caret" aria-hidden="true" />}</p>}
    </div>
    <footer className="gx-cmp-foot" aria-hidden={!done}><span className="gx-cmp-check" />{best}</footer>
  </article>;
}

export function HomeCompare() {
  const { t, lang } = useLanguage();
  const copy = useMemo(() => compareCopy(lang), [lang]);
  const section = useRef<HTMLElement>(null);
  const [question, setQuestion] = useState(0);
  const [dealt, setDealt] = useState(false);
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const current = copy.questions[question];
  const promptTime = current.prompt.length * PROMPT_MS;
  const longest = Math.max(...compareModels.map(model => model.delay + current.answers[model.id].length * model.charMs));
  const elapsed = start === null ? -Infinity : now - start;
  const live = start !== null && elapsed < promptTime + longest;

  // Deal the cards and ask the first question once the section is in view.
  useEffect(() => {
    const element = section.current;
    if (!element) return;
    const observer = new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting) return;
      observer.disconnect();
      setDealt(true);
      if (reduced()) { setStart(-1e9); return; }
      window.setTimeout(() => { const at = clock(); setNow(at); setStart(at); }, 900);
    }, { threshold: .3 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!live) return;
    let frame = 0, last = 0;
    const tick = (time: number) => { if (time - last > 32) { last = time; setNow(time); } frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [live]);

  const ask = (index: number) => {
    setQuestion(index);
    track("compare_question", ["explain", "create", "debug"][index] ?? "");
    if (reduced()) { setStart(-1e9); return; }
    const at = clock();
    setNow(at);
    setStart(at);
  };

  const typed = start === null ? "" : current.prompt.slice(0, Math.max(0, Math.floor(elapsed / PROMPT_MS)));
  const answering = elapsed - promptTime;
  return <section ref={section} className={`gx-cmp${dealt ? " is-dealt" : ""}`} id="compare" aria-labelledby="gx-cmp-title">
    <div className="gx-cmp-glow" aria-hidden="true" />
    <div className="gx-cmp-intro">
      <p className="gx-eyebrow">{t("landing.compare_label", "Compare models")}</p>
      <h2 id="gx-cmp-title">{t("landing.compare_title", "Ask once. Hear three different minds.")}</h2>
      <p>{t("landing.compare_body", "The same question goes to Gemini 4 Hydrogen, Claude Opus 5.5 and GPT-6.1 Sol. Each answers its own way - keep the one that fits and carry on chatting with it.")}</p>
    </div>

    <div className="gx-cmp-ask">
      <div className="gx-cmp-chips" role="tablist" aria-label={t("landing.compare_label", "Compare models")}>
        {copy.questions.map((item, index) => <button type="button" role="tab" key={item.chip} aria-selected={index === question} className={index === question ? "is-active" : ""} onClick={() => ask(index)}>{item.chip}</button>)}
      </div>
      <div className={`gx-cmp-prompt${live && elapsed < promptTime ? " is-typing" : ""}`}>
        <span className="gx-cmp-prompt-text">{start === null ? current.prompt : typed || " "}{live && elapsed < promptTime && <span className="gx-cmp-caret" aria-hidden="true" />}</span>
        <button type="button" className="gx-cmp-send" onClick={() => ask(question)} aria-label={t("landing.compare_ask", "Ask all three")}><HomeArrow direction="up" /></button>
      </div>
      <div className="gx-cmp-beam" aria-hidden="true"><i /><i /><i /></div>
    </div>

    <div className="gx-cmp-stage" role="region" tabIndex={0} aria-labelledby="gx-cmp-title" key={`${lang}-${question}`}>
      {compareModels.map((model, index) => <Card key={model.id} model={model} index={index} answer={current.answers[model.id]} tag={copy.tags[model.id]} best={copy.best[model.id]} price={`${model.credits} ${copy.perMessage}`} thought={copy.thought}
        elapsed={start === null ? -Infinity : answering} live={live || start === null} />)}
    </div>

    <div className="gx-cmp-outro">
      <p>{t("landing.compare_note", "Illustrative answers in each model's style. Prices are per message, and you can switch models in the middle of any chat.")}</p>
      <a className="gx-button" href="/chat">{t("landing.compare_cta", "Compare in Genyxo")} <HomeArrow /></a>
    </div>
  </section>;
}
