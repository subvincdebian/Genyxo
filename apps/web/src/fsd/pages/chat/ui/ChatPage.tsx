"use client";

import type { ReactNode } from "react";
import { useChatActions } from "@/features/conversation/model/use-chat-actions";
import { useLocalizedMetadata } from "@/shared/i18n";
import {
  ArtifactSandbox,
  ChatApp,
  ChatLangModal,
  ChatSeoContent,
  ChatSearchChatsModal,
  ChatFaqWindow,
  ChatToastContainer,
  ChatCustomModal,
  ChatImageEditorModal,
} from "@/widgets/chat";

export function ChatPage({
  workspace = false,
  isChatRoute = true,
  children,
}: {
  workspace?: boolean;
  isChatRoute?: boolean;
  children?: ReactNode;
}) {
  useLocalizedMetadata("chat.meta_title", "chat.meta_description");
  const { dispatch, ready } = useChatActions();
  return (
    <>
      <ChatApp dispatch={dispatch} ready={ready} workspace={workspace} isChatRoute={isChatRoute}>
        {children}
      </ChatApp>
      <ArtifactSandbox />
      <ChatLangModal dispatch={dispatch} ready={ready} />
      {!workspace && <ChatSeoContent dispatch={dispatch} ready={ready} />}
      {!workspace && <ChatSearchChatsModal dispatch={dispatch} ready={ready} />}
      <ChatFaqWindow dispatch={dispatch} ready={ready} />
      <ChatToastContainer dispatch={dispatch} ready={ready} />
      <ChatCustomModal dispatch={dispatch} ready={ready} />
      <ChatImageEditorModal dispatch={dispatch} ready={ready} />
    </>
  );
}
