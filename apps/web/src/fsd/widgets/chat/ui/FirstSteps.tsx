"use client";
import { useState, type ReactNode } from "react";
import { useWorkspace } from "@/features/workspace";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { LONGEST_ABOUT, pickExamples, readFirstSteps, saveFirstSteps, type FirstSteps as Saved } from "../model/first-steps";
import { firstStepsCopy, topics, type Topic } from "../model/first-steps-copy";
import styles from "./FirstSteps.module.css";

type Length = "short" | "full";

function Card({ title, aside, closeLabel, onClose, children }: { title: string; aside?: string; closeLabel: string; onClose: () => void; children: ReactNode }) {
  return (
    <section className={styles.card} aria-label={title}>
      <header className={styles.head}>
        <h2>{title}</h2>
        {aside && <small>{aside}</small>}
        <button type="button" className={styles.close} aria-label={closeLabel} title={closeLabel} onClick={onClose}>
          <WorkspaceIcon name="close" size={16} />
        </button>
      </header>
      {children}
    </section>
  );
}

function Questions({ userId, onExample }: { userId: number; onExample: (text: string) => void }) {
  const { preferences, request, refresh, notify } = useWorkspace();
  const copy = firstStepsCopy[useLanguage().lang];
  const [saved, setSaved] = useState<Saved>(() => readFirstSteps(userId));
  const [step, setStep] = useState(1);
  const [topic, setTopic] = useState<Topic | null>(null);
  const [length, setLength] = useState<Length | null>(null);
  const [about, setAbout] = useState("");
  const keep = (next: Saved) => {
    saveFirstSteps(userId, next);
    setSaved(next);
  };
  if (saved.step === "closed") return null;
  if (saved.step === "examples" || preferences.customInstructions?.trim())
    return (
      <Card title={copy.examplesTitle} closeLabel={copy.hideExamples} onClose={() => keep({ ...saved, step: "closed" })}>
        <div className={styles.list}>
          {pickExamples(copy.examples, saved.topic).map((text) => (
            <button key={text} type="button" onClick={() => onExample(text)}>{text}</button>
          ))}
        </div>
      </Card>
    );

  const finish = (words: string) => {
    keep({ step: "examples", topic });
    const customInstructions = [
      topic && copy.useFor.replace("{topic}", copy.topics[topic].toLowerCase()),
      length && (length === "short" ? copy.answerShort : copy.answerFull),
      words.trim() && copy.aboutLine.replace("{text}", () => words.trim()),
    ].filter(Boolean).join("\n");
    if (!customInstructions) return;
    request("preferences", { method: "PATCH", body: JSON.stringify({ customInstructions }) }).then(
      () => refresh(),
      () => notify(copy.failed, "error"),
    );
  };
  const card = { closeLabel: copy.close, aside: copy.step.replace("{n}", String(step)), onClose: () => keep({ step: "closed", topic: null }) };
  if (step === 1)
    return (
      <Card key={1} title={copy.title1} {...card}>
        <div className={styles.chips}>
          {topics.map((id) => (
            <button key={id} type="button" onClick={() => { setTopic(id); setStep(2); }}>{copy.topics[id]}</button>
          ))}
          <button type="button" className={styles.skip} onClick={() => setStep(2)}>{copy.skip}</button>
        </div>
      </Card>
    );
  if (step === 2)
    return (
      <Card key={2} title={copy.title2} {...card}>
        <div className={styles.chips}>
          {(["short", "full"] as const).map((id) => (
            <button key={id} type="button" onClick={() => { setLength(id); setStep(3); }}>{copy[id]}</button>
          ))}
          <button type="button" className={styles.skip} onClick={() => setStep(3)}>{copy.skip}</button>
        </div>
      </Card>
    );
  return (
    <Card key={3} title={copy.title3} {...card}>
      <form className={styles.form} onSubmit={(event) => { event.preventDefault(); finish(about); }}>
        <input autoFocus maxLength={LONGEST_ABOUT} value={about} aria-label={copy.about} placeholder={copy.aboutHint} onChange={(event) => setAbout(event.target.value)} />
        <button type="submit" className={about.trim() ? styles.done : styles.skip}>{about.trim() ? copy.done : copy.skip}</button>
      </form>
      <p className={styles.note}>{copy.note}</p>
    </Card>
  );
}

export function FirstSteps({ onExample }: { onExample: (text: string) => void }) {
  const { conversations, loading, error, userId, activeProjectId } = useWorkspace();
  if (loading || error || userId === null || activeProjectId !== null || conversations.length > 0) return null;
  return <Questions key={userId} userId={userId} onExample={onExample} />;
}
