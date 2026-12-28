"use client";

import { create } from "zustand";
import type { AnswerRating, AnswerRoute, PlanStep, Revision } from "./answer-meta";
import type { Reasoning } from "./thinking";

export interface MessageFile {
  name: string;
  mime?: string;
  src?: string;
}

export interface FailedTurn {
  title: string;
  detail: string;
  needsCredits?: boolean;
}

export interface ChatMessageItem {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  thinking?: string;
  model?: string;
  createdAt?: string;
  isStreaming?: boolean;
  error?: string;
  files?: MessageFile[];
  serverId?: string;
  alternativeTo?: string;
  route?: AnswerRoute;
  plan?: PlanStep[];
  reasoning?: Reasoning;
  activity?: string;
  sources?: string[];
  next?: string[];
  rated?: AnswerRating;
  revision?: Revision;
  factCheck?: unknown;
  stopped?: boolean;
  failed?: FailedTurn;
}

export const savedMessageId = (message: ChatMessageItem): number | null => {
  const id = Number(message.serverId ?? message.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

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
  attachments: PendingAttachment[];

  setActiveConversationId: (id: string | null) => void;
  setSelectedModel: (model: string) => void;
  setMessages: (conversationId: string, messages: ChatMessageItem[]) => void;
  setHistory: (conversationId: string, history: ChatHistoryState) => void;
  appendMessage: (conversationId: string, message: ChatMessageItem) => void;
  startStream: (conversationId: string, messageId: string, model?: string) => void;
  updateMessage: (conversationId: string, messageId: string, change: (message: ChatMessageItem) => Partial<ChatMessageItem>) => void;
  removeMessages: (conversationId: string, messageIds: readonly string[]) => void;
  finishStream: (conversationId: string, messageId: string, change?: Partial<ChatMessageItem>) => void;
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

  updateMessage: (conversationId, messageId, change) =>
    set((state) => ({
      messagesByConversation: {
        ...state.messagesByConversation,
        [conversationId]: (state.messagesByConversation[conversationId] ?? []).map((message) =>
          message.id === messageId ? { ...message, ...change(message) } : message,
        ),
      },
    })),

  removeMessages: (conversationId, messageIds) =>
    set((state) => ({
      messagesByConversation: {
        ...state.messagesByConversation,
        [conversationId]: (state.messagesByConversation[conversationId] ?? []).filter((message) => !messageIds.includes(message.id)),
      },
    })),

  finishStream: (conversationId, messageId, change) =>
    set((state) => ({
      isStreaming: false,
      streamingMessageId: null,
      messagesByConversation: {
        ...state.messagesByConversation,
        [conversationId]: (state.messagesByConversation[conversationId] ?? []).map((message) =>
          message.id === messageId ? { ...message, isStreaming: false, activity: undefined, ...change } : message,
        ),
      },
    })),

  addAttachment: (attachment) =>
    set((state) => ({ attachments: [...state.attachments, attachment] })),
  removeAttachment: (id) =>
    set((state) => ({
      attachments: state.attachments.filter((item) => item.id !== id),
    })),
  clearAttachments: () => set({ attachments: [] }),
}));
