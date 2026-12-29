"use client";

import { useEffect, useMemo, useRef, type UIEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { ChatMessageItem } from "@/features/conversation/model/conversation-store";
import type { ChatModelOption } from "@/entities/chat-model";
import { useLanguage } from "@/shared/i18n";
import { originalId } from "../model/use-answer-actions";
import styles from "./chat-state.module.css";
import { AnswerId } from "../model/answer-context";
import { AnswerMessage, QuestionMessage, type MessageActions } from "./ChatMessages";
import { describeModel } from "./ModelPicker";

export interface VirtualizedMessageListProps {
  messages: ChatMessageItem[];
  models: readonly ChatModelOption[];
  actions: MessageActions;
  answering?: boolean;
  className?: string;
  olderLabel?: string;
  onOlder?: () => Promise<void>;
}

export function VirtualizedMessageList({
  messages,
  models,
  actions,
  answering = false,
  className,
  olderLabel,
  onOlder,
}: VirtualizedMessageListProps) {
  const { t } = useLanguage();
  const describe = useMemo(() => {
    const known = new Map<string, ChatModelOption>();
    return (id: string) => {
      const found = known.get(id) ?? describeModel(models, id);
      known.set(id, found);
      return found;
    };
  }, [models]);
  const parentRef = useRef<HTMLDivElement | null>(null);

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 120,
    overscan: 6,
  });

  const opened = useRef(false);
  const loadingOlder = useRef(false);
  const showOlder = () => {
    if (!onOlder || loadingOlder.current) return;
    loadingOlder.current = true;
    const element = parentRef.current;
    const from = element ? element.scrollHeight - element.scrollTop : 0;
    void onOlder().finally(() =>
      requestAnimationFrame(() => {
        if (element) element.scrollTop = element.scrollHeight - from;
        loadingOlder.current = false;
      }),
    );
  };
  const nearTop = (event: UIEvent<HTMLDivElement>) => {
    if (olderLabel && opened.current && event.currentTarget.scrollTop < 240) showOlder();
  };
  const older = olderLabel ? <div className={styles.older}><button type="button" className={styles.button} onClick={showOlder}>{olderLabel}</button></div> : null;

  useEffect(() => {
    if (messages.length === 0) return;
    const el = parentRef.current;
    if (!el) return;
    const nearBottom = !opened.current || el.scrollHeight - el.scrollTop - el.clientHeight < 220;
    if (!nearBottom) return;
    let frame = 0;
    let left = opened.current ? 1 : 12;
    const pin = () => {
      el.scrollTop = el.scrollHeight;
      left -= 1;
      if (left > 0) frame = requestAnimationFrame(pin);
      else opened.current = true;
    };
    const release = () => {
      cancelAnimationFrame(frame);
    };
    const leave = () => {
      opened.current = true;
      release();
    };
    pin();
    el.addEventListener("wheel", leave, { passive: true, once: true });
    el.addEventListener("touchstart", leave, { passive: true, once: true });
    return () => {
      release();
      el.removeEventListener("wheel", leave);
      el.removeEventListener("touchstart", leave);
    };
  }, [messages]);

  const latest = messages.findLast((message) => message.role === "assistant")?.id;
  const variants = new Map<string, number>();
  for (const message of messages) {
    if (message.role === "assistant" && message.alternativeTo) variants.set(message.alternativeTo, (variants.get(message.alternativeTo) ?? 0) + 1);
  }
  const renderMessageCard = (message: ChatMessageItem, still = false) => {
    if (message.role === "user") return <QuestionMessage message={message} still={still} actions={actions} />;
    return (
      <AnswerId.Provider value={message.id}>
        <AnswerMessage
          message={message}
          latest={message.id === latest}
          still={still}
          canCompare={variants.has(originalId(message))}
          model={message.model ? describe(message.model) : null}
          actions={actions}
        />
      </AnswerId.Provider>
    );
  };
  const pending = answering ? (
    <div className="message bot-message gx-pending-reply" data-activity={t("chat.still_answering_label", "Still answering")}>
      <div className="message-content"><div className="chat-loader" aria-label={t("chat.still_answering", "AI is still answering")} /></div>
    </div>
  ) : null;

  if (messages.length <= 50) {
    return (
      <div
        ref={parentRef}
        onScroll={nearTop}
        role="log"
        aria-live="polite"
        aria-label="Conversation messages"
        className={
          className ??
          "gx:flex-1 gx:overflow-y-auto gx:px-4 gx:py-6"
        }
      >
        <div className="gx:mx-auto gx:flex gx:w-full gx:max-w-3xl gx:flex-col gx:gap-5">
          {older}
          {messages.map((message) => (
            <div key={message.id} className="gx:w-full">
              {renderMessageCard(message)}
            </div>
          ))}
          {pending}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={parentRef}
      onScroll={nearTop}
      role="log"
      aria-live="polite"
      aria-label="Conversation messages"
      className={
        className ??
        "gx:flex-1 gx:overflow-y-auto gx:px-4 gx:py-6"
      }
    >
      {older}
      <div
        className="gx:relative gx:mx-auto gx:w-full gx:max-w-3xl"
        style={{ height: `${virtualizer.getTotalSize()}px` }}
      >
        {virtualizer.getVirtualItems().map((virtualItem) => {
          const message = messages[virtualItem.index];
          if (!message) return null;
          return (
            <div
              key={message.id}
              data-index={virtualItem.index}
              ref={virtualizer.measureElement}
              className="gx:absolute gx:left-0 gx:top-0 gx:w-full gx:pb-5"
              style={{ transform: `translateY(${virtualItem.start}px)` }}
            >
              {renderMessageCard(message, true)}
            </div>
          );
        })}
      </div>
      {pending}
    </div>
  );
}
