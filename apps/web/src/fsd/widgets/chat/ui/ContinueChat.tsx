"use client";
import { useCallback, useSyncExternalStore } from "react";
import { useWorkspace } from "@/features/workspace";
import { useLanguage } from "@/shared/i18n";
import type { Device } from "@/shared/lib/handoff";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { handoffCopy, whenOf } from "../model/handoff-copy";
import { onHandoff, sharedHandoff, useHandoff } from "../model/use-handoff";
import styles from "./FirstSteps.module.css";

type Props = Readonly<{
  onFiles: (files: readonly File[]) => void;
  onNotice: (text: string, tone: "info") => void;
}>;

export function ChatHandoff({ onFiles, onNotice }: Props) {
  const { userId, activeProjectId } = useWorkspace();
  const copy = handoffCopy[useLanguage().lang];
  const receive = useCallback((files: readonly File[], from: Device | null) => {
    if (files.length) onFiles(files);
    if (from) onNotice(copy.draft.replace("{device}", copy.device[from]), "info");
  }, [copy, onFiles, onNotice]);
  useHandoff(userId, activeProjectId, receive);
  return null;
}

export function ContinueChat() {
  const { selectChat } = useWorkspace();
  const { lang } = useLanguage();
  const copy = handoffCopy[lang];
  const chat = useSyncExternalStore(onHandoff, () => sharedHandoff()?.chat ?? null, () => null);
  if (!chat) return null;
  return (
    <section className={`${styles.card} ${styles.resume}`} aria-label={copy.label}>
      <button type="button" className={styles.chat} onClick={() => { sharedHandoff()?.dismiss(); selectChat(chat.id); }}>
        <WorkspaceIcon name={chat.device === "windows" || chat.device === "mac" ? "desktop" : "globe"} size={20} />
        <span>
          <strong>{chat.title || copy.untitled}</strong>
          <small>{copy.device[chat.device]} · {whenOf(chat.at, lang)}</small>
        </span>
        <b>{copy.action}</b>
      </button>
      <button type="button" className={styles.close} aria-label={copy.hide} title={copy.hide} onClick={() => sharedHandoff()?.dismiss()}>
        <WorkspaceIcon name="close" size={16} />
      </button>
    </section>
  );
}
