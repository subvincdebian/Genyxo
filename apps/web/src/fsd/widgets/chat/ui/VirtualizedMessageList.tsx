"use client";

import { useEffect, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { ChatMessageItem } from "@/features/conversation/model/conversation-store";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import styles from "./chat-state.module.css";
import { StreamingMessageRenderer } from "./StreamingMessageRenderer";

export interface VirtualizedMessageListProps {
  messages: ChatMessageItem[];
  className?: string;
  olderLabel?: string;
  onOlder?: () => Promise<void>;
}

export function VirtualizedMessageList({
  messages,
  className,
  olderLabel,
  onOlder,
}: VirtualizedMessageListProps) {
  const parentRef = useRef<HTMLDivElement | null>(null);

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 120,
    overscan: 6,
  });

  const opened = useRef(false);
  const older = olderLabel && onOlder ? <div className={styles.older}><button type="button" className={styles.button} onClick={() => {
    const element = parentRef.current;
    const from = element ? element.scrollHeight - element.scrollTop : 0;
    void onOlder().then(() => requestAnimationFrame(() => { if (element) element.scrollTop = element.scrollHeight - from; }));
  }}>{olderLabel}</button></div> : null;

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

  const renderMessageCard = (message: ChatMessageItem) => {
    const isUser = message.role === "user";
    return (
      <article
        className={isUser ? "user-message" : "bot-message"}
        style={
          isUser
            ? {
                marginLeft: "auto",
                width: "fit-content",
                maxWidth: "82%",
                padding: "10px 16px",
                borderRadius: "20px 20px 6px 20px",
                border: "1px solid var(--gx-border, rgba(255,255,255,0.1))",
                background: "var(--gx-elevated, rgba(255,255,255,0.06))",
                color: "var(--gx-text, #f3f7f5)",
              }
            : {
                width: "100%",
                padding: "4px 2px",
                color: "var(--gx-text, #f3f7f5)",
              }
        }
      >
        {message.files?.length ? <div className={styles.files}>{message.files.map((name, index) => <span className={styles.file} key={index}><WorkspaceIcon name="file" size={16} /><span>{name}</span></span>)}</div> : null}
        {isUser ? (
          <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: "15px", lineHeight: 1.55 }}>
            {message.content}
          </p>
        ) : (
          <StreamingMessageRenderer
            content={message.content}
            thinking={message.thinking}
            isStreaming={message.isStreaming}
          />
        )}
        {message.error ? (
          <p
            role="alert"
            style={{
              margin: "8px 0 0",
              padding: "8px 12px",
              borderRadius: "10px",
              border: "1px solid rgba(255, 107, 107, 0.35)",
              background: "rgba(255, 107, 107, 0.1)",
              color: "#ff8f8f",
              fontSize: "13px",
              lineHeight: 1.45,
            }}
          >
            {message.error}
          </p>
        ) : null}
      </article>
    );
  };

  if (messages.length <= 50) {
    return (
      <div
        ref={parentRef}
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
        </div>
      </div>
    );
  }

  return (
    <div
      ref={parentRef}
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
              {renderMessageCard(message)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
