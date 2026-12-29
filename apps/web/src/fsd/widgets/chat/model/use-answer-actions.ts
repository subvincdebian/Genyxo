"use client";
import { useEffect, useMemo, useRef } from "react";
import { savedMessageId, useConversationStore, conversationKey, type ChatMessageItem } from "@/features/conversation/model/conversation-store";
import { readSources, type AnswerRating } from "@/features/conversation/model/answer-meta";
import { detectLanguage } from "@/features/conversation/model/read-aloud";
import { useLanguage } from "@/shared/i18n";
import { usePlatformStore } from "@/shared/model/platform-store";

type Alternative = { id: number; content: string; model: string; sources?: string[] | null; alternativeToMessageId: number };
type Revised = { content: string; before?: string; after?: string; canUndo?: boolean };

export async function chatRequest<T>(path: string, body: object): Promise<T> {
  const response = await fetch(`/api/chat/${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as T & { message?: string | string[] };
  if (!response.ok) throw new Error(Array.isArray(data.message) ? data.message.join(". ") : (data.message ?? `Request failed (${response.status})`));
  return data;
}

const place = (id: string) =>
  Object.entries(useConversationStore.getState().messagesByConversation).find(([, list]) => list.some((message) => message.id === id));
const change = (id: string, patch: Partial<ChatMessageItem>) => {
  const found = place(id);
  if (found) useConversationStore.getState().updateMessage(found[0], id, () => patch);
};

export const originalId = (message: ChatMessageItem) => message.alternativeTo ?? String(message.serverId ?? message.id);

export interface AnswerActions {
  copy: (text: string) => void;
  rate: (message: ChatMessageItem, rating: AnswerRating) => void;
  save: (message: ChatMessageItem) => void;
  download: (message: ChatMessageItem) => void;
  read: (message: ChatMessageItem, html: string | Node) => void;
  canvas: (message: ChatMessageItem) => void;
  answerWith: (message: ChatMessageItem, model: string) => Promise<void>;
  undoRevision: (message: ChatMessageItem) => void;
  dismissRevision: (message: ChatMessageItem) => void;
}

export function useAnswerActions(): AnswerActions {
  const { t, lang } = useLanguage();
  const pushToast = usePlatformStore((state) => state.pushToast);
  const latest = useRef({ t, lang });
  useEffect(() => {
    latest.current = { t, lang };
  }, [t, lang]);

  const actions = useMemo<AnswerActions>(() => {
    const say = (key: string, fallback: string) => latest.current.t(key, fallback);
    const problem = (error: unknown) => pushToast(error instanceof Error ? error.message : say("chat.actions.failed", "That didn't work. Try again."), "error");
    const saved = (message: ChatMessageItem) => {
      const id = savedMessageId(message);
      if (!id) pushToast(say("chat.actions.saving", "Wait until this answer is saved."), "info");
      return id;
    };
    const fileName = () => `${say("chat.actions.file_name", "Answer")} ${new Date().toISOString().slice(0, 10)}.md`;
    return {
      copy: (text) =>
        void navigator.clipboard.writeText(text).then(
          () => pushToast(say("chat.code.copied", "Copied"), "success"),
          () => pushToast(say("chat.actions.copy_failed", "Copying is blocked in this browser."), "error"),
        ),
      rate: (message, rating) => {
        const id = saved(message);
        if (!id) return;
        const next = message.rated === rating ? undefined : rating;
        change(message.id, { rated: next });
        chatRequest(`messages/${id}/rating`, { rating: next ?? null }).catch((error: unknown) => {
          change(message.id, { rated: message.rated });
          problem(error);
        });
      },
      save: (message) => {
        const id = saved(message);
        if (id)
          chatRequest("library", { name: fileName(), type: "document", content: message.content, sourceMessageId: id }).then(
            () => pushToast(say("chat.actions.saved", "Saved to Library"), "success"),
            problem,
          );
      },
      download: (message) => {
        const url = URL.createObjectURL(new Blob([message.content], { type: "text/markdown;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = fileName();
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      read: (message, html) =>
        void document.dispatchEvent(
          new CustomEvent("genyxo:reader-open", {
            detail: {
              messageId: savedMessageId(message)?.toString() ?? null,
              html,
              markdown: message.content,
              model: message.model ?? "",
              apiBase: "/api",
              token: localStorage.getItem("authToken") ?? "",
            },
          }),
        ),
      canvas: (message) =>
        void document.dispatchEvent(
          new CustomEvent("genyxo:canvas-open", { detail: { content: message.content, language: "markdown", title: say("chat.actions.file_name", "Answer") } }),
        ),
      answerWith: async (message, model) => {
        const original = Number(originalId(message));
        if (!Number.isSafeInteger(original)) throw new Error(say("chat.actions.saving", "Wait until this answer is saved."));
        const key = place(message.id)?.[0];
        const result = await chatRequest<Alternative>("alternative", { messageId: original, model });
        if (key)
          useConversationStore.getState().appendMessage(key, {
            id: String(result.id),
            role: "assistant",
            content: result.content,
            model: result.model,
            sources: readSources(result.sources),
            alternativeTo: String(result.alternativeToMessageId),
            createdAt: new Date().toISOString(),
          });
      },
      undoRevision: (message) => {
        const id = saved(message);
        if (id)
          chatRequest<{ content: string }>(`messages/${id}/revise/undo`, {}).then(
            ({ content }) => change(message.id, { content, revision: undefined }),
            problem,
          );
      },
      dismissRevision: (message) => change(message.id, { revision: undefined }),
    };
  }, [pushToast]);

  useEffect(() => {
    const revise = (event: Event) => {
      const { element, selection, instruction, label } = (
        event as CustomEvent<{ element: HTMLElement; selection: string; instruction: string; label?: string }>
      ).detail;
      const id = Number(element.dataset.messageId);
      const store = useConversationStore.getState();
      const message = store.messagesByConversation[conversationKey(store.activeConversationId)]?.find((item) => savedMessageId(item) === id);
      if (!message || message.revision?.status === "working") return;
      const name = label ?? instruction;
      change(message.id, { revision: { status: "working", label: name, selection } });
      chatRequest<Revised>(`messages/${id}/revise`, { selection, instruction }).then(
        ({ content, before, after, canUndo }) => change(message.id, { content, revision: { status: "done", label: name, selection, before, after, canUndo } }),
        (error: unknown) => change(message.id, { revision: { status: "failed", label: name, selection, error: error instanceof Error ? error.message : undefined } }),
      );
    };
    document.addEventListener("genyxo:revise-answer", revise);
    return () => document.removeEventListener("genyxo:revise-answer", revise);
  }, []);
  return actions;
}

export const answerLanguage = (message: ChatMessageItem) => detectLanguage(message.content);
