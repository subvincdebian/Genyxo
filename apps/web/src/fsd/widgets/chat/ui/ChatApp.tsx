"use client";
import { useRouter } from "next/navigation";
import { createDictation, type Dictation, type DictationState } from "@/shared/lib/dictation";
import { SafeImage } from "@/shared/ui/SafeImage";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent, type ReactNode, type SyntheticEvent } from "react";
import { usePlatformStore } from "@/shared/model/platform-store";
import {
  conversationKey,
  useConversationStore,
  type ChatMessageItem,
} from "@/features/conversation/model/conversation-store";

const EMPTY_MESSAGES: ChatMessageItem[] = [];

interface ChatModelOption {
  id: string;
  label: string;
  provider: string;
  icon: string;
  mode: "chat" | "image" | "video";
  credits?: number;
}

const CHAT_MODELS: readonly ChatModelOption[] = [
  { id: "auto", label: "Auto", provider: "Recommended", icon: "/images/models/gemini.svg", mode: "chat" },
  { id: "google/gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat" },
  { id: "google/gemini-3.5-flash", label: "Gemini 3.5 Flash", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat" },
  { id: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat" },
  { id: "google/gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat" },
  { id: "google/gemini-4-neon", label: "Gemini 4 Neon", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat", credits: 60 },
  { id: "google/gemini-4-argon", label: "Gemini 4 Argon", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat", credits: 40 },
  { id: "google/gemini-4-carbon", label: "Gemini 4 Carbon", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat", credits: 40 },
  { id: "google/gemini-4-hydrogen", label: "Gemini 4 Hydrogen", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat", credits: 30 },
  { id: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5", provider: "Anthropic", icon: "/images/models/claude-ai.svg", mode: "chat", credits: 75 },
  { id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5", provider: "Anthropic", icon: "/images/models/claude-ai.svg", mode: "chat", credits: 40 },
  { id: "anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5", provider: "Anthropic", icon: "/images/models/claude-ai.svg", mode: "chat", credits: 5 },
  { id: "openai/gpt-6.2-astra", label: "GPT-6.2 Astra", provider: "OpenAI", icon: "/images/models/openai.svg", mode: "chat", credits: 150 },
  { id: "openai/gpt-6.2-sol", label: "GPT-6.2 Sol", provider: "OpenAI", icon: "/images/models/openai.svg", mode: "chat", credits: 40 },
  { id: "openai/gpt-6.1-terra", label: "GPT-6.1 Terra", provider: "OpenAI", icon: "/images/models/openai.svg", mode: "chat", credits: 20 },
  { id: "openai/gpt-6-luna", label: "GPT-6 Luna", provider: "OpenAI", icon: "/images/models/openai.svg", mode: "chat", credits: 5 },
  { id: "cf/meta/llama-4-scout-17b-16e-instruct", label: "Llama 4 Scout", provider: "Meta", icon: "/images/models/meta.svg", mode: "chat" },
  { id: "cf/meta/llama-3.3-70b-instruct-fp8-fast", label: "Llama 3.3 70B", provider: "Meta", icon: "/images/models/meta.svg", mode: "chat" },
  { id: "nim/mistralai/mistral-large-4-1t-a52b", label: "Mistral Large 4", provider: "Mistral", icon: "/images/models/mistral.svg", mode: "chat" },
  { id: "cf/mistralai/mistral-small-3.1-24b-instruct", label: "Mistral Small 3.1", provider: "Mistral", icon: "/images/models/mistral.svg", mode: "chat" },
  { id: "groq/qwen/qwen3.8-27b", label: "Qwen 3.8", provider: "Qwen", icon: "/images/models/qwen.svg", mode: "chat" },
  { id: "cf/qwen/qwen2.5-coder-32b-instruct", label: "Qwen 2.5 Coder", provider: "Qwen", icon: "/images/models/qwen.svg", mode: "chat" },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", label: "Nemotron 3 Ultra", provider: "NVIDIA", icon: "/images/models/nvidia-nemotron.svg", mode: "chat" },
  { id: "nvidia/nemotron-3.5-super-vl:free", label: "Nemotron 3.5 Super", provider: "NVIDIA", icon: "/images/models/nvidia-nemotron.svg", mode: "chat" },
  // Image generation models
  { id: "cf/black-forest-labs/flux-2-dev", label: "FLUX.2 Dev", provider: "Black Forest Labs", icon: "/images/models/gemini.svg", mode: "image" },
  { id: "cf/black-forest-labs/flux-2-klein-9b", label: "FLUX.2 Klein 9B", provider: "Black Forest Labs", icon: "/images/models/gemini.svg", mode: "image" },
  { id: "cf/black-forest-labs/flux-2-klein-4b", label: "FLUX.2 Klein 4B", provider: "Black Forest Labs", icon: "/images/models/gemini.svg", mode: "image" },
  { id: "nim/black-forest-labs/flux.1-schnell", label: "FLUX.1 Schnell", provider: "Black Forest Labs", icon: "/images/models/gemini.svg", mode: "image" },
  { id: "cf/leonardo/lucid-origin", label: "Lucid Origin", provider: "Leonardo", icon: "/images/models/gemini.svg", mode: "image" },
  { id: "cf/leonardo/phoenix-1.0", label: "Phoenix 1.0", provider: "Leonardo", icon: "/images/models/gemini.svg", mode: "image" },
  // Video generation models
  { id: "fal-ai/kling-video/v2.1/master/text-to-video", label: "Kling 2.1 Master", provider: "Video", icon: "/images/models/gemini.svg", mode: "video", credits: 120 },
  { id: "fal-ai/veo3", label: "Veo 3", provider: "Google", icon: "/images/models/gemini.svg", mode: "video", credits: 150 },
  { id: "fal-ai/wan/v2.2/text-to-video", label: "Wan 2.2 Video", provider: "Video", icon: "/images/models/qwen.svg", mode: "video", credits: 60 },
];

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
  const label = modelId.includes("/") ? modelId.split("/")[1] : modelId;
  return { id: modelId, label, provider: "Models", icon, mode: "chat" };
}
import { VirtualizedMessageList } from "./VirtualizedMessageList";
import { getInteractions, getServerInteractions, subscribeInteractions } from "@/shared/lib/interaction-settings";
import { formatCredits } from "@/shared/lib/format-credits";
import { useLanguage } from "@/shared/i18n";
import { AvatarNavbar, useSessionProfile } from "@/entities/session";
import { WelcomeGreeting } from "./WelcomeGreeting";
import { ComposerPlusMenu } from "./ComposerPlusMenu";
import { ChatHeaderActions } from "./ChatHeaderActions";
import { VoiceControls, VoiceStage } from "./VoiceMode";
import { GenyxoOrb } from "@/shared/ui/GenyxoOrb";

import { Localized } from "@/shared/i18n";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import "./action-card.css";
// Imported directly, not through the feature's index, so the chat controller
// stays in its own lazily loaded chunk.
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
  const activeConversationId = useConversationStore((s) => s.activeConversationId);
  const router = useRouter();
  const sessionProfile = useSessionProfile();
  const { lang, t } = useLanguage();
  const convKey = conversationKey(activeConversationId);
  const messages = useConversationStore((s) => s.messagesByConversation[convKey] ?? EMPTY_MESSAGES);
  const selectedModel = useConversationStore((s) => s.selectedModel);
  const setSelectedModel = useConversationStore((s) => s.setSelectedModel);
  const setActiveConversationId = useConversationStore((s) => s.setActiveConversationId);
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
  const activeModelMeta = useMemo(() => getModelMeta(selectedModel), [selectedModel]);
  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return CHAT_MODELS.filter((m) => m.mode === modelMode && (!q || m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q) || m.provider.toLowerCase().includes(q)));
  }, [modelMode, modelSearch]);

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
  const toggleProvider = useCallback((provider: string) => {
    setCollapsedProviders((prev) => ({ ...prev, [provider]: !prev[provider] }));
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

  const draft = usePlatformStore((s) => s.draftsByConversation[convKey] ?? "");
  const setDraft = usePlatformStore((s) => s.setDraft);
  const [dictation, setDictation] = useState<DictationState>("idle");
  const [voiceError, setVoiceError] = useState("");
  const recorder = useRef<Dictation | null>(null);
  useEffect(() => {
    const instance = createDictation({
      onState: setDictation,
      onText: (text) => {
        const current = usePlatformStore.getState().draftsByConversation[convKey];
        setDraft(convKey, current ? current.trimEnd() + " " + text : text);
      },
      onError: setVoiceError,
    });
    recorder.current = instance;
    return () => {
      instance.dispose();
      setDictation("idle");
      setVoiceError("");
      recorder.current = null;
    };
  }, [convKey, setDraft]);
  const [showLatest, setShowLatest] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const clearDraft = usePlatformStore((s) => s.clearDraft);
  const abortRef = useRef<AbortController | null>(null);

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const handleSend = useCallback(async () => {
    const text = draft.trim();
    if (!text || isStreaming) return;
    clearDraft(convKey);
    const userMsgId = `user-${Date.now()}`;
    const assistantMsgId = `assistant-${Date.now() + 1}`;
    appendMessage(convKey, {
      id: userMsgId,
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
    });
    startStream(convKey, assistantMsgId, selectedModel);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        signal: controller.signal,
        body: JSON.stringify({
          message: text,
          model: selectedModel,
          conversationId: activeConversationId ?? undefined,
        }),
      });
      if (!response.ok || !response.body) {
        let detail = "";
        try {
          const data = (await response.json()) as { message?: string | string[]; error?: string };
          if (Array.isArray(data.message)) detail = data.message.join(". ");
          else if (typeof data.message === "string") detail = data.message;
          else if (typeof data.error === "string") detail = data.error;
        } catch {
          // ignore non-JSON body
        }
        const errorMsg =
          response.status === 401
            ? "Please sign in to send messages."
            : detail || `Request failed (${response.status})`;
        finishStream(convKey, assistantMsgId, errorMsg);
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const parsed = JSON.parse(payload) as {
              creditBalance?: number;
              delta?: string;
              content?: string;
              thinking?: string;
              error?: string;
              conversationId?: number | string;
              chatId?: number | string;
            };
            if (typeof parsed.creditBalance === "number") {
              document.dispatchEvent(new CustomEvent("genyxo:balance", { detail: parsed.creditBalance }));
            }
            const nextConvId = parsed.conversationId ?? parsed.chatId;
            if (nextConvId && !activeConversationId) {
              setActiveConversationId(String(nextConvId));
              window.dispatchEvent(new CustomEvent("genyxo:conversations-changed"));
            }
            if (parsed.thinking) {
              appendThinkingDelta(convKey, assistantMsgId, parsed.thinking);
            }
            if (parsed.delta || parsed.content) {
              appendStreamDelta(
                convKey,
                assistantMsgId,
                parsed.delta ?? parsed.content ?? "",
              );
            }
            if (parsed.error) {
              finishStream(convKey, assistantMsgId, parsed.error);
              return;
            }
          } catch {
            appendStreamDelta(convKey, assistantMsgId, payload);
          }
        }
      }
      finishStream(convKey, assistantMsgId);
    } catch (error) {
      if (controller.signal.aborted) {
        finishStream(convKey, assistantMsgId);
      } else {
        finishStream(
          convKey,
          assistantMsgId,
          error instanceof Error ? error.message : "Network error",
        );
      }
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
    setActiveConversationId,
    finishStream,
    appendThinkingDelta,
    appendStreamDelta,
  ]);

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
                <a href="/support.html" className="gemini-menu-item">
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
                  <a href="/support.html" className="gemini-menu-item">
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
                    <li className="model-picker-empty">No models found</li>
                  ) : (
                    groupedModels.map(([provider, items]) => {
                      const isCollapsed = !modelSearch.trim() && Boolean(collapsedProviders[provider]);
                      return (
                        <li key={provider} className="model-provider" role="presentation">
                          <button
                            type="button"
                            className="model-provider-heading"
                            aria-expanded={!isCollapsed}
                            onClick={() => toggleProvider(provider)}
                          >
                            <span>{provider}</span>
                            <span style={{ marginLeft: "auto", opacity: 0.65, fontSize: "11px" }}>
                              {isCollapsed ? "+" : "−"}
                            </span>
                          </button>
                          <ul className="model-provider-options" hidden={isCollapsed}>
                            {items.map((model) => (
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
                  aria-label={[formatCredits(sessionProfile?.credits, lang), t("checkout.credits", "credits"), t("account.add_credits", "Add credits")].join(" ")}
                  onClick={() => router.push("/checkout")}
                >
                  {"\n                                "}
                  <span className="credits-gem" aria-hidden="true">{workspace ? <WorkspaceIcon name="gem" size={14} /> : "✦"}</span>
                  {" \n                                "}
                  <span id="creditBalance">{formatCredits(sessionProfile?.credits, lang)}</span>
                  <span className="credits-unit">{t("checkout.credits", "credits")}</span>
                  <span className="credits-cta hide-on-mobile credits-text">
                    {t("account.add_credits", "Add credits")}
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
            className={`welcome-container${messages.length > 0 ? " hidden" : ""}`}
            id="welcomeScreen"
            hidden={messages.length > 0}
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
          <div className="messages-container" id="chatBox" ref={log} onScrollCapture={(event) => {
            const target = event.target as HTMLElement;
            if (target === log.current || target.getAttribute("role") === "log") {
              setShowLatest(target.scrollHeight - target.scrollTop - target.clientHeight > 180);
            }
          }}>
            {messages.length > 0 ? <VirtualizedMessageList messages={messages} /> : null}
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
          {workspace && <VoiceStage />}
          <div className="chat-input-container">
            {workspace && <button type="button" id="scrollBottomBtn" className={showLatest ? "gx-scroll-bottom is-visible" : "gx-scroll-bottom"} aria-label="Scroll to latest message"
              onClick={() => {
                const list = log.current?.querySelector<HTMLElement>('[role="log"]');
                if (list) list.scrollTop = list.scrollHeight;
                if (log.current) log.current.scrollTop = log.current.scrollHeight;
              }}><WorkspaceIcon name="arrow-down" size={18} /></button>}
            {"\n                    "}
            <div className="input-wrapper" id="dropZone">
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
              <div className="input-form-wrapper">
                {"\n                            "}
                <form
                  className={`input-form${draft.trim() ? " has-text" : ""}${isStreaming ? " is-generating" : ""}`}
                  id="chatForm"
                  onSubmit={handleFormSubmit}
                >
                  {"\n                                "}
                  {workspace ? <>
                    <input disabled={!ready} type="file" accept="image/*" multiple hidden id="photoInput" />
                    <input disabled={!ready} type="file" multiple hidden id="fileInput" />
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
                  <span id="dictationStatus" className="dictation-status" role="status" aria-live="polite">{voiceError}</span>
                  <button hidden={!interactionSettings.dictationEnabled} disabled={!ready || dictation === "transcribing"} type="button"
                    className={"voice-btn is-" + dictation} id="voiceBtn" aria-pressed={dictation === "listening"}
                    aria-label={dictation === "listening" ? "Stop dictation" : dictation === "transcribing" ? "Transcribing" : "Dictate a message"}
                    onClick={() => { setVoiceError(""); recorder.current?.toggle(); }}>
                    {workspace ? <WorkspaceIcon name="mic" /> : <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5.5 10.5v1a6.5 6.5 0 0 0 13 0v-1M12 18v3.5m-4 0h8"/></svg>}
                  </button>
                  {workspace && <VoiceControls />}
                  {workspace && <button type="button" className="gx-stop-btn" id="stopBtn" aria-label="Stop generating (Esc)" title="Stop generating (Esc)" onClick={handleStop}><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><rect x="1" y="1" width="12" height="12" rx="3.2" fill="currentColor" /></svg></button>}
                  <button
                    disabled={!ready}
                    type="submit"
                    className="send-btn"
                    id="sendBtn"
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
