"use client";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { sentFiles } from "@/features/conversation/model/chat-files";
import {
  conversationKey,
  useConversationStore,
} from "@/features/conversation/model/conversation-store";
import { deviceId, Handoff, type Device } from "@/shared/lib/handoff";
import {
  getInteractions,
  getServerInteractions,
  subscribeInteractions,
} from "@/shared/lib/interaction-settings";
import { usePlatformStore } from "@/shared/model/platform-store";
import { draftKey, writeDraft } from "./composer-drafts";

async function call(path = "", method = "GET", body?: object) {
  const response = await fetch(`/api/chat/handoff${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${localStorage.getItem("authToken") || ""}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Handoff failed (${response.status})`);
  return (await response.json()) as unknown;
}

function create(userId: number) {
  const key = `genyxo:handoff:${userId}`;
  return new Handoff(
    {
      get: () => call(),
      open: (body) => call("/open", "PUT", body),
      save: (body) => call("/draft", "PUT", body),
      files: (place) => call(`/draft/${place}/files`),
      clear: () => call("", "DELETE"),
    },
    {
      deviceId: deviceId("genyxo:device"),
      device: matchMedia("(pointer: coarse) and (max-width: 900px)").matches
        ? "phone"
        : "browser",
    },
    undefined,
    {
      read: () => localStorage.getItem(key),
      write: (value) => {
        try {
          if (value) localStorage.setItem(key, value);
          else localStorage.removeItem(key);
        } catch {
          localStorage.removeItem(key);
        }
      },
    },
  );
}

function current() {
  const { activeConversationId, attachments } = useConversationStore.getState();
  const text =
    usePlatformStore.getState().draftsByConversation[
      conversationKey(activeConversationId)
    ] ?? "";
  return { place: activeConversationId ?? "new", text, attachments };
}
const local = () => {
  const { text, attachments } = current();
  return { text, files: attachments.map(({ name }) => name) };
};

const fileOf = (name: string, type: string, data: string) =>
  new File([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], name, {
    type,
  });

let shared: Handoff | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
export const sharedHandoff = () => shared;
export function onHandoff(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHandoff(
  userId: number | null,
  projectId: number | null,
  onDraft: (files: readonly File[], from: Device | null) => void,
) {
  const { settings } = useSyncExternalStore(
    subscribeInteractions,
    getInteractions,
    getServerInteractions,
  );
  const conversation = useConversationStore(
    (state) => state.activeConversationId,
  );
  const sync = useMemo(() => (userId ? create(userId) : null), [userId]);
  const enabled = settings.handoff;

  useEffect(() => {
    if (!sync || !enabled) return;
    shared = sync;
    const release = sync.subscribe(tell);
    sync.start();
    const pull = () => {
      if (!document.hidden) void sync.pull();
    };
    window.addEventListener("focus", pull);
    document.addEventListener("visibilitychange", pull);
    return () => {
      window.removeEventListener("focus", pull);
      document.removeEventListener("visibilitychange", pull);
      sync.stop();
      release();
      shared = null;
    };
  }, [enabled, sync]);

  useEffect(() => {
    if (!sync || !enabled || (!conversation && projectId)) return;
    if (conversation) sync.opened(Number(conversation));
    const place = conversation ?? "new";
    let seen = current();
    const follow = () => {
      const now = current();
      if (
        now.place !== place ||
        (now.text === seen.text && now.attachments === seen.attachments)
      )
        return;
      seen = now;
      sync.edit(place, {
        ...local(),
        key: now.attachments.map((item) => item.id).join("\n"),
        read: async () =>
          (await sentFiles(now.attachments)).map(
            ({ name, mime_type: mimeType, size, data }) => ({
              name,
              mimeType,
              size,
              data,
            }),
          ),
      });
    };
    const bring = () =>
      void sync.bring(place, local, ({ text, files, from }) => {
        if (current().place !== place) return;
        writeDraft(
          draftKey(userId, conversation ? Number(conversation) : null),
          text,
          [],
        );
        usePlatformStore
          .getState()
          .setDraft(conversationKey(conversation), text);
        useConversationStore.getState().clearAttachments();
        onDraft(
          files.map((file) => fileOf(file.name, file.mimeType, file.data)),
          from,
        );
      });
    const release = [
      usePlatformStore.subscribe(follow),
      useConversationStore.subscribe(follow),
      sync.subscribe(bring),
    ];
    bring();
    return () => release.forEach((stop) => stop());
  }, [conversation, enabled, onDraft, projectId, sync, userId]);
}
