"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useLanguage } from "@/shared/i18n";
import { safeMarkdown } from "@/shared/lib/safe-markdown";
import { remoteCopy } from "../model/copy";
import { connect, forgetRemote, keepCode, leaveRemote, readRemote, RemoteFailure, sendRemote, type RemoteCommand, type RemoteMessage, type RemoteShown, type RemoteStep } from "../model/remote";
import styles from "./remote-page.module.css";

const PERIOD = 2_000;
type Phase = "connecting" | "live" | "sign-in" | "ended" | "failed";
type Copy = (key: string) => string;

function Answer({ text }: { text: string }) {
  const html = useMemo(() => safeMarkdown(text), [text]);
  return <div className={styles.answer} dangerouslySetInnerHTML={{ __html: html }} />;
}

function Step({ step, sent, disabled, c, onDecide }: { step: RemoteStep; sent: boolean; disabled: boolean; c: Copy; onDecide: (type: "approve" | "reject", step: string) => void }) {
  const kind = step.tool === "run" ? "stepRun" : step.tool === "edit" || step.tool === "write" ? "stepEdit" : "stepOther";
  if (!step.asking) return <p className={styles.step} data-state={step.state}><span>{c(kind)}</span><code>{step.label}</code></p>;
  return <section className={styles.ask} aria-label={c("waiting")}>
    <header><strong>{c(kind)}</strong><code>{step.label}</code></header>
    {step.detail && step.detail !== step.label && <pre tabIndex={0}>{step.detail}</pre>}
    <div>{sent ? <p role="status">{c("sent")}</p> : <>
      <button type="button" disabled={disabled} onClick={() => onDecide("reject", step.id)}>{c("deny")}</button>
      <button type="button" className={styles.primary} disabled={disabled} onClick={() => onDecide("approve", step.id)}>{c("allow")}</button>
    </>}</div>
  </section>;
}

function Message({ message, decided, disabled, c, onDecide }: { message: RemoteMessage; decided: ReadonlySet<string>; disabled: boolean; c: Copy; onDecide: (type: "approve" | "reject", step: string) => void }) {
  return <li className={message.role === "user" ? styles.user : undefined}>
    {message.text && (message.role === "user" ? <p>{message.text}</p> : <Answer text={message.text} />)}
    {message.steps.map((step) => <Step key={step.id} step={step} sent={decided.has(step.id)} disabled={disabled} c={c} onDecide={onDecide} />)}
  </li>;
}

export function RemotePage({ id }: { id: string }) {
  const { lang } = useLanguage();
  const c = useMemo(() => remoteCopy(lang), [lang]);
  const [phase, setPhase] = useState<Phase>("connecting");
  const [shown, setShown] = useState<RemoteShown | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<"notSent" | null>(null);
  const [decided, setDecided] = useState<ReadonlyMap<string, string | null>>(new Map());
  const [waiting, setWaiting] = useState<readonly Readonly<{ id: string; text: string; count: number }>[]>([]);
  const poll = useRef<() => void>(() => undefined);
  const list = useRef<HTMLElement>(null);
  const pinned = useRef(true);

  useEffect(() => {
    const control = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    let failures = 0;
    const next = (wait: number) => {
      clearTimeout(timer);
      if (!control.signal.aborted && document.visibilityState === "visible") timer = setTimeout(() => void read(), wait);
    };
    const read = async () => {
      if (busy || control.signal.aborted) return;
      busy = true;
      try {
        const value = await readRemote(id, AbortSignal.any([control.signal, AbortSignal.timeout(15_000)]));
        if (control.signal.aborted) return;
        failures = 0;
        setShown(value);
        setPhase("live");
      } catch (error) {
        if (control.signal.aborted) return;
        const reason = error instanceof RemoteFailure ? error.reason : "network";
        if (reason === "ended") { forgetRemote(id); setPhase("ended"); return; }
        if (reason === "sign-in") { setPhase("sign-in"); return; }
        failures += 1;
        if (failures > 2) setShown((value) => value && { ...value, view: null });
        setPhase((value) => value === "connecting" ? "failed" : value);
      } finally { busy = false; }
      next(Math.min(PERIOD * (failures + 1), 10_000));
    };
    poll.current = () => next(0);
    const wake = () => next(0);
    document.addEventListener("visibilitychange", wake);
    keepCode(id);
    connect(id).then(read, (error: unknown) => {
      if (control.signal.aborted) return;
      const reason = error instanceof RemoteFailure ? error.reason : "network";
      setPhase(reason === "ended" || reason === "sign-in" ? reason : "failed");
    });
    return () => { control.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange", wake); };
  }, [attempt, id]);

  const view = shown?.view ?? null;
  const users = view?.messages.filter((message) => message.role === "user") ?? [];
  const refused = view?.refused ?? null;
  const pending = waiting.filter((item) => item.id !== refused && !users.some((message, index) => index >= item.count && message.text === item.text));
  const length = view?.messages.length ?? 0;
  const last = view?.messages.at(-1);
  useEffect(() => {
    const element = list.current;
    if (element && pinned.current) element.scrollTop = element.scrollHeight;
  }, [length, last?.text, last?.steps.length, pending.length]);

  const send = useCallback(async (command: RemoteCommand) => {
    setNotice(null);
    try {
      const key = await sendRemote(id, command);
      poll.current();
      return key;
    } catch (error) {
      if (error instanceof RemoteFailure && error.reason === "ended") { forgetRemote(id); setPhase("ended"); }
      else if (error instanceof RemoteFailure && error.reason === "sign-in") setPhase("sign-in");
      else setNotice("notSent");
      return null;
    }
  }, [id]);
  const decide = useCallback((type: "approve" | "reject", step: string) => {
    setDecided((now) => new Map(now).set(step, null));
    void send({ type, step }).then((key) => setDecided((now) => {
      const next = new Map(now);
      if (key) next.set(step, key);
      else next.delete(step);
      return next;
    }));
  }, [send]);
  const undone = refused !== null && [...decided.values()].includes(refused);
  const sentSteps = useMemo(() => new Set([...decided].flatMap(([step, key]) => key !== null && key === refused ? [] : [step])), [decided, refused]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    pinned.current = true;
    const key = await send({ type: "message", text });
    if (key) {
      setWaiting((now) => [...now, { id: key, text, count: users.length }]);
      setDraft("");
    }
    setSending(false);
  }

  if (phase !== "live" || !shown) {
    const ended = phase === "ended";
    return <main className={styles.page}><div className={styles.gate} role="status">
      {phase === "connecting" && <><i className={styles.loader} aria-hidden="true" /><p>{c("connecting")}</p></>}
      {phase === "sign-in" && <><h1>{c("signInTitle")}</h1><p>{c("signInText")}</p><Link className={styles.primary} href={`/sign-in?next=${encodeURIComponent(`/remote/${id}`)}`}>{c("signIn")}</Link></>}
      {ended && <><h1>{c("endedTitle")}</h1><p>{c("endedText")}</p></>}
      {phase === "failed" && <><p>{c("failed")}</p><button type="button" className={styles.primary} onClick={() => { setPhase("connecting"); setAttempt((value) => value + 1); }}>{c("retry")}</button></>}
    </div></main>;
  }
  const state = !view ? "offline" : view.state;
  const status = { offline: "offline", idle: "online", running: "working", waiting: "waiting" }[state];
  const mode = view?.mode && { ask: "modeAsk", edits: "modeEdits", full: "modeFull", plan: "modePlan" }[view.mode];
  return <main className={styles.page}>
    <header className={styles.head}>
      <div>
        <h1>{shown.title || "Genyxo"}</h1>
        <p data-state={state} role="status">{c(status)}{view?.folder && ` · ${view.folder}`}{mode && ` · ${c(mode)}`}</p>
      </div>
      <button type="button" onClick={() => { void leaveRemote(id); setPhase("ended"); }}>{c("disconnect")}</button>
    </header>
    <section ref={list} className={styles.list} aria-label={c("messages")} tabIndex={0} onScroll={({ currentTarget }) => { pinned.current = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 80; }}>
      {!view && <p className={styles.note}>{c("offlineText")}</p>}
      {view && !length && !pending.length && <p className={styles.note}>{c("empty")}</p>}
      <ol>
        {view?.messages.map((message) => <Message key={message.id} message={message} decided={sentSteps} disabled={!view} c={c} onDecide={decide} />)}
        {view && pending.map((item) => <li key={item.id} className={`${styles.user} ${styles.pending}`}><p>{item.text}</p></li>)}
      </ol>
    </section>
    <form className={styles.composer} onSubmit={(event) => void submit(event)}>
      {(notice || (refused && (waiting.some((item) => item.id === refused) || undone))) && <p role="alert">{c(notice ?? "refused")}</p>}
      <textarea rows={1} maxLength={2_000} value={draft} placeholder={c("write")} aria-label={c("write")} disabled={!view} onChange={(event) => setDraft(event.target.value)} />
      {state === "running" && !draft.trim()
        ? <button type="button" className={styles.primary} onClick={() => void send({ type: "stop" })}>{c("stop")}</button>
        : <button type="submit" className={styles.primary} disabled={!view || !draft.trim() || sending}>{c("send")}</button>}
    </form>
  </main>;
}
