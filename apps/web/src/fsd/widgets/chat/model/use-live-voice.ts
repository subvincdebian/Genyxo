"use client";
import { useEffect } from "react";
import { workspaceRequest } from "@/features/workspace";
import { conversationKey, useConversationStore } from "@/features/conversation/model/conversation-store";
import { useLanguage } from "@/shared/i18n";
import { usePlatformStore } from "@/shared/model/platform-store";
import { moveOptimisticTurn } from "../lib/account-chat-stream";
import { chatRequest } from "./use-answer-actions";

type LiveEvent = { type: "reply" | "turn"; user: string; markdown: string };
type SavedTurn = { conversationId?: number; userMessageId?: number; messageId?: number };
type Turn = { key: string; userId: string; answerId: string };

export function useLiveVoice(projectId: { readonly current: number | null }) {
  const { t } = useLanguage();
  useEffect(() => {
    let turn: Turn | null = null;
    let saving = Promise.resolve();
    let chat: string | null = null;
    const begin = (user: string): Turn => {
      const store = useConversationStore.getState();
      const id = crypto.randomUUID();
      const next = { key: conversationKey(store.activeConversationId), userId: `user-${id}`, answerId: `assistant-${id}` };
      const createdAt = new Date().toISOString();
      if (user) store.appendMessage(next.key, { id: next.userId, role: "user", content: user, createdAt });
      store.appendMessage(next.key, { id: next.answerId, role: "assistant", content: "", createdAt, isStreaming: true });
      return next;
    };
    const save = async (saved: Turn, user: string, markdown: string) => {
      const fresh = saved.key === conversationKey(null);
      const conversationId = fresh ? chat : saved.key;
      try {
        const result = await chatRequest<SavedTurn>("voice/turn", {
          ...(conversationId ? { conversationId: Number(conversationId) } : projectId.current ? { projectId: projectId.current } : {}),
          user,
          assistant: markdown,
        });
        const id = result.conversationId ? String(result.conversationId) : conversationId;
        if (fresh && id) {
          useConversationStore.setState((state) => {
            const messagesByConversation = moveOptimisticTurn(state.messagesByConversation, saved.key, id, saved.userId, saved.answerId);
            return messagesByConversation ? { messagesByConversation, activeConversationId: state.activeConversationId ?? id } : state;
          });
          if (!chat) void workspaceRequest(`conversations/${id}/title-generation`, { method: "POST", body: "{}" }).then(() => document.dispatchEvent(new CustomEvent("genyxo:workspace-refresh")), () => undefined);
          chat = id;
        }
        const store = useConversationStore.getState();
        const key = id ?? saved.key;
        if (result.messageId) store.updateMessage(key, saved.answerId, () => ({ serverId: String(result.messageId) }));
        if (result.userMessageId) store.updateMessage(key, saved.userId, () => ({ serverId: String(result.userMessageId) }));
        document.dispatchEvent(new CustomEvent("genyxo:workspace-refresh"));
      } catch {
        usePlatformStore.getState().pushToast(t("chat.voice_unsaved", "This voice reply couldn't be saved to the chat."), "error");
      }
    };
    const receive = (event: Event) => {
      const { type, user, markdown } = (event as CustomEvent<LiveEvent>).detail;
      if (!markdown) return;
      const spoken = user.trim();
      if (!turn) {
        if (useConversationStore.getState().activeConversationId !== chat) chat = null;
        turn = begin(spoken);
      }
      const current = turn;
      const done = type === "turn";
      useConversationStore.getState().updateMessage(current.key, current.answerId, () => ({ content: markdown, isStreaming: !done }));
      if (!done) return;
      turn = null;
      saving = saving.then(() => save(current, spoken, markdown));
    };
    document.addEventListener("genyxo:voice-live", receive);
    return () => document.removeEventListener("genyxo:voice-live", receive);
  }, [projectId, t]);
}
