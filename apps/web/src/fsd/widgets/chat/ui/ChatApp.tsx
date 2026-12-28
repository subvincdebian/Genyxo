"use client";
import { SafeImage } from "@/shared/ui/SafeImage";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent, type ReactNode, type SyntheticEvent } from "react";
import { usePlatformStore } from "@/shared/model/platform-store";
import {
  conversationKey,
  useConversationStore,
  type ChatMessageItem,
} from "@/features/conversation/model/conversation-store";

const EMPTY_MESSAGES: ChatMessageItem[] = [];
const LONG_GROUP = 30;

function getModelMeta(modelId: string): ChatModelOption {
  const found = CHAT_MODELS.find((m) => m.id === modelId);
  if (found) return found;
  const lower = modelId.toLowerCase();
  const icon = lower.includes("claude") || lower.includes("anthropic")
    ? "/images/models/claude-ai.svg"
    : lower.includes("gpt") || lower.includes("openai")
      ? "/images/models/openai.svg"
      : lower.includes("deepseek")
        ? "/images/models/deepseek.svg"
        : lower.includes("grok")
          ? "/images/models/grok.svg"
          : lower.includes("llama") || lower.includes("meta")
            ? "/images/models/meta.svg"
            : lower.includes("mistral")
              ? "/images/models/mistral.svg"
              : lower.includes("qwen")
                ? "/images/models/qwen.svg"
                : lower.includes("nvidia") || lower.includes("nemotron")
                  ? "/images/models/nvidia-nemotron.svg"
                  : "/images/models/gemini.svg";
  const label = isOwnModel(modelId) ? ownModelName(modelId) : modelId.includes("/") ? modelId.split("/")[1] : modelId;
  return { id: modelId, label, provider: "Models", icon, mode: "chat" };
}
import { ChatSkeleton } from "./ChatSkeleton";
import { ChatSync, type ChatDraft } from "./ChatSync";
import stateStyles from "./chat-state.module.css";
import { CHAT_FILES, sentFiles, type SentFile } from "@/features/conversation/model/chat-files";
import { loadChat, loadOlder } from "@/features/conversation/model/chat-history";
import { VirtualizedMessageList } from "./VirtualizedMessageList";
import { getInteractions, getServerInteractions, subscribeInteractions } from "@/shared/lib/interaction-settings";
import { AvatarNavbar } from "@/entities/session";
import { CHAT_MODELS, type ChatModelOption } from "@/entities/chat-model";
import { isOwnModel, ownKeyProblem, ownModelName, useOwnModels } from "@/entities/own-keys";
import { WelcomeGreeting } from "./WelcomeGreeting";
import { FirstSteps } from "./FirstSteps";
import { ChatHandoff, ContinueChat } from "./ContinueChat";
import { ComposerPlusMenu } from "./ComposerPlusMenu";
import { ChatHeaderActions } from "./ChatHeaderActions";
import { VoiceControls, VoiceStage } from "./VoiceMode";
import { GenyxoOrb } from "@/shared/ui/GenyxoOrb";

import { DictationControl } from "@/features/dictation";
import { Localized, useLanguage, type Language } from "@/shared/i18n";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { consumeAccountChatStream, moveOptimisticTurn } from "../lib/account-chat-stream";
import "./action-card.css";

const chatMessages: Record<Language, {
  interrupted: string;
  stopped: string;
  send: string;
  stop: string;
  videoUnavailable: string;
  loadFailed: string;
  retry: string;
  older: string;
  fileCount: string;
  fileFailed: string;
  remove: string;
  copied: string;
}> = {
  en: {
    interrupted: "The response was interrupted. Check the conversation before sending again.",
    stopped: "Stopped receiving the response. It may still finish in the conversation.",
    send: "Send message",
    stop: "Stop receiving the response",
    videoUnavailable: "No video models are available in this picker.",
    loadFailed: "Couldn't load this chat.",
    retry: "Try again",
    older: "Show earlier messages",
    fileCount: "You can attach up to 5 files.",
    fileFailed: "These files can't be sent: ",
    remove: "Remove",
    copied: "Copied",
  },
  uk: {
    interrupted: "Відповідь перервалася. Перевірте розмову, перш ніж надіслати запит знову.",
    stopped: "Отримання відповіді зупинено. Відповідь ще може з’явитися в розмові.",
    send: "Надіслати повідомлення",
    stop: "Зупинити отримання відповіді",
    videoUnavailable: "У цьому списку немає доступних моделей для відео.",
    loadFailed: "Не вдалося завантажити чат.",
    retry: "Спробувати ще раз",
    older: "Показати давніші повідомлення",
    fileCount: "Можна прикріпити до 5 файлів.",
    fileFailed: "Ці файли не можна надіслати: ",
    remove: "Прибрати",
    copied: "Скопійовано",
  },
  es: {
    interrupted: "La respuesta se interrumpió. Revisa la conversación antes de volver a enviar el mensaje.",
    stopped: "Se dejó de recibir la respuesta. Es posible que aún aparezca en la conversación.",
    send: "Enviar mensaje",
    stop: "Dejar de recibir la respuesta",
    videoUnavailable: "No hay modelos de vídeo disponibles en este selector.",
    loadFailed: "No se pudo cargar este chat.",
    retry: "Reintentar",
    older: "Mostrar mensajes anteriores",
    fileCount: "Puedes adjuntar hasta 5 archivos.",
    fileFailed: "No se pueden enviar estos archivos: ",
    remove: "Quitar",
    copied: "Copiado",
  },
  de: {
    interrupted: "Die Antwort wurde unterbrochen. Prüfe den Chat, bevor du die Nachricht erneut sendest.",
    stopped: "Der Empfang wurde beendet. Die Antwort kann weiterhin im Chat erscheinen.",
    send: "Nachricht senden",
    stop: "Antwort nicht weiter empfangen",
    videoUnavailable: "In dieser Auswahl sind keine Videomodelle verfügbar.",
    loadFailed: "Dieser Chat konnte nicht geladen werden.",
    retry: "Erneut versuchen",
    older: "Ältere Nachrichten anzeigen",
    fileCount: "Du kannst bis zu 5 Dateien anhängen.",
    fileFailed: "Diese Dateien können nicht gesendet werden: ",
    remove: "Entfernen",
    copied: "Kopiert",
  },
  fr: {
    interrupted: "La réponse a été interrompue. Vérifiez la conversation avant de renvoyer le message.",
    stopped: "La réception a été arrêtée. La réponse peut encore apparaître dans la conversation.",
    send: "Envoyer le message",
    stop: "Arrêter de recevoir la réponse",
    videoUnavailable: "Aucun modèle vidéo n’est disponible dans ce sélecteur.",
    loadFailed: "Impossible de charger ce chat.",
    retry: "Réessayer",
    older: "Afficher les messages précédents",
    fileCount: "Vous pouvez joindre jusqu’à 5 fichiers.",
    fileFailed: "Ces fichiers ne peuvent pas être envoyés : ",
    remove: "Retirer",
    copied: "Copié",
  },
};

export function ChatApp({
  dispatch,
  ready,
  workspace = false,
  isChatRoute = true,
  children,
}: {
  dispatch: (name: string, event: SyntheticEvent<Element>) => unknown;
  ready: boolean;
  workspace?: boolean;
  isChatRoute?: boolean;
  children?: ReactNode;
}) {
  const { settings: interactionSettings } = useSyncExternalStore(subscribeInteractions, getInteractions, getServerInteractions);
  const { lang, t } = useLanguage();
  const copy = chatMessages[lang];
  const activeConversationId = useConversationStore((s) => s.activeConversationId);
  const convKey = conversationKey(activeConversationId);
  const messages = useConversationStore((s) => s.messagesByConversation[convKey] ?? EMPTY_MESSAGES);
  const selectedModel = useConversationStore((s) => s.selectedModel);
  const setSelectedModel = useConversationStore((s) => s.setSelectedModel);
  const isStreaming = useConversationStore((s) => s.isStreaming);
  const appendMessage = useConversationStore((s) => s.appendMessage);
  const startStream = useConversationStore((s) => s.startStream);
  const appendStreamDelta = useConversationStore((s) => s.appendStreamDelta);
  const appendThinkingDelta = useConversationStore((s) => s.appendThinkingDelta);
  const finishStream = useConversationStore((s) => s.finishStream);

  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelMode, setModelMode] = useState<"chat" | "image" | "video">("chat");
  const [modelSearch, setModelSearch] = useState("");
  const modelSelectorRef = useRef<HTMLDivElement | null>(null);
  const ownModels = useOwnModels();
  const ownOptions = useMemo<ChatModelOption[]>(
    () => ownModels.map((model) => ({
      ...getModelMeta(model.id),
      label: model.label,
      provider: `${model.service} · ${t("account.own_key_badge", "your key")}`,
    })),
    [ownModels, t],
  );
  const activeModelMeta = useMemo(() => ownOptions.find((item) => item.id === selectedModel) ?? getModelMeta(selectedModel), [ownOptions, selectedModel]);
  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return [...ownOptions, ...CHAT_MODELS].filter((m) => m.mode === modelMode && (!q || m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q) || m.provider.toLowerCase().includes(q)));
  }, [modelMode, modelSearch, ownOptions]);

  const groupedModels = useMemo(() => {
    const map = new Map<string, ChatModelOption[]>();
    for (const model of filteredModels) {
      const list = map.get(model.provider) ?? [];
      list.push(model);
      map.set(model.provider, list);
    }
    return Array.from(map.entries());
  }, [filteredModels]);

  const [collapsedProviders, setCollapsedProviders] = useState<Record<string, boolean>>({});
  const toggleProvider = useCallback((provider: string, closed: boolean) => {
    setCollapsedProviders((prev) => ({ ...prev, [provider]: !(prev[provider] ?? closed) }));
  }, []);

  useEffect(() => {
    if (!modelMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (modelSelectorRef.current && !modelSelectorRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setModelMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [modelMenuOpen]);

  const handleSelectModel = useCallback((modelId: string) => {
    setSelectedModel(modelId);
    setModelMenuOpen(false);
    setModelSearch("");
    const select = document.getElementById("modelSelect") as HTMLSelectElement | null;
    if (select) {
      select.value = modelId;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, [setSelectedModel]);
  const [savedModel, setUsualModel] = useState("");
  const usualModel = isOwnModel(savedModel) && !ownModels.some(({ id }) => id === savedModel) ? "" : savedModel;
  useEffect(() => {
    const receive = (event: Event) => {
      const model = (event as CustomEvent<{ preferences?: { defaultModel?: string | null } }>).detail?.preferences?.defaultModel ?? "";
      setUsualModel(isOwnModel(model) || CHAT_MODELS.some(({ id }) => id === model) ? model : "");
    };
    document.addEventListener("genyxo:workspace-data", receive);
    return () => document.removeEventListener("genyxo:workspace-data", receive);
  }, []);
  useEffect(() => {
    if (activeConversationId || !usualModel) return;
    const frame = requestAnimationFrame(() => handleSelectModel(usualModel));
    return () => cancelAnimationFrame(frame);
  }, [activeConversationId, handleSelectModel, usualModel]);

  const draft = usePlatformStore((s) => s.draftsByConversation[convKey] ?? "");
  const setDraft = usePlatformStore((s) => s.setDraft);
  const insertSpoken = (spoken: string) => {
    const typed = (usePlatformStore.getState().draftsByConversation[convKey] ?? "").trimEnd();
    setDraft(convKey, typed ? `${typed} ${spoken}` : spoken);
    requestAnimationFrame(() => {
      const field = document.getElementById("userInput") as HTMLTextAreaElement | null;
      field?.focus();
      field?.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const clearDraft = usePlatformStore((s) => s.clearDraft);
  const history = useConversationStore((s) => activeConversationId ? s.historyByConversation[activeConversationId] : undefined);
  const attachments = useConversationStore((s) => s.attachments);
  const abortRef = useRef<AbortController | null>(null);
  const projectRef = useRef<number | null>(null);
  const presetRef = useRef<number | null>(null);
  const [sendRequest, setSendRequest] = useState(0);
  const pushToast = usePlatformStore((s) => s.pushToast);
  const addFiles = useCallback((files: readonly File[]) => {
    const store = useConversationStore.getState();
    const room = CHAT_FILES - store.attachments.length;
    if (files.length > room) pushToast(copy.fileCount, "info");
    files.slice(0, Math.max(0, room)).forEach((file) => store.addAttachment({ id: crypto.randomUUID(), name: file.name, mimeType: file.type, size: file.size, file, previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined }));
  }, [copy, pushToast]);
  const receiveDraft = useCallback(({ text, files, send }: ChatDraft) => {
    const key = conversationKey(useConversationStore.getState().activeConversationId);
    if (text !== undefined) usePlatformStore.getState().setDraft(key, text);
    if (files?.length) addFiles(files);
    requestAnimationFrame(() => {
      const field = document.getElementById("userInput") as HTMLTextAreaElement | null;
      field?.focus();
      field?.setSelectionRange(field.value.length, field.value.length);
      if (send) setSendRequest((value) => value + 1);
    });
  }, [addFiles]);
  useEffect(() => {
    const project = (event: Event) => { projectRef.current = (event as CustomEvent<{ projectId: number | null }>).detail?.projectId ?? null; };
    const preset = (event: Event) => { presetRef.current = (event as CustomEvent<{ presetId: number | null }>).detail?.presetId ?? null; };
    document.addEventListener("genyxo:workspace-active-project", project);
    document.addEventListener("genyxo:workspace-preset", preset);
    return () => {
      document.removeEventListener("genyxo:workspace-active-project", project);
      document.removeEventListener("genyxo:workspace-preset", preset);
    };
  }, []);

  const handleStop = useCallback(() => {
    // Disconnecting the reader does not necessarily stop the Account run.
    abortRef.current?.abort();
  }, []);

  const handleSend = useCallback(async () => {
    const text = draft.trim();
    if ((!text && !attachments.length) || isStreaming || abortRef.current) return;
    // One ID per explicit user submission. Never retry an uncertain paid request.
    const clientRequestId = crypto.randomUUID();
    const controller = new AbortController();
    abortRef.current = controller;
    const userMsgId = `user-${clientRequestId}`;
    const assistantMsgId = `assistant-${clientRequestId}`;
    let streamKey = convKey;
    let files: SentFile[] = [];
    if (attachments.length) {
      try { files = await sentFiles(attachments); }
      catch (error) {
        abortRef.current = null;
        pushToast(`${copy.fileFailed}${error instanceof Error ? error.message : ""}`, "error");
        return;
      }
      attachments.forEach((item) => { if (item.previewUrl) URL.revokeObjectURL(item.previewUrl); });
      useConversationStore.getState().clearAttachments();
    }
    let confirmedId = activeConversationId;

    clearDraft(convKey);
    appendMessage(convKey, {
      id: userMsgId,
      role: "user",
      content: text,
      files: files.map((file) => file.name),
      createdAt: new Date().toISOString(),
    });
    startStream(convKey, assistantMsgId, selectedModel);

    try {
      const response = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        credentials: "include",
        signal: controller.signal,
        body: JSON.stringify({
          message: text,
          model: selectedModel,
          conversationId: activeConversationId ?? undefined,
          clientRequestId,
          ...(files.length ? { files } : {}),
          ...(!activeConversationId && projectRef.current ? { projectId: projectRef.current } : {}),
          ...(!activeConversationId && presetRef.current ? { presetId: presetRef.current } : {}),
        }),
      });
      if (!response.ok) {
        let detail = "";
        try {
          const data = (await response.json()) as { message?: string | string[]; error?: string };
          if (Array.isArray(data.message)) detail = data.message.join(". ");
          else if (typeof data.message === "string") detail = data.message;
          else if (typeof data.error === "string") detail = data.error;
        } catch {
          // Ignore a non-JSON error body.
        }
        const errorMsg =
          response.status === 401
            ? "Please sign in to send messages."
            : ownKeyProblem(detail, t) || `Request failed (${response.status})`;
        finishStream(streamKey, assistantMsgId, errorMsg);
        return;
      }
      const result = await consumeAccountChatStream(response, (update) => {
        if (controller.signal.aborted) return false;
        if (update.conversationId) {
          if (confirmedId && confirmedId !== update.conversationId) return false;
          if (!confirmedId) {
            const target = update.conversationId;
            confirmedId = target;
            // Move and switch in one store update, or leave the current view alone
            // if the user has navigated away or removed the optimistic turn.
            useConversationStore.setState((state) => {
              const messagesByConversation = moveOptimisticTurn(
                state.messagesByConversation, streamKey, target, userMsgId, assistantMsgId,
              );
              if (!messagesByConversation) return state;
              streamKey = target;
              return {
                messagesByConversation,
                activeConversationId: state.activeConversationId ?? target,
              };
            });
            window.dispatchEvent(new CustomEvent("genyxo:conversations-changed"));
          }
        }
        if (update.thinking) appendThinkingDelta(streamKey, assistantMsgId, update.thinking);
        if (update.token) appendStreamDelta(streamKey, assistantMsgId, update.token);
        return true;
      });
      finishStream(
        streamKey,
        assistantMsgId,
        result.type === "done" ? undefined
          : controller.signal.aborted ? copy.stopped
          : result.type === "server-error" ? ownKeyProblem(result.message, t) : copy.interrupted,
      );
    } catch {
      finishStream(streamKey, assistantMsgId, controller.signal.aborted ? copy.stopped : copy.interrupted);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [
    draft,
    isStreaming,
    clearDraft,
    convKey,
    appendMessage,
    startStream,
    selectedModel,
    activeConversationId,
    finishStream,
    appendThinkingDelta,
    appendStreamDelta,
    copy,
    t,
    attachments,
    pushToast,
  ]);
  const sendRef = useRef(handleSend);
  useEffect(() => { sendRef.current = handleSend; }, [handleSend]);
  useEffect(() => { if (sendRequest) void sendRef.current(); }, [sendRequest]);
  useEffect(() => {
    const run = (event: Event) => {
      const { action } = (event as CustomEvent<{ action: string }>).detail;
      const state = useConversationStore.getState();
      const list = state.messagesByConversation[conversationKey(state.activeConversationId)] ?? [];
      if (action === "stop") { abortRef.current?.abort(); return; }
      if (action === "edit-last") {
        const last = list.findLast((message) => message.role === "user");
        if (last) receiveDraft({ text: last.content });
        return;
      }
      const answer = list.findLast((message) => message.role === "assistant")?.content ?? "";
      const text = action === "copy-last" ? answer : action === "copy-code" ? [...answer.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].at(-1)?.[1] ?? "" : "";
      if (text) void navigator.clipboard.writeText(text).then(() => pushToast(copy.copied, "success"), () => undefined);
    };
    document.addEventListener("genyxo:chat-command", run);
    return () => document.removeEventListener("genyxo:chat-command", run);
  }, [copy, pushToast, receiveDraft]);
  const handleFormSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void handleSend();
    },
    [handleSend],
  );

  const handleInputKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        void handleSend();
      }
    },
    [handleSend],
  );
  const showWelcome = messages.length === 0 && !(workspace && activeConversationId && history?.status !== "ready");
  return (
    <div className={`app-container${workspace ? " workspace-chat-app" : ""}${!isChatRoute ? " workspace-other-route" : ""}`} id="app">
      {"\n        "}
      {!workspace && <><aside id="sidebar">
        {"\n            "}
        <div className="sidebar-full" id="sidebarOverlay">
          {"\n                "}
          <div className="sb-header">
            {"\n                    "}
            <div className="sb-logo-area">
              {"\n                        "}
              <div className="logo-circle">
                {"\n                            "}
                <a
                  href="/"
                  aria-label="Genyxo Home"
                  style={{
                    textDecoration: "none",
                    color: "inherit",
                    display: "flex",
                    gap: "0.5rem",
                    alignItems: "center",
                    cursor: "pointer",
                  }}
                >
                  {"\n                                "}
                  <SafeImage
                    src="/images/logo.svg"
                    width="24"
                    height="24"
                    fetchPriority="high"
                    className="chat-logo-icon"
                    alt="Logo"
                  />
                  {"\n                            "}
                </a>
                {"\n                        "}
              </div>
              {"\n                        "}
              <span>{"Genyxo AI"}</span>
              {"\n                    "}
            </div>
            {"\n                    "}
            <button
              disabled={!ready}
              className="icon-btn"
              onClick={(event) => dispatch("chat-0", event)}
              data-tooltip="Close Sidebar"
              style={{ border: "none", width: "32px", height: "32px" }}
            >
              {"\n                        "}
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <rect x="3" y="3" width="18" height="18" rx="2"></rect>
                <path d="M9 3v18"></path>
              </svg>
              {"\n                    "}
            </button>
            {"\n                "}
          </div>
          {"\n\n                "}
          <div className="sb-actions">
            {"\n                    "}
            <button
              disabled={!ready}
              className="icon-btn new-chat"
              onClick={(event) => dispatch("chat-1", event)}
            >
              {"\n                        "}
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
              >
                <path d="M12 5v14M5 12h14"></path>
              </svg>
              {"\n                        "}
              <Localized
                as="span"
                translationKey="chat.new_chat"
                data-i18n="chat.new_chat"
              >
                {"New Chat"}
              </Localized>
              {"\n                    "}
            </button>
            {"\n                    "}
            <button
              disabled={!ready}
              className="icon-btn"
              data-tooltip="Search"
              id="searchChatsBtn"
            >
              {"\n                        "}
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="11" cy="11" r="8"></circle>
                <path d="m21 21-4.3-4.3"></path>
              </svg>
              {"\n                    "}
            </button>
            {"\n                    "}
            <button
              disabled={!ready}
              className="icon-btn"
              data-tooltip="Archive"
            >
              {"\n                        "}
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M22 8-6 4 6 4V8Z"></path>
                <rect width="14" height="12" x="2" y="6" rx="2"></rect>
              </svg>
              {"\n                    "}
            </button>
            {"\n                "}
          </div>
          {"\n\n                "}
          <nav className="workspace-navigation" aria-label="Workspace">
            <button type="button" id="libraryBtn" className="workspace-nav-btn" disabled={!ready}><i className="far fa-images" aria-hidden="true"></i><span>Library</span></button>
          </nav>
          <section className="sidebar-projects" aria-label="Projects">
            <div className="sidebar-projects-header">
              <button type="button" id="projectToggleBtn" className="sidebar-projects-toggle" aria-expanded="true" aria-controls="projectSidebarList"><span>Projects</span><i className="fas fa-chevron-down" aria-hidden="true"></i></button>
              <button type="button" id="projectsBtn" className="sidebar-projects-add" disabled={!ready} aria-label="Create or manage projects" title="Create or manage projects"><i className="fas fa-plus" aria-hidden="true"></i></button>
            </div>
            <div id="projectSidebarList" className="project-sidebar-list" aria-label="Projects"></div>
          </section>
          <div className="history-container">
            <div className="recent-heading">Recent</div>
            {"\n                    "}
            <div className="history-list" id="historyList">
              {"\n                        "}
              <Localized
                as="div"
                translationKey="chat.no_history"
                style={{
                  fontSize: "0.85rem",
                  color: "#666",
                  padding: "10px 0",
                }}
                data-i18n="chat.no_history"
              >
                {"No messages yet"}
              </Localized>
              {"\n                    "}
            </div>
            {"\n                "}
          </div>
          {"\n\n                "}
          <div className="sidebar-footer">
            {"\n                    "}
            <div className="settings-wrapper">
              {"\n                        "}
              <div className="gemini-menu glass">
                {"\n                            "}
                <a href="#" className="gemini-menu-item">
                  {"\n                                "}
                  <i className="fas fa-history"></i>
                  {"\n                                "}
                  <span>{"Action History"}</span>
                  {"\n                            "}
                </a>
                {"\n                            "}
                <div className="menu-item-wrapper">
                  {"\n                                "}
                  <a
                    href="#"
                    className="gemini-menu-item"
                    onClick={(event) => dispatch("chat-2", event)}
                  >
                    {" "}
                    <i className="fas fa-magic"></i> <span>{"Theme"}</span>
                    {"\n                                    "}
                    <i className="fas fa-chevron-right chevron-right"></i>
                    {" \n                                "}
                  </a>
                  {"\n\n                                "}
                  <div className="theme-submenu" id="themeMenu">
                    {
                      "\n                                    \n                                    "
                    }
                    <div
                      className="submenu-item"
                      onClick={(event) => dispatch("chat-3", event)}
                      id="theme-system"
                    >
                      {"\n                                        "}
                      <span>{"System"}</span>
                      {"\n                                        "}
                      <i className="fas fa-check check-icon"></i>
                      {"\n                                    "}
                    </div>
                    {"\n\n                                    "}
                    <div
                      className="submenu-item"
                      onClick={(event) => dispatch("chat-4", event)}
                      id="theme-dark"
                    >
                      {"\n                                        "}
                      <span>{"Dark"}</span>
                      {"\n                                        "}
                      <i className="fas fa-check check-icon"></i>
                      {"\n                                    "}
                    </div>
                    {"\n\n                                    "}
                    <div
                      className="submenu-item"
                      onClick={(event) => dispatch("chat-5", event)}
                      id="theme-light"
                    >
                      {"\n                                        "}
                      <span>{"Light"}</span>
                      {"\n                                        "}
                      <i className="fas fa-check check-icon"></i>
                      {"\n                                    "}
                    </div>
                    {"\n                                "}
                  </div>
                  {"\n                            "}
                </div>
                {"\n                            "}
                <a href="/support" className="gemini-menu-item">
                  {"\n                                "}
                  <i className="fas fa-question-circle"></i>
                  {"\n                                "}
                  <span>{"Help Center"}</span>
                  {"\n                            "}
                </a>
                {"\n                            "}
                <a href="mailto:info@genyxo.com" className="gemini-menu-item">
                  {"\n                                "}
                  <i className="fas fa-question-circle"></i>
                  {"\n                                "}
                  <span>{"Send Feedback"}</span>
                  {"\n                            "}
                </a>
                {"\n                            "}
                <div className="menu-divider"></div>
                {"\n                                "}
                <div className="sb-section" style={{ marginTop: "20px" }}>
                  {"\n                                    "}
                  <h4
                    style={{
                      fontSize: "12px",
                      color: "#888",
                      textTransform: "uppercase",
                      marginBottom: "10px",
                      paddingLeft: "10px",
                    }}
                  >
                    {"Reference"}
                  </h4>
                  {
                    "\n                                    \n                                    "
                  }
                  <button
                    disabled={!ready}
                    className="sidebar-btn"
                    onClick={(event) => dispatch("chat-6", event)}
                  >
                    {"\n                                        "}
                    <i className="fas fa-shield-alt"></i>
                    {"\n                                        "}
                    <span>{"Privacy Policy"}</span>
                    {"\n                                    "}
                  </button>
                  {
                    "\n                                    \n                                    "
                  }
                  <button
                    disabled={!ready}
                    className="sidebar-btn"
                    onClick={(event) => dispatch("chat-7", event)}
                  >
                    {"\n                                        "}
                    <i className="fas fa-file-contract"></i>
                    {"\n                                        "}
                    <span>{"Terms of Service"}</span>
                    {"\n                                    "}
                  </button>
                  {
                    "\n                                    \n                                    "
                  }
                  <button
                    disabled={!ready}
                    className="sidebar-btn"
                    id="openFaqBtn"
                  >
                    {"\n                                        "}
                    <i className="fas fa-question-circle"></i>
                    {"\n                                        "}
                    <span>{"FAQ"}</span>
                    {"\n                                    "}
                  </button>
                  {"\n                                "}
                </div>
                {"\n                        "}
              </div>
              {"\n\n                        "}
              <button
                disabled={!ready}
                className="sidebar-btn settings-trigger"
              >
                {"\n                            "}
                <i className="fas fa-bars"></i>{" "}
                <span className="link-text">{"Menu"}</span>
                {"\n                        "}
              </button>
              {"\n                    "}
            </div>
            {"  \n                "}
          </div>
          {"\n            "}
        </div>
        {"\n\n            "}
        <div className="sidebar-mini">
          {"\n                "}
          <div
            className="mini-btn logo-toggle"
            onClick={(event) => dispatch("chat-8", event)}
            data-tooltip="Open Sidebar"
          >
            {"\n                    "}
            <div className="logo-circle">
              {"\n                        "}
              <SafeImage
                src="/images/logo.svg"
                width="24"
                height="24"
                fetchPriority="high"
                className="logo-icon mini-sidebar-logo"
                alt="Logo"
              />
              {"\n                    "}
            </div>
            {"\n                    "}
            <div className="icon-alt">
              {"\n                        "}
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <rect x="3" y="3" width="18" height="18" rx="2"></rect>
                <path d="M9 3v18"></path>
              </svg>
              {"\n                    "}
            </div>
            {"\n                "}
          </div>
          {"\n\n                "}
          <div className="mini-btn" data-tooltip="New Chat">
            {"\n                    "}
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
            >
              <path d="M12 5v14M5 12h14"></path>
            </svg>
            {"\n                "}
          </div>
          {"\n\n                "}
          <div className="mini-btn" id="railSearchBtn" data-tooltip="Search">
            {"\n                    "}
            <svg
              className="mini-sidebar-search-btn"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="11" cy="11" r="8"></circle>
              <path d="m21 21-4.3-4.3"></path>
            </svg>
            {"\n                "}
          </div>
          {"\n\n                "}
          <div
            style={{
              marginTop: "auto",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
            }}
          >
            {"\n                    "}
            <div className="mini-btn" data-tooltip="Shop">
              {"\n                        "}
              <a className="shop-btn-icon" href="/#products">
                {"   \n                            "}
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="8" cy="21" r="1"></circle>
                  <circle cx="19" cy="21" r="1"></circle>
                  <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"></path>
                </svg>
                {"\n                        "}
              </a>
              {" \n                    "}
            </div>
            {"\n                    "}
            <div className="sidebar-footer">
              {"\n                        "}
              <div className="settings-wrapper" data-tooltip="Menu">
                {"\n                            "}
                <div className="gemini-menu glass">
                  {"\n                                "}
                  <a href="#" className="gemini-menu-item">
                    {"\n                                    "}
                    <i className="fas fa-history"></i>
                    {"\n                                    "}
                    <span>{"Action History"}</span>
                    {"\n                                "}
                  </a>
                  {"\n                                "}
                  <div className="menu-item-wrapper">
                    {"\n                                    "}
                    <a
                      href="#"
                      className="gemini-menu-item"
                      onClick={(event) => dispatch("chat-9", event)}
                    >
                      {" "}
                      <i className="fas fa-magic"></i> <span>{"Theme"}</span>
                      {"\n                                        "}
                      <i className="fas fa-chevron-right chevron-right"></i>{" "}
                    </a>
                    {"\n\n                                    "}
                    <div className="theme-submenu" id="themeMenu">
                      {
                        "\n                                        \n                                        "
                      }
                      <div
                        className="submenu-item"
                        onClick={(event) => dispatch("chat-10", event)}
                        id="theme-system"
                      >
                        {"\n                                            "}
                        <span>{"System"}</span>
                        {"\n                                            "}
                        <i className="fas fa-check check-icon"></i>
                        {"\n                                        "}
                      </div>
                      {"\n\n                                        "}
                      <div
                        className="submenu-item"
                        onClick={(event) => dispatch("chat-11", event)}
                        id="theme-dark"
                      >
                        {"\n                                            "}
                        <span>{"Dark"}</span>
                        {"\n                                            "}
                        <i className="fas fa-check check-icon"></i>
                        {"\n                                        "}
                      </div>
                      {"\n\n                                        "}
                      <div
                        className="submenu-item"
                        onClick={(event) => dispatch("chat-12", event)}
                        id="theme-light"
                      >
                        {"\n                                            "}
                        <span>{"Light"}</span>
                        {"\n                                            "}
                        <i className="fas fa-check check-icon"></i>
                        {"\n                                        "}
                      </div>
                      {"\n                                    "}
                    </div>
                    {"\n                                "}
                  </div>
                  {"\n                                "}
                  <a href="/support" className="gemini-menu-item">
                    {"\n                                    "}
                    <i className="fas fa-question-circle"></i>
                    {"\n                                    "}
                    <span>{"Help Center"}</span>
                    {"\n                                "}
                  </a>
                  {"\n                                "}
                  <a href="mailto:info@genyxo.com" className="gemini-menu-item">
                    {"\n                                    "}
                    <i className="fas fa-question-circle"></i>
                    {"\n                                    "}
                    <span>{"Send Feedback"}</span>
                    {"\n                                "}
                  </a>
                  {"\n                                "}
                  <div className="menu-divider"></div>
                  {"\n                                "}
                  <div className="sb-section" style={{ marginTop: "20px" }}>
                    {"\n                                    "}
                    <h4
                      style={{
                        fontSize: "12px",
                        color: "#888",
                        textTransform: "uppercase",
                        marginBottom: "10px",
                        paddingLeft: "10px",
                      }}
                    >
                      {"Reference"}
                    </h4>
                    {
                      "\n                                    \n                                    "
                    }
                    <button
                      disabled={!ready}
                      className="sidebar-btn sidebar-mini-preference-btn"
                      onClick={(event) => dispatch("chat-13", event)}
                    >
                      {"\n                                        "}
                      <i className="fas fa-shield-alt"></i>
                      {"\n                                        "}
                      <span>{"Privacy Policy"}</span>
                      {"\n                                    "}
                    </button>
                    {
                      "\n                                    \n                                    "
                    }
                    <button
                      disabled={!ready}
                      className="sidebar-btn sidebar-mini-preference-btn"
                      onClick={(event) => dispatch("chat-14", event)}
                    >
                      {"\n                                        "}
                      <i className="fas fa-file-contract"></i>
                      {"\n                                        "}
                      <span>{"Terms of Service"}</span>
                      {"\n                                    "}
                    </button>
                    {
                      "\n                                    \n                                    "
                    }
                    <button
                      disabled={!ready}
                      className="sidebar-btn sidebar-mini-preference-btn"
                      id="openFaqBtn"
                    >
                      {"\n                                        "}
                      <i className="fas fa-question-circle"></i>
                      {"\n                                        "}
                      <span>{"FAQ"}</span>
                      {"\n                                    "}
                    </button>
                    {"\n                                "}
                  </div>
                  {"\n                            "}
                </div>
                {"\n                            "}
                <button
                  disabled={!ready}
                  className="sidebar-btn settings-trigger"
                >
                  {"\n                                "}
                  <i className="fas fa-bars"></i>{" "}
                  <span className="link-text">{"Menu"}</span>
                  {"\n                            "}
                </button>
                {"\n                        "}
              </div>
              {"\n                    "}
            </div>
            {"\n                "}
          </div>
          {"\n            "}
        </div>
        {"\n        "}
      </aside>
      {"\n\n        "}
      <div className="sidebar-overlay" id="sidebar-overlay"></div></>}
      {"\n\n        "}
      <main className="main-container">
        {"\n            "}
        <header>
          {"\n                "}
          <div className="header-left">
            {"\n                    "}
            <button
              disabled={!ready}
              className="mobile-menu-btn"
              id={workspace ? "workspaceMobileToggle" : "sidebarToggle"}
              aria-label={workspace ? "Open navigation" : "Toggle menu"}
              onClick={workspace ? () => document.dispatchEvent(new CustomEvent("genyxo:workspace-toggle")) : undefined}
            >
              {"\n                        "}
              {workspace ? <WorkspaceIcon name="panel"/> : <i className="fa-solid fa-bars-staggered"></i>}
              {"\n                    "}
            </button>
            {"\n                "}
          </div>
          {"\n\n                "}
          <div
            ref={modelSelectorRef}
            className="model-select-wrapper model-selector"
            id="model-selector"
          >
            <div
              className={`custom-select${modelMenuOpen ? " open active" : ""}`}
              id="customModelSelect"
              role="button"
              tabIndex={0}
              aria-haspopup="listbox"
              aria-expanded={modelMenuOpen}
              onClick={() => setModelMenuOpen((open) => !open)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setModelMenuOpen((open) => !open);
                }
              }}
            >
              <span className="current-model-name">
                <img
                  className="model-option-icon"
                  src={activeModelMeta.icon}
                  alt=""
                  width={22}
                  height={22}
                  aria-hidden="true"
                />
                <span className="model-option-label">{activeModelMeta.label}</span>
              </span>
              {workspace ? <span className="caret gx-caret"><WorkspaceIcon name="chevron-down" size={16} /></span> : <i className="fas fa-chevron-down caret"></i>}
              <div
                className={`model-picker-menu${modelMenuOpen ? " show" : ""}`}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="model-picker-tabs" data-active-mode={modelMode} role="tablist" aria-label="Creation mode">
                  {(["chat", "image", "video"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      data-mode={mode}
                      role="tab"
                      aria-selected={modelMode === mode}
                      onClick={() => setModelMode(mode)}
                    >
                      {mode.charAt(0).toUpperCase() + mode.slice(1)}
                    </button>
                  ))}
                </div>
                <input
                  className="model-picker-search"
                  type="search"
                  value={modelSearch}
                  onChange={(e) => setModelSearch(e.target.value)}
                  placeholder="Search models"
                  aria-label="Search models"
                />
                <ul className="custom-options" role="listbox" aria-label="Compatible models">
                  {groupedModels.length === 0 ? (
                    <li className="model-picker-empty" role="option" aria-disabled="true" aria-selected="false">
                      {modelMode === "video" ? copy.videoUnavailable : "No models found"}
                    </li>
                  ) : (
                    groupedModels.map(([provider, items]) => {
                      const closed = items.length > LONG_GROUP && isOwnModel(items[0].id);
                      const isCollapsed = !modelSearch.trim() && (collapsedProviders[provider] ?? closed);
                      return (
                        <li key={provider} className="model-provider" role="presentation">
                          <button
                            type="button"
                            className="model-provider-heading"
                            aria-expanded={!isCollapsed}
                            onClick={() => toggleProvider(provider, closed)}
                          >
                            <span>{provider}</span>
                            <span style={{ marginLeft: "auto", opacity: 0.65, fontSize: "11px" }}>
                              {isCollapsed ? "+" : "−"}
                            </span>
                          </button>
                          <ul className="model-provider-options" hidden={isCollapsed}>
                            {(isCollapsed ? [] : items).map((model) => (
                              <li
                                key={model.id}
                                role="option"
                                tabIndex={0}
                                aria-selected={selectedModel === model.id}
                                className={selectedModel === model.id ? "active" : undefined}
                                onClick={() => handleSelectModel(model.id)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    handleSelectModel(model.id);
                                  }
                                }}
                              >
                                <img
                                  className="model-option-icon"
                                  src={model.icon}
                                  alt=""
                                  width={20}
                                  height={20}
                                  aria-hidden="true"
                                />
                                <span className="model-option-label">{model.label}</span>
                                {model.credits ? (
                                  <span className="model-option-credits">{model.credits} cr</span>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        </li>
                      );
                    })
                  )}
                </ul>
                {modelMode === "chat" && (
                  <a className="model-own-key" href="/profile#keys" onKeyDown={(e) => e.stopPropagation()}>
                    {ownModels.length ? t("account.own_key_manage", "Manage your API keys") : t("account.own_key_use", "Use your own API key")}
                  </a>
                )}
              </div>
            </div>
            {"\n\n                        "}
            <select
              disabled={!ready}
              id="modelSelect"
              style={{ display: "none" }}
              defaultValue="google/gemini-3.5-flash-lite"
            >
              {"\n                            "}
              <option value="auto">{"Auto"}</option>
              {ownOptions.map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}
              {/* Paid models: credits per message, as in the backend price list. */}
              <option value="anthropic/claude-opus-5.5" data-credits="75">{"Claude Opus 5.5"}</option>
              <option value="anthropic/claude-fable-5.2" data-credits="150">{"Claude Fable 5.2"}</option>
              <option value="anthropic/claude-fable-5.1" data-credits="185">{"Claude Fable 5.1"}</option>
              <option value="anthropic/claude-fable-5" data-credits="185">{"Claude Fable 5"}</option>
              <option value="anthropic/claude-opus-5" data-credits="95">{"Claude Opus 5"}</option>
              <option value="anthropic/claude-sonnet-5.5" data-credits="40">{"Claude Sonnet 5.5"}</option>
              <option value="anthropic/claude-sonnet-5" data-credits="40">{"Claude Sonnet 5"}</option>
              <option value="anthropic/claude-haiku-5.5" data-credits="5">{"Claude Haiku 5.5"}</option>
              <option value="openai/gpt-6.2-astra" data-credits="150">{"GPT-6.2 Astra"}</option>
              <option value="openai/gpt-6-astra" data-credits="185">{"GPT-6 Astra"}</option>
              <option value="openai/gpt-6.2-sol" data-credits="40">{"GPT-6.2 Sol"}</option>
              <option value="openai/gpt-6.1-sol" data-credits="40">{"GPT-6.1 Sol"}</option>
              <option value="openai/gpt-6-sol" data-credits="40">{"GPT-6 Sol"}</option>
              <option value="openai/gpt-6.1-terra" data-credits="20">{"GPT-6.1 Terra"}</option>
              <option value="openai/gpt-6-luna" data-credits="5">{"GPT-6 Luna"}</option>
              <option value="google/gemini-4-argon" data-credits="40">{"Gemini 4 Argon"}</option>
              <option value="google/gemini-4-carbon" data-credits="40">{"Gemini 4 Carbon"}</option>
              <option value="google/gemini-4-neon" data-credits="60">{"Gemini 4 Neon"}</option>
              <option value="google/gemini-4-hydrogen" data-credits="30">{"Gemini 4 Hydrogen"}</option>
              <option value="google/gemini-3.5-flash">{"Gemini 3.5 Flash"}</option>
              <option value="google/gemini-3.5-flash-lite">{"Gemini 3.5 Flash-Lite"}</option>
              <option value="google/gemini-2.5-flash">{"Gemini 2.5 Flash"}</option>
              <option value="google/gemini-3.1-flash-lite">{"Gemini 3.1 Flash-Lite"}</option>
              <option value="groq/openai/gpt-oss-120b">{"GPT-OSS 120B"}</option>
              <option value="groq/openai/gpt-oss-20b">{"GPT-OSS 20B"}</option>
              <option value="groq/qwen/qwen3.8-27b">{"Qwen 3.8"}</option>
              <option value="cf/qwen/qwen2.5-coder-32b-instruct">{"Qwen 2.5 Coder"}</option>
              <option value="cf/meta/llama-3.3-70b-instruct-fp8-fast">{"Llama 3.3 70B"}</option>
              <option value="cf/meta/llama-4-scout-17b-16e-instruct">{"Llama 4 Scout"}</option>
              <option value="nim/mistralai/mistral-large-4-1t-a52b">{"Mistral Large 4"}</option>
              <option value="cf/mistralai/mistral-small-3.1-24b-instruct">{"Mistral Small 3.1"}</option>
              <option value="nim/minimaxai/minimax-m3.1-flash">{"MiniMax M3.1 Flash"}</option>
              <option value="nim/stepfun-ai/step-5-preview">{"Step 5"}</option>
              <option value="cf/zai-org/glm-4.7-flash">{"GLM 4.7 Flash"}</option>
              <option value="nvidia/nemotron-3-ultra-550b-a55b:free">{"Nemotron 3 Ultra"}</option>
              <option value="nvidia/nemotron-3.5-super-vl:free">{"Nemotron 3.5 Super"}</option>
              <option value="nvidia/nemotron-3.5-lightning:free">{"Nemotron 3.5 Lightning"}</option>
              <option value="nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free">{"Nemotron 3 Nano Omni"}</option>
              <option value="nim/nvidia/nemotron-3.5-bolt-e4b">{"Nemotron 3.5 Bolt"}</option>
              <option value="google/gemma-4-31b-it:free">{"Gemma 4"}</option>
              <option value="cf/ibm-granite/granite-4.0-h-micro">{"Granite 4.0 Micro"}</option>
              <option value="recursive/flint-v1.0:free">{"Flint 1.0"}</option>
              <option value="liquid/lfm-3-1.7b:free">{"LFM 3"}</option>
              <option value="cf/black-forest-labs/flux-2-dev">{"FLUX.2 Dev"}</option>
              <option value="cf/leonardo/lucid-origin">{"Lucid Origin"}</option>
              <option value="cf/black-forest-labs/flux-2-klein-9b">{"FLUX.2 Klein 9B"}</option>
              <option value="cf/leonardo/phoenix-1.0">{"Phoenix 1.0"}</option>
              <option value="cf/black-forest-labs/flux-2-klein-4b">{"FLUX.2 Klein 4B"}</option>
              <option value="nim/black-forest-labs/flux.1-schnell">{"FLUX.1 Schnell"}</option>
            </select>
            {"\n                "}
          </div>
          {"\n\n                "}
          <div className="header-actions">
            <button type="button" id="activeProjectBtn" className="active-project-btn" hidden disabled={!ready}></button>
            {"\n\n                    "}
            <div className="header-right">
              {workspace && isChatRoute && <ChatHeaderActions />}
              <div className="credits-display" id="credits-btn">
                {"\n                            "}
                <button
                  disabled={!ready}
                  id="creditsBtn"
                  className="creditsBtn primary"
                  onClick={(event) => dispatch("chat-15", event)}
                >
                  {"\n                                "}
                  <span className="credits-gem" aria-hidden="true">{workspace ? <WorkspaceIcon name="gem" size={14} /> : "✦"}</span>
                  {" \n                                "}
                  <span id="creditBalance">{"0"}</span>
                  <span className="credits-unit">credits</span>
                  <span className="credits-cta hide-on-mobile credits-text">
                    {"Add credits"}
                  </span>
                  {"\n                            "}
                </button>
                {"\n                        "}
              </div>
              {"\n\n                        "}
              <AvatarNavbar ready={ready} />
              {"\n                    "}
            </div>
            {"\n                "}
          </div>
          {"\n            "}
        </header>
        {"\n            "}
        <div id="chatContainer" aria-hidden={!isChatRoute ? true : undefined}>
          {"\n                "}
          <div
            className={`welcome-container${showWelcome ? "" : " hidden"}`}
            id="welcomeScreen"
            hidden={!showWelcome}
          >
            <div className="logo-wrapper">
              <div className="glow-effect"></div>
              <div className="logo-inner">
                <SafeImage className="welcome-logo-genyxo" src="/images/logo.svg" width="46" height="46" fetchPriority="high" alt="Logo" />
              </div>
            </div>
            {workspace && <div className="gx-welcome-orb"><GenyxoOrb size={112} /></div>}
            <h1 className="welcome-text">{workspace ? <WelcomeGreeting /> : "What can we create together?"}</h1>
            <p className="welcome-subtext">{workspace ? "Every leading model, one credit balance. Ask anything or pick a starting point." : "Ask anything, or choose a way to begin."}</p>
            {workspace && showWelcome && <ContinueChat />}
            {workspace && showWelcome && <FirstSteps onExample={(text) => receiveDraft({ text })} />}
            {!workspace && <div className="features-grid">
              <button type="button" className="feature-card" onClick={(event) => dispatch("chat-16", event)} disabled={!ready}>
                <i className="fas fa-image cyan-icon"></i>
                <span>{"Create an image"}</span>
              </button>
              <button type="button" className="feature-card" onClick={(event) => dispatch("chat-17", event)} disabled={!ready}>
                <i className="fas fa-code cyan-icon"></i>
                <span>{"Help me code"}</span>
              </button>
              <button type="button" className="feature-card" onClick={(event) => dispatch("chat-18", event)} disabled={!ready}>
                <i className="fas fa-video cyan-icon"></i>
                <span>{"Make a video"}</span>
              </button>
            </div>}
          </div>
          <div className="messages-container" id="chatBox">
            {workspace && messages.length === 0 && activeConversationId && history?.status === "loading" ? <ChatSkeleton /> : null}
            {workspace && messages.length === 0 && activeConversationId && history?.status === "error" ? <div className={stateStyles.problem} role="alert"><p>{copy.loadFailed}</p><button type="button" className={stateStyles.button} onClick={() => void loadChat(activeConversationId, { force: true })}>{copy.retry}</button></div> : null}
            {messages.length > 0 ? <VirtualizedMessageList key={convKey} messages={messages} olderLabel={history?.hasMore ? copy.older : undefined} onOlder={activeConversationId ? () => loadOlder(activeConversationId).catch(() => pushToast(copy.loadFailed, "error")) : undefined} /> : null}
            {"\n                "}
          </div>
          {"\n\n                "}
          <div className="typing-indicator" id="typingIndicator">
            {"\n                    "}
            <div className="dot"></div>
            <div className="dot"></div>
            <div className="dot"></div>
            {"\n                "}
          </div>
          {"\n\n                "}
          {workspace && <ChatSync onDraft={receiveDraft} />}
          {workspace && <ChatHandoff onFiles={addFiles} onNotice={pushToast} />}
          {workspace && <VoiceStage />}
          <div className="chat-input-container">
            {workspace && <button type="button" id="scrollBottomBtn" className="gx-scroll-bottom" aria-label="Scroll to latest message" tabIndex={-1}><WorkspaceIcon name="arrow-down" size={18} /></button>}
            {"\n                    "}
            <div className="input-wrapper" id="dropZone" onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }} onDrop={(event) => { if (!event.dataTransfer.files.length) return; event.preventDefault(); addFiles(Array.from(event.dataTransfer.files)); }} onPaste={(event) => { const pasted = Array.from(event.clipboardData.files); if (!pasted.length) return; event.preventDefault(); addFiles(pasted); }}>
              {"\n                        "}
              <div id="dropOverlay" className="drop-overlay">
                {"\n                            "}
                <div className="drop-message">
                  {"\n                                "}
                  <i className="fas fa-cloud-upload-alt"></i>
                  {" \n                                "}
                  <span>{"Drop the file here"}</span>
                  {"\n                                "}
                  <span>{"Drop up to 5 files (max 50MB)"}</span>
                  {"\n                            "}
                </div>
                {"\n                        "}
              </div>
              {"\n\n                        "}
              <div className="unified-preview-area" id="unifiedPreviewArea">
                {"\n                            "}
                <div className="preview-scroll-container">
                  {"\n                                "}
                  <div id="allPreviewItems" className="all-preview-items"></div>
                  {"\n                            "}
                </div>
                {"\n                        "}
              </div>
              {"\n\n                        "}
              {attachments.length > 0 && <div className={stateStyles.files}>{attachments.map((item) => <span className={stateStyles.file} key={item.id}>{item.previewUrl ? <SafeImage src={item.previewUrl} alt="" /> : <WorkspaceIcon name="file" size={18} />}<span>{item.name}</span><button type="button" aria-label={`${copy.remove}: ${item.name}`} onClick={() => { if (item.previewUrl) URL.revokeObjectURL(item.previewUrl); useConversationStore.getState().removeAttachment(item.id); }}><WorkspaceIcon name="close" size={14} /></button></span>)}</div>}
              <div className="input-form-wrapper">
                {"\n                            "}
                <form
                  className={`input-form${draft.trim() || attachments.length ? " has-content" : ""}${isStreaming ? " is-generating" : ""}`}
                  id="chatForm"
                  onSubmit={handleFormSubmit}
                >
                  {"\n                                "}
                  {workspace ? <>
                    <input disabled={!ready} type="file" accept="image/*" multiple hidden id="photoInput" onChange={(event) => { addFiles(Array.from(event.target.files || [])); event.target.value = ""; }} />
                    <input disabled={!ready} type="file" multiple hidden id="fileInput" onChange={(event) => { addFiles(Array.from(event.target.files || [])); event.target.value = ""; }} />
                    <ComposerPlusMenu disabled={!ready} />
                  </> : <>
                  <div className="attachment-menu" id="attachmentMenu">
                    {"\n                                    "}
                    <label className="plus-menu-item">
                      {"\n                                        "}
                      <i className="fas fa-image cyan-icon"></i>
                      {"\n                                        "}
                      <span className="text-box">{"Add Photo"}</span>
                      {"\n                                        "}
                      <input
                        disabled={!ready}
                        type="file"
                        accept="image/*"
                        multiple={true}
                        hidden={true}
                        id="photoInput"
                      />
                      {"\n                                    "}
                    </label>
                    {"\n                                    "}
                    <label className="plus-menu-item">
                      {"\n                                        "}
                      <i className="fas fa-file-alt cyan-icon"></i>
                      {"\n                                        "}
                      <span className="text-box">{"Add Files"}</span>
                      {"\n                                        "}
                      <input
                        disabled={!ready}
                        type="file"
                        accept=".docx,.pdf,.txt,.html,.htm,.css,.js,.mjs,.cjs,.ts,.jsx,.tsx,.py,.cpp,.cxx,.cc,.c,.h,.hpp,.java,.cs,.go,.rs,.php,.rb,.swift,.kt,.dart,.json,.xml,.md,.csv,.sql,.sh,.ps1,.yaml,.yml,text/*,application/pdf,application/json"
                        multiple={true}
                        hidden={true}
                        id="fileInput"
                      />
                      {"\n                                    "}
                    </label>
                    {"\n                                "}
                  </div>
                  {"  \n\n                                "}
                  <button
                    disabled={!ready}
                    type="button"
                    className="plus-btn"
                    id="plusBtn"
                    data-tooltip="Add Files"
                  >
                    {"\n                                    "}
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                    {"\n                                "}
                  </button>
                  {
                    "\n                                \n                                "
                  }
                  </>}
                  <div className="input-content">
                    {"\n                                    "}
                    <div className="textarea-wrapper">
                      {"\n                                        "}
                      <textarea
                        disabled={!ready}
                        id="userInput"
                        placeholder="Message Genyxo..."
                        rows={1}
                        value={draft}
                        onChange={(e) => setDraft(convKey, e.target.value)}
                        onKeyDown={handleInputKeyDown}
                      />
                      <span className="composer-scrollbar" aria-hidden="true"><span className="composer-scrollbar-thumb" /></span>
                      {"\n                                    "}
                    </div>
                    {"\n                                "}
                  </div>
                  {"\n\n                                "}
                  <DictationControl hidden={!interactionSettings.dictationEnabled} disabled={!ready} onText={insertSpoken} />
                  {workspace && <VoiceControls />}
{workspace && <button type="button" className="gx-stop-btn" id="stopBtn" aria-label={copy.stop} title={copy.stop} onClick={handleStop}><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><rect x="1" y="1" width="12" height="12" rx="3.2" fill="currentColor" /></svg></button>}
                  <button
                    disabled={!ready}
                    type="submit"
                    className="send-btn"
                    id="sendBtn"
                    aria-label={copy.send}
                  >
                    {"\n                                    "}
                    {workspace ? <WorkspaceIcon name="arrow-up" /> : <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>}
                    {"\n                                "}
                  </button>
                  {"\n                            "}
                </form>
                {"\n                        "}
              </div>
              {"\n                    "}
            </div>
            {"\n                    "}
            <div className="footer-text">
              {"AI is smart, but not perfect. Double-check important info!"}
            </div>
            {"\n                "}
          </div>
          {"\n            "}
        </div>
        {"\n        "}
        {!isChatRoute && <section className="workspace-route-content">{children}</section>}
      </main>
      {"\n    "}
    </div>
  );
}
