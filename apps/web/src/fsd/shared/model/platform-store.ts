"use client";

import { create } from "zustand";

export interface ToastItem {
  id: string;
  message: string;
  tone?: "info" | "success" | "warning" | "error";
}

export interface CanvasArtifact {
  id: string;
  title: string;
  language: string;
  code: string;
}

export interface PlatformUIState {
  langModalOpen: boolean;
  faqOpen: boolean;
  searchChatsOpen: boolean;
  mobileMenuOpen: boolean;
  sidebarOpen: boolean;
  canvasArtifact: CanvasArtifact | null;
  toasts: ToastItem[];
  draftsByConversation: Record<string, string>;

  setLangModalOpen: (open: boolean) => void;
  setFaqOpen: (open: boolean) => void;
  setSearchChatsOpen: (open: boolean) => void;
  setMobileMenuOpen: (open: boolean) => void;
  setSidebarOpen: (open: boolean) => void;
  openCanvasArtifact: (artifact: CanvasArtifact) => void;
  closeCanvasArtifact: () => void;
  pushToast: (message: string, tone?: ToastItem["tone"]) => void;
  dismissToast: (id: string) => void;
  setDraft: (conversationId: string, text: string) => void;
  clearDraft: (conversationId: string) => void;
}

export const usePlatformStore = create<PlatformUIState>((set) => ({
  langModalOpen: false,
  faqOpen: false,
  searchChatsOpen: false,
  mobileMenuOpen: false,
  sidebarOpen: true,
  canvasArtifact: null,
  toasts: [],
  draftsByConversation: {},

  setLangModalOpen: (open) => set({ langModalOpen: open }),
  setFaqOpen: (open) => set({ faqOpen: open }),
  setSearchChatsOpen: (open) => set({ searchChatsOpen: open }),
  setMobileMenuOpen: (open) => set({ mobileMenuOpen: open }),
  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  openCanvasArtifact: (artifact) => set({ canvasArtifact: artifact }),
  closeCanvasArtifact: () => set({ canvasArtifact: null }),

  pushToast: (message, tone = "info") => {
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
