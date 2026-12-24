"use client";

import { create } from "zustand";

export interface ChatMessageItem {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  thinking?: string;
  model?: string;
  createdAt?: string;
  isStreaming?: boolean;
  error?: string;
  files?: string[];
}

export type ChatHistoryState = { status: "loading" | "ready" | "error"; hasMore: boolean };

export interface PendingAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  file?: File;
  previewUrl?: string;
}

export interface ConversationStoreState {
  activeConversationId: string | null;
  selectedModel: string;
  messagesByConversation: Record<string, ChatMessageItem[]>;
  historyByConversation: Record<string, ChatHistoryState>;
  isStreaming: boolean;
  streamingMessageId: string | null;
  webSearchEnabled: boolean;
  deepResearchEnabled: boolean;
  attachments: PendingAttachment[];

  setActiveConversationId: (id: string | null) => void;
  setSelectedModel: (model: string) => void;
  setMessages: (conversationId: string, messages: ChatMessageItem[]) => void;
  setHistory: (conversationId: string, history: ChatHistoryState) => void;
  appendMessage: (conversationId: string, message: ChatMessageItem) => void;
  startStream: (conversationId: string, messageId: string, model?: string) => void;
  appendStreamDelta: (conversationId: string, messageId: string, delta: string) => void;
  appendThinkingDelta: (conversationId: string, messageId: string, delta: string) => void;
  finishStream: (conversationId: string, messageId: string, error?: string) => void;
  setWebSearchEnabled: (enabled: boolean) => void;
  setDeepResearchEnabled: (enabled: boolean) => void;
  addAttachment: (attachment: PendingAttachment) => void;
  removeAttachment: (id: string) => void;
  clearAttachments: () => void;
}

const NEW_CHAT_KEY = "__new__";

export function conversationKey(id: string | null): string {
  return id || NEW_CHAT_KEY;
}

export const useConversationStore = create<ConversationStoreState>((set) => ({
  activeConversationId: null,
  selectedModel: "google/gemini-3.5-flash-lite",
  messagesByConversation: {},
  historyByConversation: {},
  isStreaming: false,
  streamingMessageId: null,
  webSearchEnabled: false,
  deepResearchEnabled: false,
  attachments: [],

  setActiveConversationId: (id) => set({ activeConversationId: id }),
  setSelectedModel: (model) => set({ selectedModel: model }),

  setMessages: (conversationId, messages) =>
    set((state) => ({
      messagesByConversation: {
        ...state.messagesByConversation,
        [conversationId]: messages,
      },
    })),

  setHistory: (conversationId, history) =>
    set((state) => ({ historyByConversation: { ...state.historyByConversation, [conversationId]: history } })),

  appendMessage: (conversationId, message) =>
    set((state) => {
      const existing = state.messagesByConversation[conversationId] ?? [];
      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: [...existing, message],
        },
      };
    }),

  startStream: (conversationId, messageId, model) =>
    set((state) => {
      const existing = state.messagesByConversation[conversationId] ?? [];
      return {
        isStreaming: true,
        streamingMessageId: messageId,
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: [
            ...existing,
            {
              id: messageId,
              role: "assistant",
              content: "",
              thinking: "",
              model,
              createdAt: new Date().toISOString(),
              isStreaming: true,
            },
          ],
        },
      };
    }),

  appendStreamDelta: (conversationId, messageId, delta) =>
    set((state) => {
      const list = state.messagesByConversation[conversationId] ?? [];
      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: list.map((msg) =>
            msg.id === messageId ? { ...msg, content: msg.content + delta } : msg,
          ),
        },
      };
    }),

  appendThinkingDelta: (conversationId, messageId, delta) =>
    set((state) => {
      const list = state.messagesByConversation[conversationId] ?? [];
      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: list.map((msg) =>
            msg.id === messageId
              ? { ...msg, thinking: (msg.thinking ?? "") + delta }
              : msg,
          ),
        },
      };
    }),

  finishStream: (conversationId, messageId, error) =>
    set((state) => {
      const list = state.messagesByConversation[conversationId] ?? [];
      return {
        isStreaming: false,
        streamingMessageId: null,
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: list.map((msg) =>
            msg.id === messageId
              ? { ...msg, isStreaming: false, ...(error ? { error } : {}) }
              : msg,
          ),
        },
      };
    }),

  setWebSearchEnabled: (enabled) => set({ webSearchEnabled: enabled }),
  setDeepResearchEnabled: (enabled) => set({ deepResearchEnabled: enabled }),
  addAttachment: (attachment) =>
    set((state) => ({ attachments: [...state.attachments, attachment] })),
  removeAttachment: (id) =>
    set((state) => ({
      attachments: state.attachments.filter((item) => item.id !== id),
    })),
  clearAttachments: () => set({ attachments: [] }),
}));
