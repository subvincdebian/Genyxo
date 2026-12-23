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

import { CHAT_MODELS, getModelMeta } from "@/shared/lib/model-catalog";
import { ModelMenu, ModelMark } from "@/shared/ui/ModelMenu";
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
  const modelSelectorRef = useRef<HTMLDivElement | null>(null);
  const activeModelMeta = useMemo(() => getModelMeta(selectedModel), [selectedModel]);
  useEffect(() => {
    if (!modelMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (modelSelectorRef.current && !modelSelectorRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setModelMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [modelMenuOpen]);

  const handleSelectModel = useCallback((modelId: string) => {
    setSelectedModel(modelId);
    setModelMenuOpen(false);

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
            <button type="button" className="custom-select" id="customModelSelect"
              aria-label={activeModelMeta.label} aria-haspopup="dialog" aria-expanded={modelMenuOpen}
              onClick={() => setModelMenuOpen(open => !open)}>
              <span className="current-model-name">
                <ModelMark model={activeModelMeta} />
                <span className="model-option-label">{activeModelMeta.label}</span>
              </span>
              <span className="caret gx-caret"><WorkspaceIcon name="chevron-down" size={16} /></span>
            </button>
            <ModelMenu open={modelMenuOpen} selected={selectedModel} onSelect={handleSelectModel}
              onClose={() => setModelMenuOpen(false)} />
            <select disabled={!ready} id="modelSelect" hidden value={selectedModel}
              onChange={event => setSelectedModel(event.target.value)}>
              {CHAT_MODELS.map(model => <option key={model.id} value={model.id} data-credits={model.credits}>{model.label}</option>)}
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
