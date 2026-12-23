"use client";
import { VOICE_OPTIONS } from "@/shared/lib/voice-catalog";
import { Select } from "@/shared/ui/Select";
import { SafeImage } from "@/shared/ui/SafeImage";
import { useEffect, useState, type CSSProperties } from "react";
import { GenyxoIcon } from "@/shared/ui/genyxo-icons";
import { GenyxoOrb, type OrbState } from "@/shared/ui/GenyxoOrb";
import type { DemoCopy } from "../model/workspace-demo-script";

// Cinematic scenes inside the landing workspace preview: a live voice call and
// a plugin action waiting for confirmation. Both are self-running replicas;
// nothing is recorded or sent.

export type ActionStatus = "pending" | "running" | "done" | "cancelled";

const BARS = 34;
const VOICE = { listen: 600, userChar: 46, think: 900, replyChar: 34 };

function useClock(active: boolean) {
  const [time, setTime] = useState(0);
  useEffect(() => {
    if (!active) return;
    const start = performance.now();
    let frame = 0, last = 0;
    const tick = (now: number) => {
      if (now - last > 33) { last = now; setTime(now - start); }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active]);
  return time;
}

const demoVoices = VOICE_OPTIONS.filter(option => option.featured);

export function VoiceScene({ copy, closing, origin, compact, onEnd, onPreview }: { onPreview: (name: string) => void; copy: DemoCopy; closing: boolean; origin: { x: number; y: number }; compact: boolean; onEnd: () => void }) {
  const [reduced] = useState(() => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const raw = useClock(!reduced && !closing);
  const t = reduced ? 1e9 : raw;
  const [muted, setMuted] = useState(false);
  const [voice, setVoice] = useState("Kore");
  const hue = [...voice].reduce((sum, char) => sum + char.charCodeAt(0) * 7, 0) % 360;
  const userEnd = VOICE.listen + copy.live.user.length * VOICE.userChar;
  const speakStart = userEnd + VOICE.think;
  const speakEnd = speakStart + copy.live.reply.length * VOICE.replyChar;
  const phase: OrbState = muted ? "muted" : t < VOICE.listen ? "idle" : t < userEnd ? "listening" : t < speakStart ? "thinking" : t < speakEnd ? "speaking" : "listening";
  const userText = copy.live.user.slice(0, Math.max(0, Math.floor((t - VOICE.listen) / VOICE.userChar)));
  const replyText = copy.live.reply.slice(0, Math.max(0, Math.floor((t - speakStart) / VOICE.replyChar)));
  const s = t / 1000;
  const level = phase === "speaking" ? .45 + .35 * Math.abs(Math.sin(s * 7.3) * Math.cos(s * 3.1)) + .15 * Math.sin(s * 19)
    : phase === "listening" && t < userEnd ? .18 + .22 * Math.abs(Math.sin(s * 9.1) * Math.sin(s * 2.3))
      : phase === "thinking" ? .08 : .04;
  const label = muted ? copy.live.muted : phase === "speaking" ? copy.live.speaking : phase === "thinking" ? copy.live.thinking : copy.live.listening;
  const seconds = Math.floor(t / 1000);
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  return <section className={`gxd-voice${closing ? " is-closing" : ""}${compact ? " is-compact" : ""}`} data-phase={phase} style={{ "--ox": `${origin.x}px`, "--oy": `${origin.y}px` } as CSSProperties} aria-label={copy.live.title}>
    <div className="gxd-voice-sky" aria-hidden="true"><i /><i /><i /></div>
    <header className="gxd-voice-top">
      <span className="gxd-voice-model"><SafeImage src="/images/models/gemini.svg" width="18" height="18" style={{ width: 18, height: 18 }} alt="" />{copy.live.title}</span>
      <span className="gxd-voice-clock"><i aria-hidden="true" />{reduced ? "00:12" : clock}</span>
    </header>
    <div className="gxd-voice-stage">
      <div className="gxd-voice-orb" style={{ "--lvl": level.toFixed(3) } as CSSProperties}>
        <span className="gxd-voice-ring" aria-hidden="true" /><span className="gxd-voice-ring is-2" aria-hidden="true" />
        <GenyxoOrb size={compact ? 124 : 210} state={phase} level={level} logo={false} />
      </div>
      <span className="gxd-voice-state" key={label}>{label}</span>
      <div className="gxd-wave" aria-hidden="true">
        {Array.from({ length: BARS }, (_, index) => {
          const center = 1 - Math.abs(index - (BARS - 1) / 2) / (BARS / 2);
          const wobble = .55 + .45 * Math.sin(s * 8 + index * .7) * Math.cos(s * 3.3 + index * .23);
          return <i key={index} style={{ transform: `scaleY(${(.08 + level * 2.1 * center * wobble).toFixed(3)})` }} />;
        })}
      </div>
      <div className="gxd-captions" aria-live="polite">
        {userText && <p className="is-user">{userText}</p>}
        {replyText && <p className="is-model">{replyText}{replyText.length < copy.live.reply.length && <span className="gxd-caret" aria-hidden="true" />}</p>}
      </div>
    </div>
    <div className="gxd-voice-dock">
      <button type="button" className="gxd-voice-btn is-add" aria-label={copy.add_files} onClick={() => onPreview(copy.add_files)}>
        <GenyxoIcon name="plus" size={20} />
      </button>
      <button type="button" className="gxd-voice-message" onClick={() => onPreview(copy.send)}>{copy.placeholder}</button>
      <div className="gxd-voice-picker" style={{ "--voice-hue": hue } as CSSProperties}>
        <Select variant="glass" aria-label={copy.voice} value={voice} onChange={event => setVoice(event.target.value)}>
          {demoVoices.map(option => <option key={option.name} value={option.name}>{option.name}</option>)}
        </Select>
      </div>
      <button type="button" className="gxd-voice-btn" onClick={() => onPreview(copy.live.camera)} data-tip={copy.live.camera} aria-label={copy.live.camera}><GenyxoIcon name="video-off" size={19} /></button>
      <button type="button" className="gxd-voice-btn" onClick={() => onPreview(copy.live.screen)} data-tip={copy.live.screen} aria-label={copy.live.screen}><GenyxoIcon name="screen" size={19} /></button>
      <button type="button" className={`gxd-voice-btn${muted ? " is-on" : ""}`} data-tip={copy.live.mute} aria-label={copy.live.mute} aria-pressed={muted} onClick={() => setMuted(value => !value)}><GenyxoIcon name={muted ? "mic-off" : "mic"} size={19} /></button>
      <button type="button" className="gxd-voice-btn is-end" onClick={onEnd} aria-label={copy.live.end}>
        <GenyxoIcon name="close" size={19} />
      </button>
    </div>
  </section>;
}

export function ActionCard({ block, status, copy, onConfirm, onCancel }: {
  block: { to: string[]; subject: string; body: string }; status: ActionStatus; copy: DemoCopy; onConfirm: () => void; onCancel: () => void;
}) {
  const badge = { pending: copy.action.pending, running: copy.action.running, done: copy.action.done, cancelled: copy.action.cancelled }[status];
  return <div className="gxd-actionwrap">
    <article className="gxd-action" data-status={status}>
      <span className="gxd-action-sheen" aria-hidden="true" />
      <header className="gxd-action-head">
        <span className="gxd-action-mark"><SafeImage src="/images/plugins/gmail.svg" width="20" height="20" style={{ width: 20, height: 20 }} alt="" />{status === "running" && <i className="gxd-action-fly" aria-hidden="true"><GenyxoIcon name="mail" size={14} /></i>}</span>
        <span className="gxd-action-heading"><strong>{copy.action.title}</strong><small>{copy.action.via}</small></span>
        <span className="gxd-action-badge" key={status}>{status === "running" && <i className="gxd-spinner" aria-hidden="true" />}{status === "done" && <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path className="gxd-draw" pathLength={1} d="m5 10.5 3.2 3L15 6.5" /></svg>}{badge}</span>
      </header>
      <dl className="gxd-action-fields">
        <div><dt>{copy.action.to}</dt><dd className="gxd-recipients">{block.to.map(person => <span key={person}><i>{person.slice(0, 1).toUpperCase()}</i>{person}</span>)}</dd></div>
        <div><dt>{copy.action.subject}</dt><dd>{block.subject}</dd></div>
      </dl>
      <div className="gxd-action-body">{block.body}</div>
      {status === "pending" && <footer className="gxd-action-buttons">
        <button type="button" className="gxd-action-cancel" onClick={onCancel}>{copy.action.cancel}</button>
        <button type="button" className="gxd-action-confirm" onClick={onConfirm}>{copy.action.confirm}<GenyxoIcon name="mail" size={15} /></button>
      </footer>}
      {status === "running" && <div className="gxd-action-progress" aria-hidden="true"><i /></div>}
      {status === "done" && <footer className="gxd-action-sent">{copy.action.sent}</footer>}
    </article>
    {(status === "done" || status === "cancelled") && <p className="gxd-p gxd-action-after">{status === "done" ? copy.action.after : copy.action.cancelled_after}</p>}
  </div>;
}
