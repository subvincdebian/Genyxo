"use client";

import { useCallback, useState } from "react";
import { createLogger } from "@/shared/lib/logger";

const logger = createLogger("conversation-state");

export interface ConversationSummary {
  id: string;
  publicId?: string;
  title: string;
  updatedAt?: string;
  pinned?: boolean;
}

export function useConversationState(initialConversations: ConversationSummary[] = []) {
  const [conversations, setConversations] = useState<ConversationSummary[]>(initialConversations);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);

  const upsertConversation = useCallback((item: ConversationSummary) => {
    setConversations((prev) => {
      const idx = prev.findIndex((c) => c.id === item.id);
      if (idx === -1) return [item, ...prev];
      const next = [...prev];
      next[idx] = { ...next[idx], ...item };
      return next;
    });
  }, []);

  const renameConversation = useCallback(async (id: string, title: string): Promise<boolean> => {
    const trimmed = title.trim();
    if (!trimmed) return false;
    try {
      const res = await fetch(`/api/chat/conversations/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ title: trimmed }),
      });
      if (!res.ok) return false;
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, title: trimmed } : c)),
      );
      return true;
    } catch (error) {
      logger.warn("Failed to rename conversation", {
        id,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }, []);

  const deleteConversation = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        const res = await fetch(`/api/chat/conversations/${encodeURIComponent(id)}`, {
          method: "DELETE",
          credentials: "include",
        });
        if (!res.ok) return false;
        setConversations((prev) => prev.filter((c) => c.id !== id));
        if (activeId === id) setActiveId(null);
        return true;
      } catch (error) {
        logger.warn("Failed to delete conversation", {
          id,
          error: error instanceof Error ? error.message : String(error),
        });
        return false;
      }
    },
    [activeId],
  );

  return {
    conversations,
    activeId,
    isStreaming,
    setActiveId,
    setIsStreaming,
    setConversations,
    upsertConversation,
    renameConversation,
    deleteConversation,
  };
}
