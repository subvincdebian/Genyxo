"use client";
import { useEffect, useRef } from "react";
import { chatPath } from "@/shared/lib/chat-url";
import { useWorkspace } from "@/features/workspace";
import { loadChat } from "@/features/conversation/model/chat-history";
import { conversationKey, useConversationStore } from "@/features/conversation/model/conversation-store";

export type ChatDraft = { text?: string; files?: File[]; send?: boolean };

export function ChatSync({ onDraft }: { onDraft: (draft: ChatDraft) => void }) {
  const { selectedChatId, activeProjectId } = useWorkspace();
  const activeConversationId = useConversationStore((state) => state.activeConversationId);
  const isStreaming = useConversationStore((state) => state.isStreaming);
  const draft = useRef(onDraft);
  const project = useRef(activeProjectId);
  useEffect(() => { draft.current = onDraft; project.current = activeProjectId; }, [onDraft, activeProjectId]);

  useEffect(() => {
    if (selectedChatId === null) return;
    const id = String(selectedChatId);
    useConversationStore.getState().setActiveConversationId(id);
    void loadChat(id);
  }, [selectedChatId]);

  useEffect(() => {
    const fresh = () => {
      const store = useConversationStore.getState();
      store.setActiveConversationId(null);
      store.setMessages(conversationKey(null), []);
      store.clearAttachments();
    };
    const open = (event: Event) => {
      const id = Number((event as CustomEvent<{ id: number }>).detail?.id);
      if (!id) return;
      useConversationStore.getState().setActiveConversationId(String(id));
      void loadChat(String(id));
    };
    const compose = (event: Event) => draft.current((event as CustomEvent<ChatDraft>).detail || {});
    const ahead = (event: Event) => (event as CustomEvent<{ ids: number[] }>).detail?.ids.slice(0, 2).forEach((id) => void loadChat(String(id)));
    const finished = (event: Event) => {
      const id = String((event as CustomEvent<{ id: number }>).detail?.id || "");
      if (useConversationStore.getState().historyByConversation[id]) void loadChat(id, { force: true });
    };
    document.addEventListener("genyxo:workspace-new", fresh);
    document.addEventListener("genyxo:workspace-select", open);
    document.addEventListener("genyxo:composer-draft", compose);
    document.addEventListener("genyxo:prefetch-chat", ahead);
    document.addEventListener("genyxo:generation-finished", finished);
    return () => {
      document.removeEventListener("genyxo:workspace-new", fresh);
      document.removeEventListener("genyxo:workspace-select", open);
      document.removeEventListener("genyxo:composer-draft", compose);
      document.removeEventListener("genyxo:prefetch-chat", ahead);
      document.removeEventListener("genyxo:generation-finished", finished);
    };
  }, []);

  useEffect(() => {
    if (!activeConversationId || isStreaming || activeConversationId === String(selectedChatId)) return;
    const store = useConversationStore.getState();
    if (!store.messagesByConversation[activeConversationId]?.length) return;
    store.setHistory(activeConversationId, { status: "ready", hasMore: false });
    document.dispatchEvent(new CustomEvent("genyxo:chat-state", { detail: { conversationId: activeConversationId, projectId: project.current } }));
    document.dispatchEvent(new CustomEvent("genyxo:workspace-refresh"));
    void chatPath(Number(activeConversationId)).then((path) => {
      if (path && location.pathname === "/chat" && useConversationStore.getState().activeConversationId === activeConversationId)
        window.history.replaceState(null, "", path);
    });
  }, [activeConversationId, isStreaming, selectedChatId]);
  return null;
}
