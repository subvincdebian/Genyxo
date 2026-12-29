import { useCallback, useEffect, useSyncExternalStore } from "react";
import {
  deviceId,
  Handoff,
  type Device,
  type LocalDraft,
} from "@/shared/lib/handoff";
import { api } from "./api";
import { chats } from "./app-context";
import type { Draft } from "./chat-store";
import { onInteractions, interactions } from "./interactions";
import { isMac } from "./platform";

export const handoff = new Handoff(api.handoff, {
  deviceId: deviceId("genyxo.desktop.device.v1"),
  device: isMac ? "mac" : "windows",
});

function placeOf(key: string): string | null {
  const chat = chats.get(key);
  if (!chat || /^(?:code|side|agent)-/.test(key)) return null;
  if (chat.conversationId) return String(chat.conversationId);
  return chat.projectId === null ? "new" : null;
}
const local = ({ text, files }: Draft): LocalDraft => ({
  text,
  files: files.map(({ name }) => name),
});

export function keepHandoff(): () => void {
  const follow = () =>
    interactions().handoff ? handoff.start() : handoff.stop();
  const pull = () => {
    if (!document.hidden) void handoff.pull();
  };
  follow();
  const release = onInteractions(follow);
  chats.onDraft = (key, draft) => {
    const place = placeOf(key);
    if (place)
      handoff.edit(place, {
        ...local(draft),
        key: draft.files.map((file) => `${file.name}:${file.size}`).join("\n"),
        read: async () =>
          draft.files.map(({ name, mime_type: mimeType, size, data }) => ({
            name,
            mimeType,
            size,
            data,
          })),
      });
  };
  window.addEventListener("focus", pull);
  document.addEventListener("visibilitychange", pull);
  return () => {
    release();
    chats.onDraft = () => {};
    window.removeEventListener("focus", pull);
    document.removeEventListener("visibilitychange", pull);
    handoff.stop();
  };
}

export function useBroughtDraft(
  key: string,
  apply: (draft: Pick<Draft, "text" | "files">, from: Device | null) => void,
) {
  const conversationId = chats.get(key)?.conversationId ?? null;
  const bring = useCallback(() => {
    const place = placeOf(key);
    if (place)
      void handoff.bring(
        place,
        () => local(chats.draft(key)),
        ({ text, files, from }) =>
          apply(
            {
              text,
              files: files.map(({ name, mimeType, size, data }) => ({
                name,
                mime_type: mimeType,
                size,
                data,
              })),
            },
            from,
          ),
      );
  }, [apply, key]);
  useEffect(() => {
    if (conversationId && placeOf(key)) handoff.opened(conversationId);
    bring();
    return handoff.subscribe(bring);
  }, [bring, conversationId, key]);
}

export const useOpenElsewhere = () =>
  useSyncExternalStore(handoff.subscribe, () => handoff.chat);
