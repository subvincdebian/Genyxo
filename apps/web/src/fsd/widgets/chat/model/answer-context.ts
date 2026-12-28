import { createContext, useContext, type ReactNode } from "react";
import { findPreviousVersion } from "@/features/conversation/model/code-lines";
import { conversationKey, useConversationStore } from "@/features/conversation/model/conversation-store";

export const AnswerId = createContext<string | null>(null);
export const AnswerMap = createContext<((data: unknown) => ReactNode) | null>(null);

export function useEarlierCode() {
  const id = useContext(AnswerId);
  return (code: string, language: string, name: string) => {
    if (!id) return null;
    const { activeConversationId, messagesByConversation } = useConversationStore.getState();
    const messages = messagesByConversation[conversationKey(activeConversationId)] ?? [];
    const end = messages.findIndex((message) => message.id === id);
    const earlier = messages.slice(0, Math.max(0, end)).flatMap((message) => (message.role === "assistant" ? [message.content] : []));
    return earlier.length ? findPreviousVersion(code, language, name.split("/").at(-1) ?? "", earlier) : null;
  };
}
