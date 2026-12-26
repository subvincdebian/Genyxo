"use client";
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceIcon, WorkspaceMenu } from "@/shared/ui/workspace";
import { dictationCopy } from "../model/copy";
import { createDictation, type Dictation, type DictationState, type Microphone } from "../model/dictation";
import styles from "./DictationControl.module.css";

const BARS = 56;

function Waveform({ level }: { level: () => number }) {
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const history = Array.from({ length: BARS }, () => 0);
    const bars = Array.from(root.current?.children ?? []) as HTMLElement[];
    const timer = setInterval(() => {
      history.push(level());
      history.shift();
      bars.forEach((bar, index) => { bar.style.transform = `scaleY(${Math.max(0.1, history[index])})`; });
    }, 70);
    return () => clearInterval(timer);
  }, [level]);
  return <span ref={root} className={styles.wave} aria-hidden="true">{Array.from({ length: BARS }, (_, index) => <i key={index} />)}</span>;
}

export function DictationControl({ hidden, disabled, onText }: { hidden: boolean; disabled: boolean; onText: (text: string) => void }) {
  const { lang } = useLanguage();
  const [state, setState] = useState<DictationState>("idle");
  const [progress, setProgress] = useState({ seconds: 0, quiet: false });
  const [microphones, setMicrophones] = useState<{ items: Microphone[]; active: string }>({ items: [], active: "" });
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [dictation, setDictation] = useState<Dictation | null>(null);
  const latest = useRef({ onText, lang });
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => { latest.current = { onText, lang }; });
  useEffect(() => () => dictation?.dispose(), [dictation]);
  const open = state !== "idle";
  useEffect(() => { if (open) panel.current?.focus(); }, [open]);

  const begin = () => {
    const next = dictation ?? createDictation({
      onState: (value) => {
        setState(value);
        if (value === "starting") setProgress({ seconds: 0, quiet: false });
        if (value === "idle") { setMenu(null); requestAnimationFrame(() => trigger.current?.focus()); }
      },
      onText: (text) => latest.current.onText(text),
      onError: (failure) => {
        const message = dictationCopy(failure, latest.current.lang);
        document.dispatchEvent(new CustomEvent("genyxo:workspace-notify", {
          detail: { message, type: "error" },
        }));
      },
      onProgress: (value) => setProgress((current) => current.seconds === value.seconds && current.quiet === value.quiet ? current : value),
      onMicrophones: (items, active) => setMicrophones({ items, active }),
    });
    setDictation(next);
    next.toggle();
  };
  const label = (key: Parameters<typeof dictationCopy>[0]) => dictationCopy(key, lang);
  const { seconds, quiet } = progress;
  return <>
    <button ref={trigger} hidden={hidden} disabled={disabled} type="button" className="voice-btn" id="voiceBtn" aria-label={label("dictate")} title={label("dictate")} onClick={begin}><WorkspaceIcon name="mic" /></button>
    {open && dictation && <div ref={panel} className={styles.panel} role="group" tabIndex={-1} aria-label={label("dictation")} onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dictation.cancel(); }
      else if (event.key === "Enter" && event.target === panel.current) { event.preventDefault(); dictation.stop(); }
    }}>
      <button type="button" className={styles.button} aria-label={label("cancel")} title={label("cancel")} onClick={dictation.cancel}><WorkspaceIcon name="close" /></button>
      {state === "listening" && !quiet && <Waveform level={dictation.level} />}
      {(state !== "listening" || quiet) && <span className={styles.status} role="status">{label(state === "transcribing" ? "transcribing" : quiet ? "quiet" : "starting")}</span>}
      {state === "listening" && <time>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</time>}
      {state === "listening" && microphones.items.length > 1 && <button type="button" className={styles.button} aria-label={label("choose")} title={label("choose")} aria-haspopup="menu" aria-expanded={Boolean(menu)} onClick={(event) => setMenu(menu ? null : event.currentTarget)}><WorkspaceIcon name="mic" /></button>}
      <button type="button" className={`${styles.button} ${styles.finish}`} disabled={state !== "listening"} aria-label={label("finish")} title={label("finish")} onClick={dictation.stop}>{state === "listening" ? <WorkspaceIcon name="check" /> : <span className={styles.spinner} />}</button>
    </div>}
    {menu && <WorkspaceMenu trigger={menu} placement="auto" onClose={() => setMenu(null)}>
      {microphones.items.map((item) => <button key={item.id} type="button" role="menuitemradio" aria-checked={item.id === microphones.active} onClick={() => { setMenu(null); dictation?.choose(item.id); }}><WorkspaceIcon name="mic" size={17} />{item.label}{item.id === microphones.active && <WorkspaceIcon name="check" size={15} />}</button>)}
    </WorkspaceMenu>}
  </>;
}
