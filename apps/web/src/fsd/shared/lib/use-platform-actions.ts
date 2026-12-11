"use client";

import { useCallback, type SyntheticEvent } from "react";
import { usePlatformStore } from "@/shared/model/platform-store";

export type ActionDispatcher = (
  name: string,
  event: SyntheticEvent<Element>,
) => void;

export function usePlatformActions(): {
  dispatch: ActionDispatcher;
  ready: boolean;
} {
  const setLangModalOpen = usePlatformStore((s) => s.setLangModalOpen);
  const setFaqOpen = usePlatformStore((s) => s.setFaqOpen);
  const setSearchChatsOpen = usePlatformStore((s) => s.setSearchChatsOpen);
  const setMobileMenuOpen = usePlatformStore((s) => s.setMobileMenuOpen);
  const setSidebarOpen = usePlatformStore((s) => s.setSidebarOpen);
  const pushToast = usePlatformStore((s) => s.pushToast);

  const dispatch = useCallback<ActionDispatcher>(
    (name, event) => {
      switch (name) {
        case "openLangModal":
        case "toggleLangModal":
          setLangModalOpen(true);
          break;
        case "closeLangModal":
          setLangModalOpen(false);
          break;
        case "openFaq":
        case "openFaqWindow":
        case "toggleFaq":
          setFaqOpen(true);
          break;
        case "closeFaq":
        case "closeFaqWindow":
          setFaqOpen(false);
          break;
        case "openSearchChats":
          setSearchChatsOpen(true);
          break;
        case "closeSearchChats":
          setSearchChatsOpen(false);
          break;
        case "toggleMobileMenu":
        case "openMobileMenu":
          setMobileMenuOpen(true);
          break;
        case "closeMobileMenu":
          setMobileMenuOpen(false);
          break;
        case "toggleSidebar":
          setSidebarOpen(!usePlatformStore.getState().sidebarOpen);
          break;
        case "closeSidebar":
          setSidebarOpen(false);
          break;
        case "copyEmail":
        case "copyLink": {
          const text =
            (event.currentTarget as HTMLElement | null)?.dataset?.copy ||
            window.location.href;
          void navigator.clipboard?.writeText(text).then(() => {
            pushToast("Copied to clipboard", "success");
          });
          break;
        }
        default:
          break;
      }
    },
    [
      setLangModalOpen,
      setFaqOpen,
      setSearchChatsOpen,
      setMobileMenuOpen,
      setSidebarOpen,
      pushToast,
    ],
  );

  return { dispatch, ready: true };
}
