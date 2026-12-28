"use client";
import { useCallback, useRef } from "react";
import { ownKeyProblem } from "@/entities/own-keys";
import { workspaceRequest } from "@/features/workspace";
import { readPlan, readRoute, readSources } from "@/features/conversation/model/answer-meta";
import { sentFiles, type SentFile } from "@/features/conversation/model/chat-files";
import { conversationKey, useConversationStore, type ChatMessageItem, type MessageFile } from "@/features/conversation/model/conversation-store";
import { cleanSuggestions, withoutNext } from "@/features/conversation/model/next";
import { reasoningFromHistory, splitThinking, type Reasoning } from "@/features/conversation/model/thinking";
import { usePlatformStore } from "@/shared/model/platform-store";
import { useLanguage } from "@/shared/i18n";
import { consumeAccountChatStream, moveOptimisticTurn, type StreamUpdate } from "../lib/account-chat-stream";
import { autoPreference } from "./model-choice";
import { turnFailure } from "./turn-error";

export type TurnPlace = { name: string; lat: number; lng: number; address?: string };
export type TurnOptions = {
  text: string;
  files?: SentFile[];
  model: string;
  mode?: "search" | "research" | "agent";
  places?: TurnPlace[];
  presetId?: number | null;
  projectId?: number | null;
  voice?: boolean;
  language?: string;
  background?: boolean;
};
type Turn = Required<Pick<TurnOptions, "text" | "model">> &
  TurnOptions & { requestId: string; shown: MessageFile[]; key: string; userId: string; answered: boolean };

const FLUSH_MS = 40;
const LOCALE = /^[a-zA-Z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

export const shownFiles = (files: readonly SentFile[]): MessageFile[] =>
  files.map(({ name, mime_type: mime, data }) => ({ name, mime, ...(mime.startsWith("image/") ? { src: `data:${mime};base64,${data}` } : {}) }));

const errorDetail = async (response: Response) => {
  const data = (await response.json().catch(() => ({}))) as { message?: string | string[]; error?: string };
  return Array.isArray(data.message) ? data.message.join(". ") : (data.message ?? data.error ?? "");
};

const liveReasoning = (message: ChatMessageItem): Reasoning =>
  message.reasoning ?? { steps: [], thoughts: "", firstTokenMs: null, totalMs: null, live: true, startedAt: performance.now() };

export function useChatTurns() {
  const { t } = useLanguage();
  const active = useRef<{ controller: AbortController; turn: Turn; conversationId: string | null } | null>(null);
  const turns = useRef(new Map<string, Turn>());

  const run = useCallback(
    async (options: TurnOptions, requestId: string = crypto.randomUUID()) => {
      const store = useConversationStore.getState();
      if (active.current || store.isStreaming) return false;
      const startedIn = store.activeConversationId;
      const files = options.files ?? [];
      const answerId = `assistant-${crypto.randomUUID()}`;
      const turn: Turn = { ...options, requestId, shown: shownFiles(files), key: conversationKey(startedIn), userId: `user-${answerId}`, answered: false };
      const controller = new AbortController();
      const current = { controller, turn, conversationId: startedIn };
      active.current = current;
      turns.current.set(answerId, turn);
      store.appendMessage(turn.key, { id: turn.userId, role: "user", content: turn.text, files: turn.shown, createdAt: new Date().toISOString() });
      store.startStream(turn.key, answerId, turn.model);

      let token = "";
      let thinking = "";
      let full = "";
      let thoughtAside = false;
      let timer = 0;
      const update = (change: (message: ChatMessageItem) => Partial<ChatMessageItem>) =>
        useConversationStore.getState().updateMessage(turn.key, answerId, change);
      const flush = () => {
        window.clearTimeout(timer);
        timer = 0;
        if (!token && !thinking) return;
        const [nextToken, nextThinking] = [token, thinking];
        token = "";
        thinking = "";
        update((message) => {
          const reasoning = nextThinking || message.reasoning ? { ...liveReasoning(message) } : undefined;
          if (reasoning && nextThinking) reasoning.thoughts += nextThinking;
          if (reasoning && nextToken.trim() && reasoning.firstTokenMs === null)
            reasoning.firstTokenMs = Math.round(performance.now() - (reasoning.startedAt ?? performance.now()));
          const inline = splitThinking(full);
          if (inline.thinking && !message.reasoning?.steps.length && !thoughtAside)
            return { content: inline.answer, reasoning: { ...liveReasoning(message), ...reasoning, thoughts: inline.thinking }, activity: undefined };
          return { content: inline.answer, reasoning, ...(nextToken ? { activity: undefined } : {}) };
        });
      };
      const queue = () => {
        timer ||= window.setTimeout(flush, FLUSH_MS);
      };
      const adopt = (id: string) => {
        if (current.conversationId === id) return true;
        if (current.conversationId) return false;
        current.conversationId = id;
        flush();
        useConversationStore.setState((state) => {
          const messagesByConversation = moveOptimisticTurn(state.messagesByConversation, turn.key, id, turn.userId, answerId);
          if (!messagesByConversation) return state;
          turn.key = id;
          return { messagesByConversation, activeConversationId: state.activeConversationId ?? id };
        });
        document.dispatchEvent(new CustomEvent("genyxo:workspace-refresh"));
        if (turn.background) document.dispatchEvent(new CustomEvent("genyxo:shortcut-background-ready"));
        return true;
      };
      const receive = (data: StreamUpdate) => {
        if (controller.signal.aborted) return false;
        if (data.conversationId && !adopt(data.conversationId)) return false;
        if (data.token) {
          token += data.token;
          full += data.token;
          document.dispatchEvent(new CustomEvent("genyxo:answer-token", { detail: { token: data.token } }));
          queue();
        }
        if (data.thinking) {
          thoughtAside = true;
          thinking += data.thinking;
          queue();
        }
        if (data.route) {
          const route = readRoute(data.route);
          if (route) update(() => ({ route, model: route.model }));
        }
        if (data.plan) update((message) => ({ plan: readPlan(data.plan) ?? message.plan }));
        if (data.step) {
          const { title, at } = data.step;
          update((message) => {
            const reasoning = liveReasoning(message);
            return {
              activity: message.content ? undefined : title,
              sources: readSources(data.sources) ?? message.sources,
              reasoning: {
                ...reasoning,
                steps: [...reasoning.steps, { title, ms: at ?? Math.round(performance.now() - (reasoning.startedAt ?? performance.now())) }],
              },
            };
          });
        }
        if (data.reasoning) {
          flush();
          const saved = reasoningFromHistory({ reasoning: data.reasoning }, null);
          if (saved) update((message) => ({ reasoning: { ...saved, thoughts: saved.thoughts || message.reasoning?.thoughts || "" } }));
        }
        if (data.next !== undefined) {
          const next = cleanSuggestions(data.next);
          update(() => ({ next }));
        }
        return true;
      };
      const settle = (change: Partial<ChatMessageItem>) => {
        flush();
        useConversationStore.getState().finishStream(turn.key, answerId, {
          ...change,
          content: splitThinking(withoutNext(full)).answer.trim(),
        });
        update((message) => (message.reasoning?.live ? { reasoning: { ...message.reasoning, live: false } } : {}));
      };
      const fail = (status: number, detail: string, rolledBack: boolean) => {
        const own = ownKeyProblem(detail, t);
        const failure = own && own !== detail ? { title: own, detail: "" } : turnFailure(status, detail, t);
        turn.answered = turn.answered || status > 0;
        settle(full.trim() ? { error: failure.title } : { failed: failure });
        if (!rolledBack || startedIn || !current.conversationId) return;
        const from = turn.key;
        useConversationStore.setState((state) => {
          const messagesByConversation = moveOptimisticTurn(state.messagesByConversation, from, conversationKey(null), turn.userId, answerId);
          if (!messagesByConversation) return state;
          turn.key = conversationKey(null);
          return { messagesByConversation, activeConversationId: state.activeConversationId === from ? null : state.activeConversationId };
        });
        current.conversationId = null;
        document.dispatchEvent(new CustomEvent("genyxo:workspace-refresh"));
      };

      let ok = false;
      try {
        const location = window.genyxoMaps?.location?.();
        const locales = [...navigator.languages].filter((tag) => LOCALE.test(tag)).slice(0, 4);
        const response = await fetch("/api/chat/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
          credentials: "include",
          signal: controller.signal,
          body: JSON.stringify({
            message: turn.text,
            model: turn.model,
            clientRequestId: turn.requestId,
            ...(startedIn ? { conversationId: startedIn } : turn.projectId ? { projectId: turn.projectId } : {}),
            ...(turn.presetId !== undefined && (turn.presetId !== null || startedIn) ? { presetId: turn.presetId } : {}),
            ...(turn.model === "auto" ? { routePreference: autoPreference() } : {}),
            ...(turn.mode ? { mode: turn.mode } : {}),
            ...(turn.places?.length ? { pinnedPlaces: turn.places } : {}),
            ...(turn.voice ? { voice: true, ...(turn.language && LOCALE.test(turn.language) ? { language: turn.language } : {}) } : {}),
            ...(location ? { location } : {}),
            ...(locales.length ? { locales } : {}),
            ...(files.length ? { files } : {}),
          }),
        });
        if (!response.ok) {
          fail(response.status, await errorDetail(response), true);
          return false;
        }
        const result = await consumeAccountChatStream(response, receive);
        if (result.type === "done") {
          ok = true;
          settle({ serverId: String(result.messageId) });
          turns.current.delete(answerId);
          document.dispatchEvent(new CustomEvent("genyxo:balance", { detail: result.creditBalance }));
          if (current.conversationId && !turn.voice)
            void workspaceRequest(`conversations/${current.conversationId}/title-generation`, { method: "POST", body: "{}" }).then(
              () => document.dispatchEvent(new CustomEvent("genyxo:workspace-refresh")),
              () => undefined,
            );
        } else if (controller.signal.aborted) {
          turn.answered = true;
          settle({ stopped: true });
        } else if (result.type === "server-error") fail(500, result.message, Boolean(result.rolledBack));
        else if (full.trim() || current.conversationId) {
          turn.answered = true;
          settle({ error: t("chat.failed.interrupted", "The connection dropped. If the answer is finished on the server, it will appear in this chat.") });
        } else fail(0, "connection", false);
      } catch {
        if (controller.signal.aborted) {
          turn.answered = true;
          settle({ stopped: true });
        } else fail(0, "connection", false);
      } finally {
        window.clearTimeout(timer);
        if (active.current === current) active.current = null;
        document.dispatchEvent(
          new CustomEvent("genyxo:answer-done", {
            detail: { ok, aborted: controller.signal.aborted, text: withoutNext(full), conversationId: current.conversationId },
          }),
        );
      }
      return ok;
    },
    [t],
  );

  const stop = useCallback(() => {
    const current = active.current;
    if (!current) return false;
    const conversationId = Number(current.conversationId) || undefined;
    void workspaceRequest("stop", { method: "POST", keepalive: true, body: JSON.stringify({ conversationId, clientRequestId: current.turn.requestId }) }).catch(
      () => undefined,
    );
    current.controller.abort();
    return true;
  }, []);

  const send = useCallback(
    async (options: Omit<TurnOptions, "files">) => {
      const store = useConversationStore.getState();
      if (active.current || store.isStreaming) return false;
      let files: SentFile[] = [];
      if (store.attachments.length) {
        try {
          files = await sentFiles(store.attachments);
        } catch (error) {
          usePlatformStore
            .getState()
            .pushToast(`${t("chat.files_failed", "These files can't be sent:")} ${error instanceof Error ? error.message : ""}`, "error");
          return false;
        }
        store.attachments.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl));
        store.clearAttachments();
      }
      void run({ ...options, files });
      return true;
    },
    [run, t],
  );

  const drop = (answerId: string) => {
    const turn = turns.current.get(answerId);
    if (!turn) return null;
    turns.current.delete(answerId);
    useConversationStore.getState().removeMessages(turn.key, [turn.userId, answerId]);
    return turn;
  };
  const retry = useCallback(
    (answerId: string, model?: string) => {
      if (active.current) return;
      const turn = drop(answerId);
      if (turn) void run({ ...turn, model: model ?? turn.model }, turn.answered || model ? undefined : turn.requestId);
    },
    [run],
  );
  const takeBack = useCallback((answerId: string) => drop(answerId), []);
  const canRetry = useCallback((answerId: string) => turns.current.has(answerId), []);

  return { run, send, stop, retry, takeBack, canRetry };
}
