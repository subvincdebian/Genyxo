"use client";

import { useCallback } from "react";
import { usePlatformActions, type ActionDispatcher } from "@/shared/lib/use-platform-actions";
import {
  conversationKey,
  useConversationStore,
} from "./conversation-store";

export function useChatActions(): {
  dispatch: ActionDispatcher;
  ready: boolean;
} {
  const { dispatch: platformDispatch } = usePlatformActions();
  const setActiveConversationId = useConversationStore(
    (s) => s.setActiveConversationId,
  );
  const clearAttachments = useConversationStore((s) => s.clearAttachments);
  const setWebSearchEnabled = useConversationStore((s) => s.setWebSearchEnabled);
  const setDeepResearchEnabled = useConversationStore(
    (s) => s.setDeepResearchEnabled,
  );

  const dispatch = useCallback<ActionDispatcher>(
    (name, event) => {
      switch (name) {
        case "newChat":
        case "startNewChat":
          setActiveConversationId(null);
          clearAttachments();
          break;
        case "toggleWebSearch":
          setWebSearchEnabled(!useConversationStore.getState().webSearchEnabled);
          break;
        case "toggleDeepResearch":
          setDeepResearchEnabled(
            !useConversationStore.getState().deepResearchEnabled,
          );
          break;
        case "clearChat": {
          const key = conversationKey(
            useConversationStore.getState().activeConversationId,
          );
          useConversationStore.getState().setMessages(key, []);
          break;
        }
        default:
          platformDispatch(name, event);
          break;
      }
    },
    [
      platformDispatch,
      setActiveConversationId,
      clearAttachments,
      setWebSearchEnabled,
      setDeepResearchEnabled,
    ],
  );

  return { dispatch, ready: true };
}
