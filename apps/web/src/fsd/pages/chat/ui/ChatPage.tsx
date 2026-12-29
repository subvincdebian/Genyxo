"use client";

import type { ReactNode } from "react";
import { useChatActions } from "@/features/conversation/model/use-chat-actions";
import { useLocalizedMetadata } from "@/shared/i18n";
import { ChatApp } from "@/widgets/chat";

export function ChatPage({ isChatRoute = true, children }: { isChatRoute?: boolean; children?: ReactNode }) {
  useLocalizedMetadata(
    isChatRoute ? "chat.meta_title" : undefined,
    isChatRoute ? "chat.meta_description" : undefined,
  );
  const { ready } = useChatActions();
  return (
    <ChatApp ready={ready} isChatRoute={isChatRoute}>
      {children}
    </ChatApp>
  );
}
