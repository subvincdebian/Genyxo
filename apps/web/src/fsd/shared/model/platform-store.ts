"use client";

import { create } from "zustand";

export interface ToastItem {
  id: string;
  message: string;
  tone?: "info" | "success" | "warning" | "error";
}

export interface PlatformUIState {
  faqOpen: boolean;
  setFaqOpen: (open: boolean) => void;
  toasts: ToastItem[];
  draftsByConversation: Record<string, string>;

  pushToast: (message: string, tone?: ToastItem["tone"]) => void;
  dismissToast: (id: string) => void;
  setDraft: (conversationId: string, text: string) => void;
  clearDraft: (conversationId: string) => void;
}

export const usePlatformStore = create<PlatformUIState>((set) => ({
  faqOpen: false,
  setFaqOpen: (faqOpen) => set({ faqOpen }),
  toasts: [],
  draftsByConversation: {},


  pushToast: (message, tone = "info") => {
    if (typeof document !== "undefined") document.dispatchEvent(new CustomEvent("genyxo:workspace-notify", { detail: { message, type: tone } }));
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    set((state) => ({
      toasts: [...state.toasts.slice(-4), { id, message, tone }],
    }));
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        }));
      }, 4000);
    }
  },
  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),

  setDraft: (conversationId, text) =>
    set((state) => ({
      draftsByConversation: {
        ...state.draftsByConversation,
        [conversationId]: text,
      },
    })),
  clearDraft: (conversationId) =>
    set((state) => {
      const next = { ...state.draftsByConversation };
      delete next[conversationId];
      return { draftsByConversation: next };
    }),
}));
