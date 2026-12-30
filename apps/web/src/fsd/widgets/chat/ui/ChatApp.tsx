"use client";
import { SafeImage } from "@/shared/ui/SafeImage";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { formatCredits } from "@/shared/lib/format-credits";
import { AvatarNavbar, useSessionProfile } from "@/entities/session";
import { CHAT_MODELS } from "@/entities/chat-model";
import { isOwnModel, useOwnModels } from "@/entities/own-keys";
import { CHAT_FILES } from "@/features/conversation/model/chat-files";
import { loadChat, loadOlder } from "@/features/conversation/model/chat-history";
import { conversationKey, savedMessageId, useConversationStore, type ChatMessageItem, type PendingAttachment } from "@/features/conversation/model/conversation-store";
import { quoteMessage } from "@/features/conversation/model/quote";
import { DictationControl } from "@/features/dictation";
import { useWorkspace, workspaceRequest } from "@/features/workspace";
import { useLanguage, type Language } from "@/shared/i18n";
import { getInteractions, getServerInteractions, matchesShortcut, subscribeInteractions } from "@/shared/lib/interaction-settings";
import { usePlatformStore } from "@/shared/model/platform-store";
import { GenyxoOrb } from "@/shared/ui/GenyxoOrb";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { rememberedModel, rememberModel } from "../model/model-choice";
import { useComposerSize } from "../model/use-composer-size";
import { useLiveVoice } from "../model/use-live-voice";
import { originalId, useAnswerActions } from "../model/use-answer-actions";
import { useChatTurns, type TurnPlace } from "../model/use-chat-turns";
import { AlternativeDialog, CompareDialog } from "./AnswerDialogs";
import { ChatHeaderActions } from "./ChatHeaderActions";
import type { MessageActions } from "./ChatMessages";
import { ChatSkeleton } from "./ChatSkeleton";
import { ChatSync, type ChatDraft } from "./ChatSync";
import { ComposerPlusMenu } from "./ComposerPlusMenu";
import { ChatHandoff, ContinueChat } from "./ContinueChat";
import { FirstSteps } from "./FirstSteps";
import { describeModel, ModelPicker, useChatModels } from "./ModelPicker";
import { NextSuggestion } from "./NextSuggestion";
import { SketchDialog } from "./SketchDialog";
import { copyAsWritten } from "./StreamingMessageRenderer";
import { VirtualizedMessageList } from "./VirtualizedMessageList";
import { VoiceControls, VoiceStage } from "./VoiceMode";
import { WelcomeGreeting } from "./WelcomeGreeting";
import "./action-card.css";
import stateStyles from "./chat-state.module.css";

const EMPTY_MESSAGES: ChatMessageItem[] = [];
const LOW_BALANCE = 10;

const chatMessages: Record<Language, {
  send: string;
  stop: string;
  loadFailed: string;
  retry: string;
  older: string;
  fileCount: string;
  remove: string;
}> = {
  en: {
    send: "Send message",
    stop: "Stop the answer",
    loadFailed: "Couldn't load this chat.",
    retry: "Try again",
    older: "Show earlier messages",
    fileCount: "You can attach up to 5 files.",
    remove: "Remove",
  },
  uk: {
    send: "Надіслати повідомлення",
    stop: "Зупинити відповідь",
    loadFailed: "Не вдалося завантажити чат.",
    retry: "Спробувати ще раз",
    older: "Показати давніші повідомлення",
    fileCount: "Можна прикріпити до 5 файлів.",
    remove: "Прибрати",
  },
  es: {
    send: "Enviar mensaje",
    stop: "Detener la respuesta",
    loadFailed: "No se pudo cargar este chat.",
    retry: "Reintentar",
    older: "Mostrar mensajes anteriores",
    fileCount: "Puedes adjuntar hasta 5 archivos.",
    remove: "Quitar",
  },
  de: {
    send: "Nachricht senden",
    stop: "Antwort stoppen",
    loadFailed: "Dieser Chat konnte nicht geladen werden.",
    retry: "Erneut versuchen",
    older: "Ältere Nachrichten anzeigen",
    fileCount: "Du kannst bis zu 5 Dateien anhängen.",
    remove: "Entfernen",
  },
  fr: {
    send: "Envoyer le message",
    stop: "Arrêter la réponse",
    loadFailed: "Impossible de charger ce chat.",
    retry: "Réessayer",
    older: "Afficher les messages précédents",
    fileCount: "Vous pouvez joindre jusqu’à 5 fichiers.",
    remove: "Retirer",
  },
};

const composerField = () => document.getElementById("userInput") as HTMLTextAreaElement | null;
const currentKey = () => conversationKey(useConversationStore.getState().activeConversationId);
const draftNow = () => usePlatformStore.getState().draftsByConversation[currentKey()] ?? "";

export function ChatApp({ ready, isChatRoute = true, children }: { ready: boolean; isChatRoute?: boolean; children?: ReactNode }) {
  const { settings: interactionSettings } = useSyncExternalStore(subscribeInteractions, getInteractions, getServerInteractions);
  const { lang, t } = useLanguage();
  const copy = chatMessages[lang];
  const profile = useSessionProfile();
  const { generatingIds, projects } = useWorkspace();
  const activeConversationId = useConversationStore((s) => s.activeConversationId);
  const convKey = conversationKey(activeConversationId);
  const messages = useConversationStore((s) => s.messagesByConversation[convKey] ?? EMPTY_MESSAGES);
  const history = useConversationStore((s) => (activeConversationId ? s.historyByConversation[activeConversationId] : undefined));
  const attachments = useConversationStore((s) => s.attachments);
  const selectedModel = useConversationStore((s) => s.selectedModel);
  const isStreaming = useConversationStore((s) => s.isStreaming);
  const draft = usePlatformStore((s) => s.draftsByConversation[convKey] ?? "");
  const setDraft = usePlatformStore((s) => s.setDraft);
  const clearDraft = usePlatformStore((s) => s.clearDraft);
  const pushToast = usePlatformStore((s) => s.pushToast);
  const { run, send, stop, retry, takeBack, canRetry } = useChatTurns();
  const answers = useAnswerActions();
  const [showLatest, setShowLatest] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const [marked, setMarked] = useState<PendingAttachment | null>(null);
  const [dialog, setDialog] = useState<{ kind: "alternative" | "compare"; message: ChatMessageItem } | null>(null);

  const lastMessage = messages.at(-1);
  const answering = !isStreaming && lastMessage?.role === "user" && generatingIds.includes(Number(activeConversationId));
  const busy = isStreaming || answering;

  const models = useChatModels();
  const ownModels = useOwnModels();
  const chooseModel = useCallback((id: string) => {
    useConversationStore.getState().setSelectedModel(id);
    rememberModel(id);
  }, []);
  const [savedModel, setSavedModel] = useState("");
  const usualModel = isOwnModel(savedModel) && !ownModels.some(({ id }) => id === savedModel) ? "" : savedModel;
  useEffect(() => {
    const remembered = rememberedModel();
    if (isOwnModel(remembered) || CHAT_MODELS.some(({ id, mode }) => id === remembered && mode === "chat")) useConversationStore.getState().setSelectedModel(remembered);
    const receive = (event: Event) => {
      const model = (event as CustomEvent<{ preferences?: { defaultModel?: string | null } }>).detail?.preferences?.defaultModel ?? "";
      setSavedModel(isOwnModel(model) || CHAT_MODELS.some(({ id }) => id === model) ? model : "");
    };
    document.addEventListener("genyxo:workspace-data", receive);
    return () => document.removeEventListener("genyxo:workspace-data", receive);
  }, []);
  useEffect(() => {
    if (!activeConversationId && usualModel) useConversationStore.getState().setSelectedModel(usualModel);
  }, [activeConversationId, usualModel]);

  const fillDraft = useCallback(
    (text: string) => {
      setDraft(currentKey(), text);
      requestAnimationFrame(() => {
        const field = composerField();
        field?.focus();
        field?.setSelectionRange(field.value.length, field.value.length);
        field?.dispatchEvent(new Event("input", { bubbles: true }));
      });
    },
    [setDraft],
  );
  const insertSpoken = (spoken: string) => {
    const typed = draftNow().trimEnd();
    fillDraft(typed ? `${typed} ${spoken}` : spoken);
  };
  useComposerSize(draft);
  const projectRef = useRef<number | null>(null);
  const [projectId, setProjectId] = useState<number | null>(null);
  useLiveVoice(projectRef);
  const presetRef = useRef<number | null>(null);
  const [sendRequest, setSendRequest] = useState(0);
  const addFiles = useCallback(
    (files: readonly File[]) => {
      const store = useConversationStore.getState();
      const room = CHAT_FILES - store.attachments.length;
      if (files.length > room) pushToast(copy.fileCount, "info");
      files.slice(0, Math.max(0, room)).forEach((file) => store.addAttachment({ id: crypto.randomUUID(), name: file.name, mimeType: file.type, size: file.size, file, previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined }));
    },
    [copy, pushToast],
  );
  const receiveDraft = useCallback(
    ({ text, files, send: now }: ChatDraft) => {
      if (files?.length) addFiles(files);
      if (text !== undefined) fillDraft(text);
      if (now) requestAnimationFrame(() => setSendRequest((value) => value + 1));
    },
    [addFiles, fillDraft],
  );
  useEffect(() => {
    const project = (event: Event) => { projectRef.current = (event as CustomEvent<{ projectId: number | null }>).detail?.projectId ?? null; setProjectId(projectRef.current); };
    const preset = (event: Event) => { presetRef.current = (event as CustomEvent<{ presetId: number | null }>).detail?.presetId ?? null; };
    document.addEventListener("genyxo:workspace-active-project", project);
    document.addEventListener("genyxo:workspace-preset", preset);
    return () => {
      document.removeEventListener("genyxo:workspace-active-project", project);
      document.removeEventListener("genyxo:workspace-preset", preset);
    };
  }, []);

  const handleStop = useCallback(() => {
    if (stop()) return;
    const conversationId = Number(useConversationStore.getState().activeConversationId);
    if (conversationId) void workspaceRequest("stop", { method: "POST", body: JSON.stringify({ conversationId }) }).catch(() => undefined);
  }, [stop]);

  useEffect(() => {
    if (!busy) return;
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector("dialog[open], [popover]:popover-open, .model-picker-menu.show, .bot-more-menu.show, .gx-canvas.is-open, .gx-cp")) return;
      handleStop();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [busy, handleStop]);

  const handleSend = useCallback(async (background = false) => {
    const store = useConversationStore.getState();
    const key = currentKey();
    const text = draftNow().trim();
    if ((!text && !store.attachments.length) || busy) return;
    const form = document.getElementById("chatForm") as HTMLFormElement | null;
    const { voiceTurn, voiceModel, voiceLanguage } = form?.dataset ?? {};
    if (form) ["voiceTurn", "voiceModel", "voiceLanguage"].forEach((name) => delete form.dataset[name]);
    const collected: { presetId?: number | null; mode?: "search" | "research" | "agent"; places?: TurnPlace[] } = {};
    document.dispatchEvent(new CustomEvent("genyxo:composer-collect", { detail: collected }));
    clearDraft(key);
    const started = await send({
      text,
      model: (voiceTurn && voiceModel) || store.selectedModel,
      mode: collected.mode,
      places: collected.places,
      presetId: collected.presetId ?? (store.activeConversationId ? undefined : (presetRef.current ?? undefined)),
      projectId: projectRef.current,
      voice: Boolean(voiceTurn),
      language: voiceLanguage,
      background,
    });
    if (started) document.dispatchEvent(new CustomEvent("genyxo:composer-sent"));
    else setDraft(key, text);
  }, [busy, clearDraft, send, setDraft]);
  const sendRef = useRef(handleSend);
  useEffect(() => { sendRef.current = handleSend; }, [handleSend]);
  useEffect(() => { if (sendRequest) void sendRef.current(); }, [sendRequest]);

  const editFailed = useCallback(
    (id: string) => {
      const turn = takeBack(id);
      if (!turn) return;
      if (turn.files?.length) addFiles(turn.files.map((file) => new File([Uint8Array.from(atob(file.data), (char) => char.charCodeAt(0))], file.name, { type: file.mime_type })));
      fillDraft(turn.text);
    },
    [addFiles, fillDraft, takeBack],
  );
  const actions = useMemo<MessageActions>(
    () => ({
      ...answers,
      edit: fillDraft,
      retry: (id) => retry(id),
      editFailed,
      canRetry,
      alternative: (message) => setDialog({ kind: "alternative", message }),
      compare: (message) => setDialog({ kind: "compare", message }),
      startPlan: (text) => {
        const store = useConversationStore.getState();
        if (store.isStreaming) pushToast(t("chat.actions.wait", "Wait for the current answer to finish."), "info");
        else void run({ text, model: store.selectedModel });
      },
    }),
    [answers, canRetry, editFailed, fillDraft, pushToast, retry, run, t],
  );

  useEffect(() => {
    const command = (event: Event) => {
      const { action } = (event as CustomEvent<{ action: string }>).detail;
      const list = useConversationStore.getState().messagesByConversation[currentKey()] ?? [];
      const answer = list.findLast((message) => message.role === "assistant");
      if (action === "stop") handleStop();
      else if (action === "edit-last") {
        const question = list.findLast((message) => message.role === "user");
        if (question) fillDraft(question.content);
      } else if (action === "regenerate" && answer && !answer.isStreaming) {
        if (canRetry(answer.id)) retry(answer.id);
        else if (answer.model) answers.answerWith(answer, answer.model).catch((error: unknown) => pushToast(error instanceof Error ? error.message : copy.loadFailed, "error"));
      } else if (action === "copy-last" && answer) answers.copy(answer.content);
      else if (action === "copy-code") {
        const code = [...(answer?.content ?? "").matchAll(/```[^\n]*\n([\s\S]*?)```/g)].at(-1)?.[1];
        if (code) answers.copy(code);
      }
    };
    const ask = (event: Event) => {
      const { quote, question } = (event as CustomEvent<{ quote: string; question: string }>).detail;
      const store = useConversationStore.getState();
      if (store.isStreaming) pushToast(t("chat.actions.wait", "Wait for the current answer to finish."), "info");
      else void run({ text: quoteMessage(quote, question), model: store.selectedModel });
    };
    document.addEventListener("genyxo:chat-command", command);
    document.addEventListener("genyxo:ask-about", ask);
    return () => {
      document.removeEventListener("genyxo:chat-command", command);
      document.removeEventListener("genyxo:ask-about", ask);
    };
  }, [answers, canRetry, copy, fillDraft, handleStop, pushToast, retry, run, t]);

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void handleSend();
  };
  const handleInputKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const background = matchesShortcut(event.nativeEvent, "backgroundSend");
    if (event.defaultPrevented || (!background && !matchesShortcut(event.nativeEvent, "send"))) return;
    event.preventDefault();
    void handleSend(background);
  };

  const loading = messages.length === 0 && Boolean(activeConversationId);
  const showWelcome = messages.length === 0 && (!activeConversationId || history?.status === "ready");
  const active = describeModel(models, selectedModel);
  const balance = profile?.credits != null ? Number(profile.credits) : null;
  const needsCredits = balance !== null && (balance < LOW_BALANCE || (active.credits ?? 0) > balance);
  const project = projects.find(({ id }) => id === projectId);
  const suggestions = !busy && lastMessage?.role === "assistant" ? (lastMessage.next ?? []) : [];
  const compared = dialog?.kind === "compare" ? messages.filter((message) => message.role === "assistant" && (String(savedMessageId(message)) === originalId(dialog.message) || message.alternativeTo === originalId(dialog.message))) : [];

  return (
    <div className={`app-container workspace-chat-app${isChatRoute ? "" : " workspace-other-route"}`} id="app">
      <main className="main-container">
        <header>
          <div className="header-left">
            <button disabled={!ready} className="mobile-menu-btn" id="workspaceMobileToggle" aria-label={t("workspace.open_navigation", "Open navigation")} onClick={() => document.dispatchEvent(new CustomEvent("genyxo:workspace-toggle"))}>
              <WorkspaceIcon name="panel" />
            </button>
          </div>
          <ModelPicker models={models} selected={selectedModel} onSelect={chooseModel} disabled={!ready} />
          <div className="header-actions">
            <div className="header-right">
              {isChatRoute && project && (
                <button type="button" id="activeProjectBtn" className={stateStyles.project} title={project.name} onClick={() => document.dispatchEvent(new CustomEvent("genyxo:workspace-project", { detail: { id: project.id } }))}>
                  <WorkspaceIcon name="folder" size={16} />
                  <span>{project.name}</span>
                </button>
              )}
              {isChatRoute && <ChatHeaderActions />}
              {(isChatRoute || needsCredits) && (
                <Link className="creditsBtn primary" data-low={needsCredits || undefined} id="creditsBtn" href="/checkout" aria-label={[profile && formatCredits(balance, lang), profile && t("workspace.credits", "credits"), t("account.top_up", "Add credits")].filter(Boolean).join(" ")}>
                  <span className="credits-gem" aria-hidden="true"><WorkspaceIcon name="gem" size={14} /></span>
                  {profile && <span id="creditBalance">{formatCredits(balance, lang)}</span>}
                  <span className="credits-cta">{t("account.top_up", "Add credits")}</span>
                </Link>
              )}
              {profile ? <AvatarNavbar profile={profile} /> : <Link id="loginBtn" className="gx-header-signin" href="/sign-in">{t("workspace.signin", "Sign in")}</Link>}
            </div>
          </div>
        </header>
        <div id="chatContainer" aria-hidden={!isChatRoute ? true : undefined}>
          <div className={`welcome-container${showWelcome ? "" : " hidden"}`} id="welcomeScreen" hidden={!showWelcome}>
            <div className="gx-welcome-orb"><GenyxoOrb size={112} /></div>
            <h1 className="welcome-text"><WelcomeGreeting /></h1>
            <p className="welcome-subtext">{t("chat.welcome_text", "Every leading model, one credit balance. Ask anything or pick a starting point.")}</p>
            {showWelcome && <ContinueChat />}
            {showWelcome && <FirstSteps onExample={fillDraft} />}
          </div>
          <div className="messages-container" id="chatBox" onCopy={copyAsWritten} ref={log} onScrollCapture={(event) => {
            const target = event.target as HTMLElement;
            if (target === log.current || target.getAttribute("role") === "log") {
              setShowLatest(target.scrollHeight - target.scrollTop - target.clientHeight > 180);
            }
          }}>
            {loading && history?.status === "loading" ? <ChatSkeleton /> : null}
            {loading && history?.status === "error" && activeConversationId ? (
              <div className={stateStyles.problem} role="alert">
                <p>{copy.loadFailed}</p>
                <button type="button" className={stateStyles.button} onClick={() => void loadChat(activeConversationId, { force: true })}>{copy.retry}</button>
              </div>
            ) : null}
            {messages.length > 0 ? (
              <VirtualizedMessageList
                key={convKey}
                messages={messages}
                models={models}
                actions={actions}
                answering={answering}
                olderLabel={history?.hasMore ? copy.older : undefined}
                onOlder={activeConversationId ? () => loadOlder(activeConversationId).catch(() => pushToast(copy.loadFailed, "error")) : undefined}
              />
            ) : null}
          </div>
          <ChatSync onDraft={receiveDraft} />
          <ChatHandoff onFiles={addFiles} onNotice={pushToast} />
          <VoiceStage />
          <div className="chat-input-container">
            <button type="button" id="scrollBottomBtn" className={showLatest && messages.length ? "gx-scroll-bottom is-visible" : "gx-scroll-bottom"} onClick={() => {
              const list = log.current?.querySelector<HTMLElement>('[role="log"]');
              if (list) list.scrollTop = list.scrollHeight;
              if (log.current) log.current.scrollTop = log.current.scrollHeight;
            }} aria-label={t("chat.scroll_latest", "Scroll to the latest message")} tabIndex={showLatest && messages.length ? 0 : -1}><WorkspaceIcon name="arrow-down" size={18} /></button>
            <div className="input-wrapper" id="dropZone" onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }} onDrop={(event) => { if (!event.dataTransfer.files.length) return; event.preventDefault(); addFiles(Array.from(event.dataTransfer.files)); }} onPaste={(event) => { const pasted = Array.from(event.clipboardData.files); if (!pasted.length) return; event.preventDefault(); addFiles(pasted); }}>
              <div id="dropOverlay" className="drop-overlay">
                <div className="drop-message">
                  <WorkspaceIcon name="upload" size={26} />
                  <span>{t("chat.drop.title", "Drop files here")}</span>
                  <span>{copy.fileCount}</span>
                </div>
              </div>
              {attachments.length > 0 && <div className={stateStyles.files}>{attachments.map((item) => <span className={stateStyles.file} key={item.id}>{item.previewUrl ? <button type="button" className={stateStyles.mark} aria-label={`${t("chat.sketch.mark", "Mark up the picture")}: ${item.name}`} title={t("chat.sketch.mark", "Mark up the picture")} onClick={() => setMarked(item)}><SafeImage src={item.previewUrl} alt="" /></button> : <WorkspaceIcon name="file" size={18} />}<span>{item.name}</span><button type="button" aria-label={`${copy.remove}: ${item.name}`} onClick={() => { if (item.previewUrl) URL.revokeObjectURL(item.previewUrl); useConversationStore.getState().removeAttachment(item.id); }}><WorkspaceIcon name="close" size={14} /></button></span>)}</div>}
              <div className="input-form-wrapper">
                <form
                  className={`input-form${draft.trim() || attachments.length ? " has-text has-content" : ""}${busy ? " is-generating" : ""}`}
                  id="chatForm"
                  onSubmit={handleFormSubmit}
                >
                  <input disabled={!ready} type="file" accept="image/*" multiple hidden id="photoInput" onChange={(event) => { addFiles(Array.from(event.target.files || [])); event.target.value = ""; }} />
                  <input disabled={!ready} type="file" multiple hidden id="fileInput" onChange={(event) => { addFiles(Array.from(event.target.files || [])); event.target.value = ""; }} />
                  <ComposerPlusMenu disabled={!ready} />
                  <div className="input-content">
                    <div className="textarea-wrapper">
                      <textarea
                        disabled={!ready}
                        id="userInput"
                        placeholder={t("chat.composer_placeholder", "Message Genyxo…")}
                        rows={1}
                        value={draft}
                        onChange={(e) => setDraft(convKey, e.target.value)}
                        onKeyDown={handleInputKeyDown}
                      />
                      <NextSuggestion key={lastMessage?.id ?? ""} suggestions={suggestions} hidden={Boolean(draft)} onUse={fillDraft} />
                      <span className="composer-scrollbar" aria-hidden="true"><span className="composer-scrollbar-thumb" /></span>
                    </div>
                  </div>
                  <DictationControl hidden={!interactionSettings.dictationEnabled} disabled={!ready} onText={insertSpoken} />
                  <VoiceControls />
                  <button type="button" className="gx-stop-btn" id="stopBtn" aria-label={copy.stop} title={copy.stop} onClick={handleStop}><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><rect x="1" y="1" width="12" height="12" rx="3.2" fill="currentColor" /></svg></button>
                  <button
                    disabled={!ready}
                    type="submit"
                    className="send-btn"
                    id="sendBtn"
                    aria-hidden={!draft.trim() && !attachments.length}
                    tabIndex={draft.trim() || attachments.length ? undefined : -1}
                    aria-label={copy.send}
                  >
                    <WorkspaceIcon name="arrow-up" />
                  </button>
                </form>
              </div>
            </div>
            <div className="footer-text">
              {t("chat.disclaimer", "AI can make mistakes. Check important information.")}
            </div>
          </div>
        </div>
        {!isChatRoute && <section className="workspace-route-content">{children}</section>}
      </main>
      {marked && (
        <SketchDialog
          picture={marked.file}
          onClose={() => setMarked(null)}
          onAttach={(file) => {
            if (marked.previewUrl) URL.revokeObjectURL(marked.previewUrl);
            useConversationStore.getState().removeAttachment(marked.id);
            addFiles([file]);
            setMarked(null);
          }}
        />
      )}
      {dialog?.kind === "alternative" && <AlternativeDialog message={dialog.message} answerWith={answers.answerWith} onClose={() => setDialog(null)} />}
      {compared.length > 1 && <CompareDialog answers={compared} onClose={() => setDialog(null)} />}
    </div>
  );
}
