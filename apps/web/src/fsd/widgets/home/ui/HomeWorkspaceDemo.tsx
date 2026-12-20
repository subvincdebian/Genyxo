"use client";
import { SafeImage } from "@/shared/ui/SafeImage";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { useLanguage } from "@/shared/i18n";
import { GenyxoIcon } from "@/shared/ui/genyxo-icons";
import { GenyxoOrb } from "@/shared/ui/GenyxoOrb";
import { HomeArrow } from "./HomeArrow";
import { track } from "@/shared/lib/funnel";
import { ActionCard, VoiceScene, type ActionStatus } from "./HomeWorkspaceScenes";
import { playSound } from "@/shared/lib/ui-sound";
import {
  blockDuration, demoCopy, demoModels, fill, stepsDuration, timing, turnDuration,
  type DemoBlock, type DemoCopy, type DemoModelTab, type DemoTurn,
} from "../model/workspace-demo-script";

// A live, self-contained replica of the chat workspace for the landing page.
// Demo chats replay their scripted turns; anything the visitor types gets an
// invitation to open the real chat. Nothing leaves the browser.

type LiveTurn = { key: string; turn: DemoTurn; start: number | null; stop?: number };
type Thread = { id: string; title: string; turns: LiveTurn[]; touched: number };
const LOGICAL_W = 1280, LOGICAL_H = 720, COMPACT_BELOW = 720;
const AUTOPLAY_CHAT = "launch";
type Cue = {
  wait: (ms: number) => Promise<void>;
  move: (target: string | Element, ms?: number) => Promise<Element>;
  click: (target: string | Element, run?: (element: Element) => void, ms?: number) => Promise<void>;
  type: (text: string) => Promise<void>;
  until: (test: () => boolean, limit?: number) => Promise<void>;
};

const Svg = ({ children, size = 18 }: { children: ReactNode; size?: number }) => <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const Plus = () => <Svg><path d="M10 4.5v11M4.5 10h11" /></Svg>;
const Chevron = ({ open }: { open?: boolean }) => <span className={`gxd-chevron${open ? " is-open" : ""}`}><Svg size={14}><path d="m6 8 4 4 4-4" /></Svg></span>;
const Check = () => <Svg size={14}><path d="m5 10.5 3.2 3L15 6.5" /></Svg>;
const ArrowUp = () => <Svg><path d="M10 15.5v-11M5.5 9 10 4.5 14.5 9" /></Svg>;
const Waves = () => <Svg><path d="M4 8.5v3M7.33 6v8M10.67 4.5v11M14 7v6M17 9v2" /></Svg>;
const StopSquare = () => <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="1" y="1" width="10" height="10" rx="2.2" fill="currentColor" /></svg>;

function Logo({ src, mono, size = 18 }: { src: string; mono?: boolean; size?: number }) {
  return <SafeImage className={`gxd-logo${mono ? " is-mono" : ""}`} src={src} width={size} height={size} style={{ width: size, height: size }} alt="" draggable={false} />;
}

/* ---------- Replayed assistant output ---------- */

function partialText(text: string, local: number) {
  const chars = Math.max(0, Math.floor(local / timing.charMs));
  return chars >= text.length ? { text, done: true } : { text: text.slice(0, chars), done: false };
}

function Artwork() {
  return <svg className="gxd-art" viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="gxd-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#030712" /><stop offset=".55" stopColor="#0b2f3d" /><stop offset="1" stopColor="#12474b" /></linearGradient>
      <linearGradient id="gxd-glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#9ff5e0" stopOpacity=".55" /><stop offset="1" stopColor="#0b3438" stopOpacity=".95" /></linearGradient>
      <linearGradient id="gxd-water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0d3d42" /><stop offset="1" stopColor="#020a10" /></linearGradient>
      <filter id="gxd-blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="16" /></filter>
    </defs>
    <rect width="640" height="360" fill="url(#gxd-sky)" />
    {[[40, 30], [120, 64], [210, 22], [300, 50], [380, 18], [470, 58], [560, 34], [610, 80], [90, 110], [520, 112]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.1" fill="#e8fff7" opacity=".7" />)}
    <g filter="url(#gxd-blur)" className="gxd-aurora">
      <path d="M-20 150 C 120 40, 260 160, 380 70 S 600 40, 680 110 L 680 160 C 560 110, 420 190, 300 140 S 80 170, -20 200Z" fill="#5ee0c4" opacity=".75" />
      <path d="M60 120 C 200 60, 300 120, 420 50 S 600 90, 660 60 L 660 100 C 560 120, 440 110, 360 130 S 160 150, 60 160Z" fill="#7c5cff" opacity=".55" />
      <path d="M200 170 C 300 110, 420 150, 520 100 L 540 140 C 440 170, 330 190, 220 200Z" fill="#c8efd2" opacity=".35" />
    </g>
    <g>
      {[[60, 210, 34, 70], [100, 180, 26, 100], [132, 225, 40, 55], [178, 160, 30, 120], [214, 200, 46, 80], [266, 140, 34, 140], [306, 190, 30, 90], [342, 120, 40, 160], [388, 175, 28, 105], [422, 150, 38, 130], [466, 205, 30, 75], [502, 170, 42, 110], [550, 215, 32, 65], [588, 190, 40, 90]].map(([x, y, w, h]) => (
        <g key={x}><rect x={x} y={y} width={w} height={h} fill="url(#gxd-glass)" /><path d={`M${x} ${y}h${w}`} stroke="#c8fff0" strokeOpacity=".7" /><path d={`M${x + w / 2} ${y + 6}v${h - 12}`} stroke="#bff7e6" strokeOpacity=".12" /></g>
      ))}
    </g>
    <rect y="280" width="640" height="80" fill="url(#gxd-water)" />
    <g opacity=".22" transform="translate(0 560) scale(1 -1)" filter="url(#gxd-blur)">
      <rect x="60" y="210" width="580" height="70" fill="#5ee0c4" />
    </g>
    <path d="M0 281h640" stroke="#8ff5dc" strokeOpacity=".35" />
  </svg>;
}

type ActionProps = { status: ActionStatus; onAction: (status: ActionStatus) => void };
function Block({ block, local, copy, action }: { block: DemoBlock; local: number; copy: DemoCopy; action?: ActionProps }) {
  const caret = <span className="gxd-caret" aria-hidden="true" />;
  switch (block.type) {
    case "text": {
      const part = partialText(block.text, local);
      return <p className="gxd-p">{part.text}{!part.done && caret}</p>;
    }
    case "list": {
      let budget = Math.floor(local / timing.charMs) - 0;
      const shown: ReactNode[] = [];
      for (const [index, item] of block.items.entries()) {
        if (budget <= 0) break;
        const text = item.slice(0, budget);
        budget -= item.length + 8;
        shown.push(<li key={index}>{text}{text.length < item.length && caret}</li>);
      }
      return <ul className="gxd-list">{shown}</ul>;
    }
    case "code": {
      const count = Math.min(block.lines.length, Math.floor(local / timing.line) + 1);
      return <div className="gxd-code">
        <div className="gxd-code-head"><GenyxoIcon name="file" size={15} /><span>{block.file}</span><em className="is-add">+{block.added}</em><em className="is-del">−{block.removed}</em></div>
        <pre>{block.lines.slice(0, count).map((line, index) => <span key={index} className={`gxd-line${line.kind ? ` is-${line.kind}` : ""}`}><i>{index + 1}</i>{line.text || " "}</span>)}</pre>
      </div>;
    }
    case "image": {
      const p = Math.min(1, local / timing.image);
      return <figure className={`gxd-image${p >= 1 ? " is-done" : ""}`} style={{ "--p": p } as CSSProperties}>
        <div className="gxd-image-canvas"><Artwork />{p < 1 && <div className="gxd-image-progress"><span>{copy.generating}</span><b>{Math.round(p * 100)}%</b><i style={{ transform: `scaleX(${p})` }} /></div>}</div>
        {p >= 1 && <figcaption>{block.caption}</figcaption>}
      </figure>;
    }
    case "sources": {
      const count = Math.min(block.items.length, Math.floor(local / 140) + 1);
      return <div className="gxd-sources">{block.items.slice(0, count).map(item => <span key={item}><i>{item.slice(0, 1)}</i>{item}</span>)}</div>;
    }
    case "action":
      return <ActionCard block={block} status={action?.status ?? "pending"} copy={copy} onConfirm={() => action?.onAction("running")} onCancel={() => action?.onAction("cancelled")} />;
    case "cta": {
      const part = partialText(block.text, local);
      return <div className="gxd-cta-block">
        <p className="gxd-p">{part.text}{!part.done && caret}</p>
        {part.done && <a className="gxd-cta" href="/chat">{block.label}<HomeArrow /></a>}
      </div>;
    }
  }
}

function TurnView({ live, now, copy, models, action, retry }: { retry: (start: number) => void; live: LiveTurn; now: number; copy: DemoCopy; models: Map<string, (typeof demoModels)[number]>; action?: ActionProps }) {
  const [copied, setCopied] = useState(false);
  const { turn } = live;
  const end = live.stop ?? now;
  const elapsed = live.start === null ? Infinity : end - live.start;
  const model = models.get(turn.model) ?? demoModels[0];
  const thinkingDone = elapsed >= stepsDuration(turn);
  const finished = elapsed >= turnDuration(turn) || live.stop !== undefined;
  const blocks: ReactNode[] = [];
  let cursor = stepsDuration(turn);
  for (const [index, block] of turn.blocks.entries()) {
    if (elapsed < cursor) break;
    blocks.push(<div className="gxd-block" key={index}><Block block={block} local={elapsed - cursor} copy={copy} action={action} /></div>);
    cursor += blockDuration(block) + timing.blockGap;
  }
  const doCopy = () => {
    const text = turn.blocks.map(block => block.type === "text" || block.type === "cta" ? block.text : block.type === "list" ? block.items.join("\n") : "").filter(Boolean).join("\n\n");
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(true); setTimeout(() => setCopied(false), 1400);
  };
  return <div className="gxd-turn">
    <div className="gxd-user"><p>{turn.prompt}</p></div>
    <div className="gxd-assistant">
      <div className="gxd-avatar" aria-hidden="true"><Logo src={model.logo} mono={model.mono} size={16} /></div>
      <div className="gxd-assistant-body">
        <div className="gxd-steps">
          {elapsed < timing.think
            ? <span className="gxd-shimmer">{copy.thinking}</span>
            : <span className="gxd-step-head">{fill(copy.thought, { s: turn.thought })}</span>}
          {turn.steps.map((step, index) => {
            const at = timing.think + index * timing.step;
            if (elapsed < at) return null;
            const running = !thinkingDone && elapsed < at + timing.step && live.stop === undefined;
            return <span className={`gxd-step${running ? " is-running" : ""}`} key={index}><GenyxoIcon name={step.icon} size={14} /><b>{step.verb}</b> <span className={running ? "gxd-shimmer" : ""}>{step.target}</span></span>;
          })}
        </div>
        {blocks}
        {finished && <div className="gxd-actions">
          <button type="button" onClick={doCopy} data-tip={copied ? copy.copied : copy.copy}>{copied ? <Check /> : <GenyxoIcon name="copy" size={15} />}</button>
          <button type="button" aria-label={copy.retry} onClick={() => retry(performance.now())} data-tip={copy.retry}><GenyxoIcon name="restore" size={15} /></button>
          <span className="gxd-model-tag"><Logo src={model.logo} mono={model.mono} size={12} />{model.name}</span>
        </div>}
      </div>
    </div>
  </div>;
}

/* ---------- Workspace ---------- */

export function HomeWorkspaceDemo() {
  const { t, lang } = useLanguage();
  const copy = useMemo(() => demoCopy(lang), [lang]);
  const models = useMemo(() => new Map(demoModels.map(model => [model.id, model])), []);
  const host = useRef<HTMLDivElement>(null);
  const messages = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const interacted = useRef(false);
  const storyMenu = useRef(false);
  const counter = useRef(0);
  const stage = useRef<HTMLDivElement>(null);
  const runner = useRef(0);
  const typingRef = useRef(false);
  const storyVoice = useRef(false);
  // A chapter that already played means the intro autoplay must not take over.
  const storyRan = useRef(false);

  const [stored, setThreads] = useState<Thread[]>(() => copy.chats.map((chat, index) => ({ id: chat.id, title: chat.title, turns: [{ key: chat.id, turn: chat.turn, start: null }], touched: -index })));
  const [activeId, setActiveId] = useState<string | null>(null);
  const [modelId, setModelId] = useState("claude-sonnet-4.6");
  const [draft, setDraft] = useState("");
  const [menu, setMenu] = useState<{ open: boolean; tab: DemoModelTab; query: string }>({ open: false, tab: "chat", query: "" });
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [search, setSearch] = useState<string | null>(null);
  const [hint, setHint] = useState<{ id: number; text: string } | null>(null);
  const [now, setNow] = useState(0);
  const [layout, setLayout] = useState({ compact: false, scale: 1, width: LOGICAL_W, height: LOGICAL_H });
  const [typing, setTyping] = useState(false);
  const [scrollable, setScrollable] = useState(false);
  const [story, setStory] = useState<string>("none");
  const [actions, setActions] = useState<Record<string, ActionStatus>>({});
  const [voice, setVoice] = useState<{ origin: { x: number; y: number }; closing: boolean } | null>(null);
  const [ghost, setGhost] = useState({ x: LOGICAL_W * .72, y: LOGICAL_H * .9, on: false, press: 0 });

  // Scripted chats follow the page language; their replay state is kept by id.
  const threads = useMemo(() => stored.map(thread => {
    const chat = copy.chats.find(item => item.id === thread.id);
    return chat ? { ...thread, title: chat.title, turns: thread.turns.map(live => live.key === chat.id ? { ...live, turn: chat.turn } : live) } : thread;
  }), [stored, copy]);

  // Fit the fixed-size workspace into the frame; narrow frames get the phone layout.
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    const measure = () => {
      const width = element.clientWidth;
      if (!width) return;
      setLayout(width < COMPACT_BELOW
        ? { compact: true, scale: 1, width, height: Math.round(Math.min(640, Math.max(520, width * 1.45))) }
        : { compact: false, scale: width / LOGICAL_W, width: LOGICAL_W, height: LOGICAL_H });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const running = useMemo(() => threads.some(thread => thread.turns.some(live => live.start !== null && live.stop === undefined && now - live.start < turnDuration(live.turn))), [threads, now]);

  // Drive replay time only while something is animating.
  useEffect(() => {
    if (!running) return;
    let frame = 0, last = 0;
    const tick = (time: number) => {
      if (time - last > 32) { last = time; setNow(time); }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running]);

  const active = threads.find(thread => thread.id === activeId) ?? null;
  const activeRunning = active?.turns.some(live => live.start !== null && live.stop === undefined && now - live.start < turnDuration(live.turn)) ?? false;

  useLayoutEffect(() => {
    const element = messages.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
    setScrollable(element.scrollHeight > element.clientHeight + 4);
  }, [now, activeId, threads]);

  const flash = useCallback((text: string) => setHint({ id: Date.now(), text }), []);
  useEffect(() => { if (!hint) return; const id = setTimeout(() => setHint(null), 2600); return () => clearTimeout(id); }, [hint]);

  const openThread = (id: string | null) => {
    setActiveId(id);
    setDrawer(false);
    setMenu(state => ({ ...state, open: false }));
    if (!id) { setDraft(""); requestAnimationFrame(() => input.current?.focus({ preventScroll: true })); return; }
    const thread = threads.find(item => item.id === id);
    if (thread) setModelId(thread.turns[thread.turns.length - 1].turn.model);
    const start = performance.now();
    setNow(start);
    setThreads(current => current.map(thread => thread.id === id ? { ...thread, turns: thread.turns.map(live => live.start === null && thread.turns.length === 1 && !reducedMotion() ? { ...live, start } : live) } : thread));
  };

  const send = (text = draft) => {
    const prompt = text.trim();
    if (!prompt || activeRunning) return;
    const model = models.get(modelId) ?? demoModels[0];
    const turn: DemoTurn = { prompt, model: model.id, thought: 2, steps: [], blocks: [{ type: "cta", text: fill(copy.reply, { model: model.name }), label: copy.reply_cta }] };
    const start = reducedMotion() ? -1e9 : performance.now();
    const live: LiveTurn = { key: `u${++counter.current}`, turn, start };
    track("demo_send");
    playSound("send");
    setNow(performance.now());
    setDraft("");
    setMenu(state => ({ ...state, open: false }));
    if (active) setThreads(current => current.map(thread => thread.id === active.id ? { ...thread, turns: [...thread.turns, live], touched: Date.now() } : thread));
    else {
      const id = `user-${counter.current}`;
      setThreads(current => [{ id, title: prompt.length > 42 ? `${prompt.slice(0, 40)}…` : prompt, turns: [live], touched: Date.now() }, ...current]);
      setActiveId(id);
    }
  };

  const retry = (key: string, start: number) => {
    if (reducedMotion()) { flash(copy.retry); return; }
    setNow(start);
    setThreads(current => current.map(thread => thread.id === activeId
      ? { ...thread, turns: thread.turns.map(item => item.key === key ? { ...item, start, stop: undefined } : item) }
      : thread));
  };
  const stop = () => setThreads(current => current.map(thread => thread.id === activeId ? { ...thread, turns: thread.turns.map(live => live.stop === undefined && live.start !== null ? { ...live, stop: performance.now() } : live) } : thread));

  /* ---------- Scenes and the ghost cursor ---------- */

  const startScripted = (id: string) => {
    const chat = copy.chats.find(item => item.id === id);
    if (!chat) return;
    const start = reducedMotion() ? null : performance.now();
    setModelId(chat.turn.model);
    setThreads(current => {
      const target = current.find(thread => thread.id === id);
      if (!target) return current;
      return [{ ...target, touched: Date.now(), turns: [{ key: chat.id, turn: chat.turn, start }] }, ...current.filter(thread => thread.id !== id)];
    });
    setActions(current => ({ ...current, [id]: "pending" }));
    setNow(performance.now());
    setActiveId(id);
    setDrawer(false);
    setMenu(state => ({ ...state, open: false }));
  };

  const act = (id: string, status: ActionStatus) => {
    setActions(current => ({ ...current, [id]: status }));
    if (status === "running") window.setTimeout(() => {
      setActions(current => current[id] === "running" ? { ...current, [id]: "done" } : current);
      playSound("success");
    }, 1700);
  };

  // Where an element sits in the workspace's own (unscaled) coordinates.
  const locate = (element: Element | null, ax = .5, ay = .55) => {
    const root = stage.current;
    if (!element || !root) return null;
    const box = root.getBoundingClientRect(), rect = element.getBoundingClientRect();
    const ratio = box.width / root.offsetWidth || 1;
    return { x: (rect.left - box.left + rect.width * ax) / ratio, y: (rect.top - box.top + rect.height * ay) / ratio };
  };

  const openVoice = (from?: Element | null, byStory = false) => {
    const main = stage.current?.querySelector(".gxd-main") ?? null;
    const point = locate(from ?? stage.current?.querySelector(".gxd-send") ?? null);
    const base = locate(main, 0, 0);
    storyVoice.current = byStory;
    playSound("open");
    setMenu(state => ({ ...state, open: false }));
    setVoice({ origin: point && base ? { x: point.x - base.x, y: point.y - base.y } : { x: 500, y: 600 }, closing: false });
  };
  const closeVoice = () => {
    storyVoice.current = false;
    if (voice && !voice.closing) playSound("close");
    setVoice(current => current && !current.closing ? { ...current, closing: true } : current);
    window.setTimeout(() => setVoice(current => current?.closing ? null : current), 520);
  };

  // The director runs one scripted sequence at a time; a newer one (or any
  // real interaction) cancels the previous sequence at its next step.
  const scene = useRef({ startScripted, openVoice, closeVoice, activeRunning, setCollapsed, setDrawer, compact: layout.compact });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { scene.current = { startScripted, openVoice, closeVoice, activeRunning, setCollapsed, setDrawer, compact: layout.compact }; });
  const direct = useCallback((script: (cue: Cue) => Promise<void>) => {
    const id = ++runner.current;
    const stopped = new Error("cancelled");
    const alive = () => id === runner.current;
    const wait = (ms: number) => new Promise<void>((resolve, reject) => window.setTimeout(() => alive() ? resolve() : reject(stopped), ms));
    const find = (target: string | Element) => typeof target === "string" ? stage.current?.querySelector(target) ?? null : target;
    let hovered: Element | null = null;
    const hover = (element: Element | null) => { hovered?.classList.remove("is-ghost"); hovered = element; element?.classList.add("is-ghost"); };
    const move = async (target: string | Element, ms = 820) => {
      const element = find(target);
      const point = locate(element);
      if (!element || !point) throw stopped;
      setGhost(current => ({ ...current, x: point.x, y: point.y, on: true }));
      await wait(ms * .7);
      hover(element);
      await wait(ms * .3);
      return element;
    };
    const click = async (target: string | Element, run?: (element: Element) => void, ms?: number) => {
      const element = await move(target, ms);
      setGhost(current => ({ ...current, press: current.press + 1 }));
      playSound("tick");
      await wait(170);
      if (run) run(element); else (element as HTMLElement).click();
      await wait(280);
      hover(null);
    };
    const type = async (text: string) => {
      typingRef.current = true; setTyping(true);
      for (let index = 1; index <= text.length; index++) { setDraft(text.slice(0, index)); if (index % 3 === 0) playSound("hover"); await wait(24 + (index % 5) * 7); }
      typingRef.current = false; setTyping(false);
    };
    const until = async (test: () => boolean, limit = 12000) => { const end = performance.now() + limit; while (!test() && performance.now() < end) await wait(160); };
    void script({ wait, move, click, type, until }).catch(() => {}).finally(() => {
      hover(null);
      if (typingRef.current) { typingRef.current = false; setTyping(false); }
      if (alive()) setGhost(current => ({ ...current, on: false }));
    });
  }, []);

  const cancelScene = () => { runner.current++; setGhost(current => ({ ...current, on: false })); };

  // Autoplay once the workspace is in view: the ghost types a prompt and sends it.
  useEffect(() => {
    const element = host.current;
    if (!element || reducedMotion()) return;
    const observer = new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting) return;
      observer.disconnect();
      if (interacted.current || storyRan.current) return;
      const prompt = copy.chats.find(item => item.id === AUTOPLAY_CHAT)!.turn.prompt;
      direct(async cue => {
        await cue.wait(450);
        await cue.click("textarea", target => (target as HTMLTextAreaElement).focus({ preventScroll: true }), 900);
        await cue.type(prompt);
        await cue.click(".gxd-send", () => { setDraft(""); playSound("send"); scene.current.startScripted(AUTOPLAY_CHAT); }, 520);
        await cue.wait(700);
        await cue.move(`.gxd-row[data-id="${AUTOPLAY_CHAT}"]`, 900);
        await cue.wait(900);
      });
    }, { threshold: .45 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Scroll chapters from the landing timeline: each one stages its own scene.
  useEffect(() => {
    const element = host.current?.closest<HTMLElement>(".gx-workspace-frame");
    if (!element) return;
    const onStep = (event: Event) => {
      const step = (event as CustomEvent<string>).detail;
      setStory(step);
      if (step !== "none") { storyRan.current = true; track("story_chapter", step); }
      if (step !== "model" && storyMenu.current) { storyMenu.current = false; setMenu(state => ({ ...state, open: false })); }
      if (step !== "voice" && storyVoice.current) scene.current.closeVoice();
      // Reduced motion: show where each chapter ends, without a cursor or motion.
      if (reducedMotion()) {
        if (step === "model") { storyMenu.current = true; setMenu({ open: true, tab: "chat", query: "" }); }
        else if (step === "voice") scene.current.openVoice(stage.current?.querySelector(".gxd-send"), true);
        else if (step === "plugins") scene.current.startScripted("recap");
        else if (step === "composer") input.current?.focus({ preventScroll: true });
        return;
      }
      if (step === "model") direct(async cue => {
        scene.current.setCollapsed(false);
        await cue.click(".gxd-model-pill", () => { storyMenu.current = true; setMenu({ open: true, tab: "chat", query: "" }); });
        await cue.wait(250);
        await cue.move('.gxd-option[data-id="gemini-3.5-flash"]', 700);
        await cue.move('.gxd-option[data-id="nemotron-3-ultra"]', 700);
        await cue.click('.gxd-option[data-id="claude-sonnet-4.6"]', () => { storyMenu.current = false; setModelId("claude-sonnet-4.6"); setMenu(state => ({ ...state, open: false })); }, 700);
        await cue.wait(400);
      });
      else if (step === "composer") direct(async cue => {
        if (!stage.current?.querySelector(".gxd-thread")) {
          await cue.click(`.gxd-row[data-id="${AUTOPLAY_CHAT}"]`, () => scene.current.startScripted(AUTOPLAY_CHAT));
        }
        await cue.click("textarea", target => (target as HTMLTextAreaElement).focus({ preventScroll: true }), 900);
        await cue.until(() => !scene.current.activeRunning);
        await cue.type(copy.followup);
        await cue.click(".gxd-send.is-ready", undefined, 520);
        await cue.wait(600);
      });
      else if (step === "voice") direct(async cue => {
        setDraft("");
        await cue.wait(80);
        await cue.click(".gxd-send:not(.is-stop)", target => scene.current.openVoice(target, true), 900);
      });
      else if (step === "plugins") direct(async cue => {
        scene.current.setCollapsed(false);
        // On a phone the chats live in the drawer: open it, then pick the chat.
        if (scene.current.compact) {
          await cue.click(".gxd-top .gxd-icon-btn", () => scene.current.setDrawer(true), 700);
          await cue.wait(450);
        }
        await cue.click('.gxd-row[data-id="recap"]', () => scene.current.startScripted("recap"), 900);
        await cue.wait(400);
        await cue.until(() => Boolean(stage.current?.querySelector(".gxd-action-confirm")));
        await cue.wait(700);
        await cue.move(".gxd-action-cancel", 700);
        await cue.click(".gxd-action-confirm", undefined, 650);
        await cue.wait(900);
      });
      else cancelScene();
    };
    element.addEventListener("gxdemo:step", onStep);
    // Lets chapter buttons wait until the lazily mounted preview listens.
    element.dataset.gxdReady = "1";
    // A chapter tapped before the preview mounted plays now.
    const pending = element.dataset.gxdPending;
    if (pending) {
      delete element.dataset.gxdPending;
      element.dispatchEvent(new CustomEvent("gxdemo:step", { detail: pending }));
    }
    return () => { element.removeEventListener("gxdemo:step", onStep); delete element.dataset.gxdReady; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Close the model menu on outside press or Escape.
  useEffect(() => {
    if (!menu.open) return;
    const press = (event: PointerEvent) => { if (!(event.target as HTMLElement).closest(".gxd-model")) setMenu(state => ({ ...state, open: false })); };
    const key = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") setMenu(state => ({ ...state, open: false })); };
    document.addEventListener("pointerdown", press);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", press); document.removeEventListener("keydown", key); };
  }, [menu.open]);

  const pressSound = (event: { target: EventTarget | null }) => {
    if ((event.target as HTMLElement | null)?.closest?.("button, a, [role='option'], [role='tab']")) playSound("tick");
  };
  const markInteraction = () => {
    if (!interacted.current) track("demo_interact");
    interacted.current = true;
    storyMenu.current = false;
    if (typingRef.current) { typingRef.current = false; setTyping(false); setDraft(""); }
    cancelScene();
  };

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); }
  };

  useLayoutEffect(() => {
    const element = input.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 132)}px`;
  }, [draft, activeId]);

  const model = models.get(modelId) ?? demoModels[0];
  const visibleThreads = [...threads].sort((a, b) => b.touched - a.touched).filter(thread => !search || thread.title.toLowerCase().includes(search.toLowerCase()));
  const menuModels = demoModels.filter(item => item.tab === menu.tab && (!menu.query || `${item.name} ${item.provider}`.toLowerCase().includes(menu.query.toLowerCase())));
  const groups = [...new Set(menuModels.map(item => item.provider))];
  const nav = [
    { icon: "clock", label: copy.scheduled }, { icon: "library", label: copy.library },
    { icon: "plugins", label: copy.plugins }, { icon: "more", label: copy.overview },
  ];

  const composer = <div className={`gxd-composer${typing ? " is-typing" : ""}${draft.trim() ? " has-text" : ""}`}>
    <span className={`gx-frame-focus gx-focus-composer${story === "composer" ? " is-on" : ""}`} aria-hidden="true" />
    <button type="button" className="gxd-icon-btn" data-tip={copy.add_files} aria-label={copy.add_files} onClick={() => flash(fill(copy.full_only, { name: copy.add_files }))}><Plus /></button>
    <textarea ref={input} rows={1} value={draft} placeholder={copy.placeholder} aria-label={copy.placeholder}
      onChange={event => setDraft(event.target.value)} onKeyDown={onKey} />
    {!draft.trim() && !activeRunning && <button type="button" className="gxd-icon-btn" data-tip={copy.voice} aria-label={copy.voice} onClick={() => flash(fill(copy.full_only, { name: copy.voice }))}><GenyxoIcon name="mic" size={17} /></button>}
    {activeRunning
      ? <button type="button" className="gxd-send is-stop" onClick={stop} aria-label={copy.stop} data-tip={copy.stop}><StopSquare /></button>
      : <button type="button" className={`gxd-send${draft.trim() ? " is-ready" : ""}`} onClick={event => draft.trim() ? send() : openVoice(event.currentTarget)} aria-label={draft.trim() ? copy.send : copy.live.title} data-tip={draft.trim() ? copy.send : copy.live.title}>{draft.trim() ? <ArrowUp /> : <Waves />}</button>}
  </div>;

  const rail = collapsed && !layout.compact;
  const sidebar = <aside className={`gxd-sidebar${rail ? " is-collapsed" : ""}${layout.compact ? " is-drawer" : ""}${drawer ? " is-open" : ""}`}>
    <div className="gxd-side-head">
      <span className="gxd-brand"><SafeImage src="/images/logo.svg" width="22" height="22" style={{ width: 22, height: 22 }} alt="" /><span>{copy.brand}</span></span>
      <div className="gxd-side-tools">
        <button type="button" className="gxd-icon-btn" data-tip={copy.search} aria-label={copy.search} onClick={() => setSearch(value => value === null ? "" : null)}><GenyxoIcon name="search" size={17} /></button>
        <button type="button" className="gxd-icon-btn" data-tip={layout.compact ? undefined : copy.collapse} aria-label={copy.collapse} onClick={() => layout.compact ? setDrawer(false) : setCollapsed(value => !value)}><GenyxoIcon name="panel" size={17} /></button>
      </div>
    </div>
    {search !== null && <div className="gxd-side-search"><GenyxoIcon name="search" size={15} /><input autoFocus value={search} placeholder={copy.search} aria-label={copy.search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === "Escape") setSearch(null); }} /></div>}
    <nav className="gxd-nav">
      <button type="button" className={`gxd-nav-item is-strong${activeId === null ? " is-active" : ""}`} data-tip={rail ? copy.new_chat : undefined} onClick={() => openThread(null)}><GenyxoIcon name="new" size={18} /><span>{copy.new_chat}</span></button>
      {nav.map(item => <button type="button" key={item.icon} className="gxd-nav-item" data-tip={rail ? item.label : undefined} onClick={() => flash(fill(copy.full_only, { name: item.label }))}><GenyxoIcon name={item.icon} size={18} /><span>{item.label}</span></button>)}
    </nav>
    <div className="gxd-recent">
      <span className="gxd-section-label">{copy.recent}</span>
      {visibleThreads.map(thread => {
        const live = thread.turns[thread.turns.length - 1];
        const busy = live.start !== null && live.stop === undefined && now - live.start < turnDuration(live.turn);
        return <button type="button" key={thread.id} data-id={thread.id} className={`gxd-row${thread.id === activeId ? " is-active" : ""}${busy ? " is-busy" : ""}`} onClick={() => openThread(thread.id)}>
          <span className="gxd-row-title">{thread.title}</span>
          {busy ? <span className="gxd-spinner" aria-hidden="true" /> : <span className="gxd-row-more" aria-hidden="true"><GenyxoIcon name="more" size={15} /></span>}
        </button>;
      })}
    </div>
    <div className="gxd-side-foot"><button type="button" className="gxd-nav-item" data-tip={rail ? copy.menu : undefined} onClick={() => flash(fill(copy.full_only, { name: copy.menu }))}><GenyxoIcon name="menu" size={18} /><span>{copy.menu}</span></button></div>
  </aside>;

  const scale = layout.compact ? 1 : layout.scale;
  return <div ref={host} className="gxd-host" style={{ height: layout.height * scale }}
    onPointerDownCapture={event => { markInteraction(); pressSound(event); }} onKeyDownCapture={markInteraction}>
    <div ref={stage} className={`gxd${layout.compact ? " is-compact" : ""}`} style={{ width: layout.width, height: layout.height, transform: scale === 1 ? undefined : `scale(${scale})` }}>
      {sidebar}
      {layout.compact && drawer && <button type="button" className="gxd-scrim" aria-label={copy.collapse} onClick={() => setDrawer(false)} />}
      <main className="gxd-main">
        <header className="gxd-top">
          {layout.compact && <button type="button" className="gxd-icon-btn" aria-label={copy.collapse} onClick={() => setDrawer(true)}><GenyxoIcon name="menu" size={18} /></button>}
          <div className="gxd-model">
            <span className={`gx-frame-focus gx-focus-model${story === "model" ? " is-on" : ""}`} aria-hidden="true" />
            <button type="button" className={`gxd-model-pill${menu.open ? " is-open" : ""}`} aria-haspopup="listbox" aria-expanded={menu.open} onClick={() => { storyMenu.current = false; setMenu(state => ({ ...state, open: !state.open, query: "" })); }}>
              <span className="gxd-model-logo" key={model.id}><Logo src={model.logo} mono={model.mono} size={20} /></span>
              <span className="gxd-model-name" key={`n-${model.id}`}>{model.name}</span><Chevron open={menu.open} />
            </button>
            {menu.open && <div className="gxd-menu" role="listbox" aria-label={copy.search_models}>
              <div className="gxd-tabs" role="tablist">
                {(["chat", "image", "video"] as const).map(tab => <button type="button" role="tab" aria-selected={menu.tab === tab} key={tab} className={menu.tab === tab ? "is-active" : ""} onClick={() => setMenu(state => ({ ...state, tab }))}>{copy[`tab_${tab}`]}</button>)}
                <span className="gxd-tab-glider" style={{ transform: `translateX(${["chat", "image", "video"].indexOf(menu.tab) * 100}%)` }} />
              </div>
              <label className="gxd-menu-search"><GenyxoIcon name="search" size={15} /><input value={menu.query} placeholder={copy.search_models} onChange={event => setMenu(state => ({ ...state, query: event.target.value }))} /></label>
              <div className="gxd-menu-list" key={menu.tab}>
                {menu.tab === "chat" && !menu.query && <button type="button" role="option" aria-selected={false} className="gxd-option is-auto" onClick={() => { setModelId("gemini-3.5-flash"); setMenu(state => ({ ...state, open: false })); }}>
                  <span className="gxd-auto-mark"><GenyxoIcon name="sparkles" size={15} /></span><span><b>{copy.auto}</b><small>{copy.auto_note}</small></span>
                </button>}
                {menu.tab === "video" && <p className="gxd-menu-empty">{copy.video_empty}</p>}
                {groups.map(group => <div className="gxd-group" key={group}>
                  <span className="gxd-group-label">{group}</span>
                  {menuModels.filter(item => item.provider === group).map(item => <button type="button" role="option" data-id={item.id} aria-selected={item.id === modelId} key={item.id} className={`gxd-option${item.id === modelId ? " is-selected" : ""}`}
                    onClick={() => { setModelId(item.id); setMenu(state => ({ ...state, open: false })); }}>
                    <Logo src={item.logo} mono={item.mono} size={16} /><span>{item.name}</span>{item.id === modelId && <Check />}
                  </button>)}
                </div>)}
              </div>
            </div>}
          </div>
          <div className="gxd-top-end">
            <a className="gxd-credits" href="#products"><GenyxoIcon name="sparkles" size={14} /><b>2,480</b><span>{copy.credits}</span><em>{copy.add_credits}</em></a>
            <span className="gxd-me" aria-hidden="true">G</span>
          </div>
        </header>

        {active ? <>
          <div ref={messages} className="gxd-messages" data-lenis-prevent={scrollable ? "" : undefined} key={active.id}>
            <div className="gxd-thread">{active.turns.map(live => <TurnView retry={start => retry(live.key, start)} key={live.key} live={live} now={now} copy={copy} models={models} action={{ status: actions[active.id] ?? "pending", onAction: status => act(active.id, status) }} />)}</div>
          </div>
          <div className="gxd-dock">{composer}<p className="gxd-disclaimer">{t("chat.disclaimer", "AI is smart, but not perfect. Double-check important info!")}</p></div>
        </> : <div className="gxd-welcome" key="welcome">
          <div className="gxd-orb"><GenyxoOrb size={layout.compact ? 84 : 104} state={typing ? "listening" : "idle"} /></div>
          <h4>{copy.welcome}</h4>
          <p>{copy.welcome_sub}</p>
          {composer}
          <div className="gxd-chips">{copy.chips.map(chip => <button type="button" key={chip.label} onClick={() => { setDraft(chip.prompt); input.current?.focus({ preventScroll: true }); }}><GenyxoIcon name={chip.icon} size={15} />{chip.label}</button>)}</div>
        </div>}

        {voice && <VoiceScene onPreview={name => flash(fill(copy.full_only, { name }))} copy={copy} closing={voice.closing} origin={voice.origin} compact={layout.compact} onEnd={() => closeVoice()} />}
        {hint && <div className="gxd-hint" key={hint.id} role="status"><span>{hint.text}</span><a href="/chat">{copy.open_chat}<HomeArrow /></a></div>}
      </main>
      <div className={`gxd-ghost${ghost.on ? " is-on" : ""}`} style={{ transform: `translate3d(${ghost.x}px, ${ghost.y}px, 0)` }} aria-hidden="true">
        {ghost.press > 0 && <span className="gxd-ghost-ripple" key={ghost.press} />}
        <svg className="gxd-ghost-arrow" key={`a${ghost.press}`} width="22" height="22" viewBox="0 0 22 22"><path d="M4.2 2.6 18 11.1l-6.1 1.3-3 5.6L4.2 2.6Z" /></svg>
      </div>
    </div>
  </div>;
}

function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
