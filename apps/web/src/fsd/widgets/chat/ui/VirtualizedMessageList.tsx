"use client";

import { useEffect, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { ChatMessageItem } from "@/features/conversation/model/conversation-store";
import { StreamingMessageRenderer } from "./StreamingMessageRenderer";

export interface VirtualizedMessageListProps {
  messages: ChatMessageItem[];
  className?: string;
}

export function VirtualizedMessageList({
  messages,
  className,
}: VirtualizedMessageListProps) {
  const parentRef = useRef<HTMLDivElement | null>(null);

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 120,
    overscan: 6,
  });

  useEffect(() => {
    if (messages.length === 0) return;
    const el = parentRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 220;
    if (nearBottom) {
      virtualizer.scrollToIndex(messages.length - 1, { align: "end" });
    }
  }, [messages, virtualizer]);

  return (
    <div
      ref={parentRef}
      role="log"
      aria-live="polite"
      aria-label="Conversation messages"
      className={
        className ??
        "gx:flex-1 gx:overflow-y-auto gx:px-4 gx:py-6 gx:scroll-smooth"
      }
    >
      <div
        className="gx:relative gx:mx-auto gx:w-full gx:max-w-3xl"
        style={{ height: `${virtualizer.getTotalSize()}px` }}
      >
        {virtualizer.getVirtualItems().map((virtualItem) => {
          const message = messages[virtualItem.index];
          if (!message) return null;
          const isUser = message.role === "user";
          return (
            <div
              key={message.id}
              data-index={virtualItem.index}
              ref={virtualizer.measureElement}
              className="gx:absolute gx:left-0 gx:top-0 gx:w-full gx:pb-5"
              style={{ transform: `translateY(${virtualItem.start}px)` }}
            >
              <article
                className={
                  isUser
                    ? "gx:ml-auto gx:max-w-[85%] gx:rounded-2xl gx:border gx:border-gx-border gx:bg-gx-elevated gx:px-4 gx:py-3 gx:text-gx-text"
                    : "gx:w-full gx:px-1 gx:py-1 gx:text-gx-text"
                }
              >
                {isUser ? (
                  <p className="gx:whitespace-pre-wrap gx:text-[15px] gx:leading-7">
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
                  <p role="alert" className="gx:mt-2 gx:text-xs gx:text-gx-danger">
                    {message.error}
                  </p>
                ) : null}
              </article>
            </div>
          );
        })}
      </div>
    </div>
  );
}
