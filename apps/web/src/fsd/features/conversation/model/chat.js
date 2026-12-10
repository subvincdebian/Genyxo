// Behavior migrated from chat.js; resources are owned by the React mount.
import { getAudioSettings, microphoneConstraints, subscribeAudioSettings } from "@/shared/lib/audio-settings";
import { getInteractions, matchesShortcut, subscribeInteractions } from "@/shared/lib/interaction-settings";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { chatKeyFromPath, chatPath, isChatPath, rememberChatKeys, resolveChatKey } from "@/shared/lib/chat-url";
import { flushSync } from "react-dom";
import { FIRST_PAINT, FRAME_BUDGET_MS, HISTORY_PAGE, SLICE, displayOrder, keepingView, yieldToMain } from "./message-window";
import { messageList } from "./message-list";
import { extractMath, loadMath, restoreMath, upgradeMath } from "./math";
import { diffLines, findPreviousVersion, parseLineRanges, splitHighlightedLines } from "./code-lines";
import { runJavaScript, runLanguageOf, runPython } from "./code-runner";
import { reasoningFromHistory, splitThinking } from "./thinking";
import { quoteMessage } from "./quote";
import { cleanSuggestions, withoutNext } from "./next";
import { Speaker, collectSentences, detectLanguage } from "./read-aloud";
export default function initialize(scope, context) {
  let currentChatId = null;
  let conversations = [];
  let projects = [];
  let activeProjectId = null;
  // undefined preserves the saved selection; null explicitly removes it.
  let activePresetId;
  let pendingFirstSend = null;
  let chatViewRevision = 0;
  let activeSendController = null;
  function publishWorkspaceState() {
    if (!context.workspaceManaged) return;
    scope.document.dispatchEvent(new CustomEvent("genyxo:chat-state", { detail: { conversationId: currentChatId, projectId: activeProjectId } }));
  }
  let _scrollPending = false; // scrollToBottom()
  const MAX_INLINE_BASE64_LENGTH = 5_500_000;
  const DOM = {
    chatBox: scope.document.getElementById("chatBox"),
    welcomeScreen: scope.document.getElementById("welcomeScreen"),
    userInput: scope.document.getElementById("userInput"),
    sendBtn: scope.document.getElementById("sendBtn"),
    typingIndicator: scope.document.getElementById("typingIndicator"),
    modelSelect: scope.document.getElementById("modelSelect"),
    historyList: scope.document.getElementById("historyList"),
    navAvatarImg:
      scope.document.getElementById("navAvatar") ||
      scope.document.getElementById("navAvatarImg"),
    toggleBtn: scope.document.getElementById("sidebarToggle"),
    sidebar: scope.document.getElementById("sidebar"),
    sidebarOverlay: scope.document.getElementById("sidebarOverlay"),
    newChatBtn: scope.document.querySelector(".new-chat-btn"),
    chatForm: scope.document.getElementById("chatForm"),
  };
  const chatBox = DOM.chatBox;
  /* ---------- Message rows: React owns the list, see message-list.ts ---------- */
  /** Adds a row and returns its element once React has mounted it; `latest` marks a newest answer. */
  function commitRow(row, placement, latest = false) {
    flushSync(() => messageList.add(row, placement, latest));
    const element = messageList.element(row.key);
    if (!element) throw new Error("A message row did not mount");
    return element;
  }
  function removeRow(element) {
    const key = messageList.keyOf(element);
    if (key) flushSync(() => messageList.remove(key));
  }
  function clearRows() {
    flushSync(() => messageList.clear());
  }
  /** Where a new message goes: at the end, above the history, or after the answers it is an alternative to. */
  function placementFor(alternativeToMessageId, options) {
    if (options.at === "top") return { at: "top" };
    if (!alternativeToMessageId) return { at: "end" };
    const original = Array.from(chatBox.querySelectorAll(".bot-message")).find((item) => item.dataset.messageId === String(alternativeToMessageId));
    if (!original) return { at: "end" };
    let lastVariant = original;
    while (lastVariant.nextElementSibling?.dataset.alternativeTo === String(alternativeToMessageId)) lastVariant = lastVariant.nextElementSibling;
    const after = messageList.keyOf(lastVariant);
    return after ? { after } : { at: "end" };
  }
  /** Changes an answer's state (status, id, activity, rating, slots) and applies it at once. */
  function setAnswer(element, patch) {
    const key = messageList.keyOf(element);
    if (key && messageList.assistant(key)) flushSync(() => messageList.updateAssistant(key, patch));
  }
  /** The element for one of an answer's slots (route, plan, factCheck), created on first use. */
  function answerSlot(element, name) {
    const key = messageList.keyOf(element);
    const row = key && messageList.assistant(key);
    if (!row) return null;
    if (!row.slots[name]) flushSync(() => messageList.updateAssistant(key, { slots: { ...row.slots, [name]: true } }));
    const className = { route: "gx-route-slot", plan: "gx-plan-slot", factCheck: "gx-factcheck-slot" }[name];
    return element.querySelector(`:scope > .${className}`);
  }
  /** Retry and Edit for answers that failed, by row. */
  const failedTurns = new Map();
  const answerElement = (rowKey) => messageList.element(rowKey);
  const assistantMessageHandlers = {
    rate(rowKey, value) {
      const row = messageList.assistant(rowKey);
      if (!row || row.rated) return;
      flushSync(() => messageList.updateAssistant(rowKey, { rated: value }));
      showReviewToast();
    },
    alternative(rowKey) {
      const element = answerElement(rowKey);
      if (element) openAlternativePicker(element);
    },
    factCheck(rowKey) {
      const element = answerElement(rowKey);
      if (element) startFactCheck(element);
    },
    compare(rowKey) {
      const element = answerElement(rowKey);
      if (element) showComparison(element);
    },
    save(rowKey) {
      const element = answerElement(rowKey);
      if (element) saveAnswerToLibrary(element);
    },
    copy(rowKey) {
      const element = answerElement(rowKey);
      if (element) copyTextToClipboard(element._botText || element.querySelector(".message-content")?.textContent || "");
    },
    menu(rowKey, action, item) {
      const element = answerElement(rowKey);
      if (element) runAnswerAction(element, action, item);
    },
    retry(rowKey) {
      failedTurns.get(rowKey)?.onRetry();
    },
    edit(rowKey) {
      failedTurns.get(rowKey)?.onEdit();
    },
    undoRevision(rowKey) {
      const element = messageList.element(rowKey);
      if (element) void undoAnswerRevision(element);
    },
    dismissRevision(rowKey) {
      const element = messageList.element(rowKey);
      if (element) dismissAnswerRevision(element);
    },
  };
  messageList.assistantHandlers = assistantMessageHandlers;
  scope.cleanup(() => {
    if (messageList.assistantHandlers === assistantMessageHandlers) messageList.assistantHandlers = null;
  });
  const userMessageHandlers = {
    openAttachment(rowKey, index, imageSrc) {
      const file = messageList.element(rowKey)?._messageFiles?.[index];
      if (file) openFileInspector(file, imageSrc);
    },
    editInComposer(text) {
      if (!userInput || userInput.disabled) return;
      userInput.value = text;
      userInput.dispatchEvent(new Event("input", { bubbles: true }));
      userInput.focus();
      userInput.setSelectionRange(text.length, text.length);
    },
    copy(rowKey) {
      const element = messageList.element(rowKey);
      copyTextToClipboard(buildCopyableUserMessage(element?._messageText || "", element?._messageFiles || []));
    },
    resized() {
      scrollToBottom();
    },
  };
  messageList.handlers = userMessageHandlers;
  scope.cleanup(() => {
    if (messageList.handlers === userMessageHandlers) messageList.handlers = null;
    messageList.clear();
  });
  const welcomeScreen = DOM.welcomeScreen;
  const userInput = DOM.userInput;
  const sendBtn = DOM.sendBtn;
  const modelSelect = DOM.modelSelect;
  const historyList = DOM.historyList;
  let stopDictation = () => {};
  const navAvatarImg = DOM.navAvatarImg;
  const toggleBtn = DOM.toggleBtn;
  const sidebar = DOM.sidebar;
  const sidebarOverlay = DOM.sidebarOverlay;
  const TEXT_FILE_EXTENSIONS = new Set([
    "txt",
    "md",
    "markdown",
    "csv",
    "tsv",
    "log",
    "json",
    "jsonl",
    "xml",
    "yaml",
    "yml",
    "html",
    "htm",
    "css",
    "scss",
    "sass",
    "less",
    "js",
    "mjs",
    "cjs",
    "ts",
    "tsx",
    "jsx",
    "py",
    "java",
    "c",
    "h",
    "cpp",
    "cxx",
    "cc",
    "hpp",
    "cs",
    "go",
    "rs",
    "php",
    "rb",
    "swift",
    "kt",
    "kts",
    "dart",
    "lua",
    "r",
    "sql",
    "sh",
    "bash",
    "zsh",
    "ps1",
    "bat",
    "cmd",
    "dockerfile",
    "env",
    "ini",
    "toml",
    "vue",
    "svelte",
    "astro",
  ]);
  const EXTENSION_MIME_TYPES = {
    txt: "text/plain",
    md: "text/markdown",
    markdown: "text/markdown",
    html: "text/html",
    htm: "text/html",
    css: "text/css",
    js: "text/javascript",
    mjs: "text/javascript",
    cjs: "text/javascript",
    jsx: "text/javascript",
    ts: "text/plain",
    tsx: "text/plain",
    py: "text/x-python",
    cpp: "text/x-c++src",
    cxx: "text/x-c++src",
    cc: "text/x-c++src",
    c: "text/x-csrc",
    h: "text/x-chdr",
    hpp: "text/x-c++hdr",
    json: "application/json",
    pdf: "application/pdf",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  };
  // Chats live at /c/<key>, never at their numeric id (see shared/lib/chat-url).
  async function updateUrl(id, push = false) {
    if (context.workspaceManaged && !isChatPath(scope.window.location.pathname)) return;
    try {
      const normalizedId =
        id !== null &&
        id !== undefined &&
        String(id).trim() !== "" &&
        String(id) !== "null"
          ? String(id)
          : null;
      const path = normalizedId ? await chatPath(Number(normalizedId)) : "/chat";
      // The key arrives asynchronously; drop it if another chat opened meanwhile.
      if (!path || String(currentChatId ?? null) !== String(normalizedId)) return;
      const url = new URL(scope.window.location.href);
      if (url.pathname === path && !url.searchParams.has("id")) return;
      url.pathname = path;
      url.searchParams.delete("id");
      const state = {
        chatId: normalizedId,
      };
      const newUrl = url.pathname + url.search;
      if (push) {
        scope.window.history.pushState(state, "", newUrl);
      } else {
        scope.window.history.replaceState(state, "", newUrl);
      }
    } catch (error) {
      console.error("Failed to update URL:", error);
    }
  }
  function toggleChatView(isChatActive) {
    const { welcomeScreen, chatBox } = DOM;
    if (!welcomeScreen || !chatBox) return;
    welcomeScreen.style.display = "";
    chatBox.style.display = "";
    welcomeScreen.classList.toggle("hidden", isChatActive);
    chatBox.classList.toggle("hidden", !isChatActive);
    chatBox.classList.toggle("flex-display", isChatActive);
    welcomeScreen.setAttribute("aria-hidden", isChatActive ? "true" : "false");
    chatBox.setAttribute("aria-hidden", isChatActive ? "false" : "true");
    if (isChatActive) {
      chatBox.setAttribute("tabindex", "-1");
    }
  }
  function scrollToBottom(force = false) {
    const box = DOM.chatBox;
    if (!box || box.classList.contains("hidden")) return;
    if (_scrollPending && !force) return;
    _scrollPending = true;
    scope.requestAnimationFrame(() => {
      _scrollPending = false;
      const { scrollHeight, scrollTop, clientHeight } = box;
      const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
      const THRESHOLD = 150;
      const isNearBottom = distanceFromBottom <= THRESHOLD;
      if (force || isNearBottom) {
        box.scrollTo({
          top: scrollHeight,
          // The box scrolls smoothly by CSS; a forced jump must not animate.
          behavior: force ? "instant" : "smooth",
        });
      }
    });
  }
  function showModal(title, placeholder = null) {
    return new Promise((resolve) => {
      const modal = scope.document.getElementById("customModal");
      const input = scope.document.getElementById("modalInput");
      const confirmBtn = scope.document.getElementById("modalConfirm");
      const cancelBtn = scope.document.getElementById("modalCancel");
      const titleEl = scope.document.getElementById("modalTitle");
      if (!modal || !confirmBtn || !cancelBtn || !titleEl) {
        console.error(
          "Критична помилка: Елементи модального вікна не знайдені в DOM.",
        );
        return resolve(null);
      }
      const previousActiveElement = scope.document.activeElement;
      titleEl.textContent = title;
      modal.classList.add("show");
      modal.setAttribute("aria-hidden", "false");
      if (placeholder !== null) {
        input.classList.remove("hidden");
        input.style.display = "block";
        input.value = placeholder;
        scope.requestAnimationFrame(() => input.focus());
      } else {
        input.classList.add("hidden");
        input.style.display = "none";
        scope.requestAnimationFrame(() => confirmBtn.focus());
      }
      const cleanup = (result) => {
        scope.window.removeEventListener("keydown", handleGlobalKeyDown);
        if (placeholder !== null) {
          input.removeEventListener("keydown", handleInputKeyDown);
        }
        confirmBtn.onclick = null;
        cancelBtn.onclick = null;
        modal.classList.remove("show");
        modal.setAttribute("aria-hidden", "true");
        if (
          previousActiveElement &&
          typeof previousActiveElement.focus === "function"
        ) {
          previousActiveElement.focus();
        }
        resolve(result);
      };
      const handleGlobalKeyDown = (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          cleanup(null);
        }
      };
      const handleInputKeyDown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          confirmBtn.click();
        }
      };
      scope.window.addEventListener("keydown", handleGlobalKeyDown);
      if (placeholder !== null) {
        scope.listen(input, "keydown", handleInputKeyDown);
      }
      confirmBtn.onclick = () =>
        cleanup(placeholder !== null ? input.value : true);
      cancelBtn.onclick = () => cleanup(null);
    });
  }
  async function renameChat(id) {
    const chat = conversations.find((c) => c.id === id);
    if (!chat) return;
    const newTitle = await showModal("Enter a new chat name", chat.title);
    if (newTitle === null) return;
    const trimmedTitle = newTitle.trim();
    if (trimmedTitle === "" || trimmedTitle === chat.title) return;
    try {
      const res = await scope.fetch(
        `${context.API_BASE_URL}/chat/conversations/${id}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${context.token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            title: trimmedTitle,
          }),
        },
      );
      if (!res.ok) {
        throw new Error(`Server responded with status: ${res.status}`);
      }
      const titleElement = scope.document.querySelector(
        `#chat-item-${id} .title-text`,
      );
      if (titleElement) {
        titleElement.textContent = trimmedTitle;
      }
      chat.title = trimmedTitle;
      if (typeof context.showToast === "function")
        context.showToast("Chat renamed successfully", "success");
    } catch (err) {
      console.error("Error while renaming:", err);
      if (typeof context.showToast === "function") {
        context.showToast("Failed to rename chat. Try again.", "error");
      } else {
        alert("Error: Failed to rename chat.");
      }
    }
  }
  async function deleteChat(id) {
    const confirmed = await showModal(
      "Are you sure you want to delete this chat?",
    );
    if (!confirmed) return;
    try {
      const res = await scope.fetch(
        `${context.API_BASE_URL}/chat/conversations/${id}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${context.token}`,
          },
        },
      );
      if (!res.ok) {
        throw new Error(`Server responded with status: ${res.status}`);
      }
      conversations = conversations.filter((c) => c.id !== id);
      renderHistoryList();
      renderProjectSidebar();
      if (String(currentChatId) === String(id)) {
        currentChatId = null;
        if (DOM.chatBox) {
          resetHistoryView();
          clearRows();
        }
        toggleChatView(false);
        updateUrl(null);
      }
      if (typeof context.showToast === "function")
        context.showToast("Chat deleted", "success");
    } catch (err) {
      console.error("Error while deleting:", err);
      if (typeof context.showToast === "function") {
        context.showToast("Failed to delete chat.", "error");
      } else {
        alert("Error: Failed to delete chat.");
      }
    }
  }
  function initHistoryListEvents(container) {
    container.onclick = null;
    container.onclick = (e) => {
      const item = e.target.closest(".chat-item");
      if (!item) return;
      const chatId = parseInt(item.dataset.id);
      if (e.target.closest(".chat-options-btn")) {
        e.stopPropagation();
        scope.window.toggleDropdown(e, chatId);
        return;
      }
      if (e.target.closest(".action-rename")) {
        e.stopPropagation();
        renameChat(chatId);
        return;
      }
      if (e.target.closest(".action-delete")) {
        e.stopPropagation();
        deleteChat(chatId);
        return;
      }
      selectChat(chatId);
    };
  }
  function renderHistoryList() {
    if (context.workspaceManaged) { publishWorkspaceState(); return; }
    const historyList = scope.document.getElementById("historyList");
    if (!historyList) return;
    const recentChats = (conversations || []).filter((chat) => !chat.projectId);
    if (recentChats.length === 0) {
      historyList.innerHTML = scope.sanitizeHtml(`
            <div class="no-history-msg" data-i18n="chat.no_history">
                No recent chats
            </div>`);
      return;
    }
    const fragment = scope.document.createDocumentFragment();
    recentChats.forEach((chat) => {
      const isActive = chat.id === currentChatId;
      const div = scope.document.createElement("div");
      div.className = `chat-item ${isActive ? "active" : ""}`;
      div.id = `chat-item-${chat.id}`;
      div.dataset.id = chat.id;
      div.innerHTML = scope.sanitizeHtml(`
            <span class="chat-title">
                <i class="far fa-message" style="margin-right:8px; font-size:0.8rem;"></i>
                <span class="title-text"></span>
            </span>
            <button class="chat-options-btn" aria-label="Chat Details">
                <i class="fas fa-ellipsis-h"></i>
            </button>
            <div class="options-dropdown" id="dropdown-${chat.id}">
                <div class="dropdown-item action-rename">
                    <i class="fas fa-pencil-alt"></i> <span data-i18n="chat.rename">Rename</span>
                </div>
                <div class="dropdown-item delete action-delete">
                    <i class="fas fa-trash"></i> <span data-i18n="chat.delete">Delete</span>
                </div>
            </div>
        `);
      div.querySelector(".title-text").textContent = chat.title || "New Chat";
      fragment.appendChild(div);
    });
    historyList.replaceChildren(fragment);
    initHistoryListEvents(historyList);
  }
  function addConversationToHistory(chat) {
    const id = Number(chat.id);
    if (!id || conversations.some((c) => Number(c.id) === id)) return;
    conversations.unshift({
      id,
      title: chat.title || "New Chat",
      model: chat.model || "",
      projectId: activeProjectId,
    });
    renderHistoryList();
    renderProjectSidebar();
    if (context.workspaceManaged) scope.document.dispatchEvent(new CustomEvent("genyxo:workspace-refresh"));
    const item = scope.document.getElementById(`chat-item-${id}`);
    if (item) {
      item.classList.add("history-item-created");
      scope.setTimeout(
        () => item.classList.remove("history-item-created"),
        700,
      );
    }
  }
  function startNewChat(e) {
    if (e) e.preventDefault();
    chatViewRevision++;
    activeSendController?.abort();
    activeSendController = null;
    currentChatId = null;
    activePresetId = undefined;
    pendingFirstSend = null;
    setActiveProject(null);
    if (userInput) { userInput.value = ""; userInput.disabled = false; userInput.style.height = "auto"; userInput.dispatchEvent(new Event("input", { bubbles: true })); }
    if (sendBtn) sendBtn.disabled = false;
    if (scope.window.attachedFiles) scope.window.attachedFiles.length = 0;
    context.renderAllPreviews?.();
    publishWorkspaceState();
    setNextSuggestions([]);
    const clear = () => {
      resetHistoryView();
      clearRows();
      DOM.chatBox?.classList.remove("gx-chat-pending");
      toggleChatView(false);
    };
    // Leaving a chat for a fresh one settles back to the welcome screen.
    if (DOM.chatBox?.childElementCount && !DOM.chatBox.classList.contains("hidden")) void transitionChat("new", clear);
    else clear();
    scope.document
      .querySelectorAll(".chat-item")
      .forEach((item) => item.classList.remove("active"));
    updateUrl(null);
    if (scope.window.innerWidth <= 768) {
      DOM.sidebar?.classList.remove("mobile-open", "active");
      DOM.sidebarOverlay?.classList.remove("active", "show");
    }
  }
  function getAttachmentExtension(file) {
    const name = getAttachmentName(file).toLowerCase();
    const extension = name.includes(".") ? name.split(".").pop() : name;
    return extension || "";
  }
  function inferAttachmentMime(file) {
    return EXTENSION_MIME_TYPES[getAttachmentExtension(file)] || "";
  }
  function getAttachmentMime(file) {
    const rawType = file?.type || file?.mime_type || "";
    if (rawType && rawType !== "application/octet-stream") return rawType;
    return inferAttachmentMime(file) || rawType || "application/octet-stream";
  }
  function getAttachmentName(file) {
    return file?.name || "Attached file";
  }
  function getAttachmentSize(file) {
    if (typeof file?.size !== "number") return "";
    if (typeof context.formatFileSize === "function")
      return context.formatFileSize(file.size);
    const units = ["Bytes", "KB", "MB", "GB"];
    let size = file.size;
    let unitIndex = 0;
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex += 1;
    }
    return `${Math.round(size * 100) / 100} ${units[unitIndex]}`;
  }
  function getAttachmentImageSrc(file) {
    const mimeType = getAttachmentMime(file);
    if (typeof Blob !== "undefined" && file instanceof Blob) {
      return URL.createObjectURL(file);
    }
    if (file?.data) {
      return `data:${mimeType};base64,${file.data}`;
    }
    return "";
  }
  function isDocxFile(file) {
    return (
      getAttachmentExtension(file) === "docx" ||
      getAttachmentMime(file) ===
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
  }
  function isTextLikeFile(file) {
    const mimeType = getAttachmentMime(file);
    const extension = getAttachmentExtension(file);
    return (
      mimeType.startsWith("text/") ||
      mimeType === "application/json" ||
      mimeType === "application/xml" ||
      mimeType === "application/javascript" ||
      mimeType === "application/typescript" ||
      mimeType === "image/svg+xml" ||
      TEXT_FILE_EXTENSIONS.has(extension)
    );
  }
  function textToBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = "";
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary);
  }
  function base64ToText(base64) {
    try {
      const binary = atob(base64);
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    } catch (error) {
      console.warn("Failed to decode attachment text:", error);
      return "";
    }
  }
  async function blobToText(blob) {
    if (!blob || typeof blob.text !== "function") return "";
    return blob.text();
  }
  async function inflateRawZipEntry(bytes) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("DOCX preview is not supported in this browser.");
    }
    const stream = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    const buffer = await new Response(stream).arrayBuffer();
    return new Uint8Array(buffer);
  }
  function findZipEndOfCentralDirectory(view) {
    for (let offset = view.byteLength - 22; offset >= 0; offset--) {
      if (view.getUint32(offset, true) === 0x06054b50) return offset;
    }
    return -1;
  }
  async function readZipEntry(arrayBuffer, matcher) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    const decoder = new TextDecoder();
    const eocdOffset = findZipEndOfCentralDirectory(view);
    if (eocdOffset < 0) return "";
    const entryCount = view.getUint16(eocdOffset + 10, true);
    let centralOffset = view.getUint32(eocdOffset + 16, true);
    for (let i = 0; i < entryCount; i++) {
      if (view.getUint32(centralOffset, true) !== 0x02014b50) break;
      const method = view.getUint16(centralOffset + 10, true);
      const compressedSize = view.getUint32(centralOffset + 20, true);
      const fileNameLength = view.getUint16(centralOffset + 28, true);
      const extraLength = view.getUint16(centralOffset + 30, true);
      const commentLength = view.getUint16(centralOffset + 32, true);
      const localHeaderOffset = view.getUint32(centralOffset + 42, true);
      const fileNameStart = centralOffset + 46;
      const fileName = decoder.decode(
        bytes.slice(fileNameStart, fileNameStart + fileNameLength),
      );
      if (matcher(fileName)) {
        const localNameLength = view.getUint16(localHeaderOffset + 26, true);
        const localExtraLength = view.getUint16(localHeaderOffset + 28, true);
        const dataStart =
          localHeaderOffset + 30 + localNameLength + localExtraLength;
        const compressed = bytes.slice(dataStart, dataStart + compressedSize);
        const output =
          method === 0 ? compressed : await inflateRawZipEntry(compressed);
        return decoder.decode(output);
      }
      centralOffset += 46 + fileNameLength + extraLength + commentLength;
    }
    return "";
  }
  function docxXmlToText(xml) {
    const document = new DOMParser().parseFromString(xml, "application/xml");
    if (document.querySelector("parsererror")) return "";

    const wordNamespace = document.documentElement.namespaceURI;
    const paragraphs = document.getElementsByTagNameNS(wordNamespace, "p");
    return Array.from(paragraphs, (paragraph) =>
      Array.from(paragraph.getElementsByTagNameNS(wordNamespace, "*"), (node) => {
        if (node.localName === "tab") return "\t";
        if (node.localName === "br") return "\n";
        return node.localName === "t" ? node.textContent : "";
      }).join(""),
    )
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  async function extractDocxText(file) {
    if (file?._extractedDocxText) return file._extractedDocxText;
    if (!(file instanceof Blob)) return "";
    const buffer = await file.arrayBuffer();
    const xml = await readZipEntry(
      buffer,
      (name) => name === "word/document.xml",
    );
    const text = xml ? docxXmlToText(xml) : "";
    file._extractedDocxText = text;
    return text;
  }
  // Spreadsheets travel as they are: the code sandbox opens them for analysis.
  function isSpreadsheetFile(file) {
    const name = getAttachmentName(file).toLowerCase();
    return /\.(xlsx|xlsm|xls|ods)$/.test(name) || /spreadsheetml|ms-excel|opendocument\.spreadsheet/.test(getAttachmentMime(file));
  }
  function canSendInlineToAI(file) {
    const mimeType = getAttachmentMime(file);
    return (
      mimeType.startsWith("image/") ||
      mimeType === "application/pdf" ||
      isTextLikeFile(file) ||
      isDocxFile(file) ||
      isSpreadsheetFile(file)
    );
  }
  function resizeImageForVision(file, maxDimension = 1600, quality = 0.82) {
    return new Promise((resolve) => {
      if (!getAttachmentMime(file).startsWith("image/")) {
        resolve(file);
        return;
      }
      const image = new Image();
      const objectUrl = URL.createObjectURL(file);
      image.onload = () => {
        URL.revokeObjectURL(objectUrl);
        const scale = Math.min(
          1,
          maxDimension / Math.max(image.width, image.height),
        );
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        const canvas = scope.document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(file);
              return;
            }
            const outputType = blob.type || "image/jpeg";
            const extension = outputType.split("/")[1] || "jpg";
            const baseName =
              getAttachmentName(file).replace(/\.[^.]+$/, "") || "image";
            resolve(
              new File([blob], `${baseName}.${extension}`, {
                type: outputType,
              }),
            );
          },
          "image/jpeg",
          quality,
        );
      };
      image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      };
      image.src = objectUrl;
    });
  }
  async function buildAttachmentPayload(file) {
    const mimeType = getAttachmentMime(file);
    const payload = {
      mime_type: mimeType,
      name: getAttachmentName(file),
      size: file.size,
    };
    if (!canSendInlineToAI(file)) {
      throw new Error(`${payload.name} is not a supported attachment type.`);
    }
    if (isDocxFile(file)) {
      const extractedText = await extractDocxText(file).catch(() => "");
      if (!extractedText) throw new Error(`Could not read text from ${payload.name}.`);
      const data = textToBase64(extractedText);
      if (data.length > MAX_INLINE_BASE64_LENGTH) throw new Error(`${payload.name} is too large to analyze.`);
      return {
        ...payload,
        mime_type: "text/plain",
        data,
      };
    }
    if (isTextLikeFile(file) && file instanceof Blob) {
      const text = await blobToText(file);
      const data = textToBase64(text);
      if (data.length > MAX_INLINE_BASE64_LENGTH) throw new Error(`${payload.name} is too large to analyze.`);
      return {
        ...payload,
        mime_type: mimeType.startsWith("text/") ? mimeType : "text/plain",
        data,
      };
    }
    let sendableFile = mimeType.startsWith("image/")
      ? await resizeImageForVision(file)
      : file;
    let base64Data = await fileToBase64(sendableFile);
    if (
      base64Data.length > MAX_INLINE_BASE64_LENGTH &&
      mimeType.startsWith("image/")
    ) {
      sendableFile = await resizeImageForVision(file, 1024, 0.7);
      base64Data = await fileToBase64(sendableFile);
    }
    if (base64Data.length > MAX_INLINE_BASE64_LENGTH) {
      throw new Error(`${payload.name} is too large to analyze.`);
    }
    return {
      ...payload,
      data: base64Data,
      mime_type: getAttachmentMime(sendableFile),
      size: sendableFile.size,
    };
  }
  function getAttachmentIcon(file) {
    const mimeType = getAttachmentMime(file);
    const extension = getAttachmentExtension(file);
    if (mimeType.startsWith("image/")) return "far fa-image";
    if (mimeType === "application/pdf") return "far fa-file-pdf";
    if (isDocxFile(file)) return "far fa-file-word";
    if (
      [
        "html",
        "css",
        "js",
        "ts",
        "jsx",
        "tsx",
        "py",
        "cpp",
        "c",
        "java",
        "php",
        "rb",
        "go",
        "rs",
      ].includes(extension)
    ) {
      return "fas fa-code";
    }
    return "far fa-file-lines";
  }
  function getAttachmentKind(file) {
    const mimeType = getAttachmentMime(file);
    const extension = getAttachmentExtension(file);
    if (mimeType.startsWith("image/")) return "Image";
    if (mimeType === "application/pdf") return "PDF";
    if (isDocxFile(file)) return "DOCX";
    if (TEXT_FILE_EXTENSIONS.has(extension) || isTextLikeFile(file))
      return extension ? extension.toUpperCase() : "Text";
    return "File";
  }
  function getAttachmentDataUrl(file) {
    const mimeType = getAttachmentMime(file);
    if (file?.data) return `data:${mimeType};base64,${file.data}`;
    if (typeof Blob !== "undefined" && file instanceof Blob)
      return URL.createObjectURL(file);
    return "";
  }
  function ensureFileInspector() {
    let viewer = scope.document.getElementById("fileInspectOverlay");
    if (viewer) return viewer;
    viewer = scope.document.createElement("div");
    viewer.id = "fileInspectOverlay";
    viewer.className = "file-inspect-overlay";
    viewer.innerHTML = scope.sanitizeHtml(`
        <aside class="file-inspect-panel" role="dialog" aria-modal="true" aria-labelledby="fileInspectTitle">
            <div class="file-inspect-topbar">
                <button type="button" class="file-inspect-close" aria-label="Close file preview">
                    <i class="fas fa-xmark"></i>
                </button>
                <i class="file-inspect-file-icon far fa-file-lines"></i>
                <div class="file-inspect-heading">
                    <span class="file-inspect-title" id="fileInspectTitle"></span>
                    <span class="file-inspect-meta"></span>
                </div>
                <div class="file-inspect-actions"></div>
            </div>
            <div class="file-inspect-body"></div>
        </aside>
    `);
    scope.document.body.appendChild(viewer);
    const close = () => viewer.classList.remove("show");
    scope.listen(viewer.querySelector(".file-inspect-close"), "click", close);
    scope.listen(viewer, "click", (event) => {
      if (event.target === viewer) close();
    });
    scope.window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") close();
    });
    return viewer;
  }
  async function getAttachmentPreviewText(file) {
    if (file?._previewText) return file._previewText;
    if (isDocxFile(file)) {
      const text = await extractDocxText(file).catch(() => "");
      file._previewText = text;
      return text;
    }
    if (file instanceof Blob && isTextLikeFile(file)) {
      const text = await blobToText(file);
      file._previewText = text;
      return text;
    }
    if (file?.data && isTextLikeFile(file)) {
      return base64ToText(file.data);
    }
    return "";
  }
  async function openFileInspector(file, fallbackImageSrc = "") {
    if (!file) return;
    const viewer = ensureFileInspector();
    const title = viewer.querySelector(".file-inspect-title");
    const meta = viewer.querySelector(".file-inspect-meta");
    const icon = viewer.querySelector(".file-inspect-file-icon");
    const body = viewer.querySelector(".file-inspect-body");
    const actions = viewer.querySelector(".file-inspect-actions");
    const mimeType = getAttachmentMime(file);
    const fileName = getAttachmentName(file);
    title.textContent = fileName;
    meta.textContent = [getAttachmentKind(file), getAttachmentSize(file)]
      .filter(Boolean)
      .join(" • ");
    icon.className = `file-inspect-file-icon ${getAttachmentIcon(file)}`;
    actions.replaceChildren();
    body.innerHTML = scope.sanitizeHtml(
      '<div class="file-inspect-loading"><i class="fas fa-circle-notch fa-spin"></i><span>Loading preview...</span></div>',
    );
    viewer.classList.add("show");
    if (mimeType.startsWith("image/")) {
      const src = fallbackImageSrc || getAttachmentImageSrc(file);
      body.innerHTML = scope.sanitizeHtml("");
      const image = scope.document.createElement("img");
      image.className = "file-inspect-image";
      image.alt = fileName;
      image.src = src;
      body.appendChild(image);
      return;
    }
    if (mimeType === "application/pdf") {
      const src = getAttachmentDataUrl(file);
      body.innerHTML = scope.sanitizeHtml("");
      if (src) {
        const frame = scope.document.createElement("iframe");
        frame.className = "file-inspect-frame";
        frame.src = src;
        frame.title = fileName;
        body.appendChild(frame);
      } else {
        body.innerHTML = scope.sanitizeHtml(
          '<div class="file-inspect-empty">PDF preview is available for newly attached files.</div>',
        );
      }
      return;
    }
    const text = await getAttachmentPreviewText(file);
    if (text) {
      body.innerHTML = scope.sanitizeHtml("");
      actions.append(
        createCodeActionButton("fas fa-download", "Download file", () =>
          downloadTextFile(text, fileName),
        ),
        createCodeActionButton("far fa-copy", "Copy file", () =>
          copyTextToClipboard(text),
        ),
      );
      const wrapper = scope.document.createElement("div");
      wrapper.className = "file-code-preview";
      const pre = scope.document.createElement("pre");
      pre.className = "file-inspect-code";
      const code = scope.document.createElement("code");
      code.className = `language-${getAttachmentExtension(file) || "text"}`;
      code.textContent = text;
      pre.appendChild(code);
      wrapper.appendChild(pre);
      body.appendChild(wrapper);
      enhanceCodeBlocks(body, getAttachmentExtension(file));
      return;
    }
    body.innerHTML = scope.sanitizeHtml(`
        <div class="file-inspect-empty">
            <i class="${getAttachmentIcon(file)}"></i>
            <span>Preview is not available for this saved file, but new text, code, PDF and DOCX uploads are sent to AI when possible.</span>
        </div>
    `);
  }

  function buildCopyableUserMessage(text, files) {
    const parts = [];
    if (text) parts.push(text);
    if (files && files.length > 0) {
      parts.push(
        files
          .map(
            (file) =>
              `[${getAttachmentKind(file)}: ${getAttachmentName(file)}]`,
          )
          .join("\n"),
      );
    }
    return parts.join("\n\n");
  }
  async function copyTextToClipboard(text) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (typeof context.showToast === "function")
        context.showToast("Message copied", "success");
    } catch (error) {
      const textarea = scope.document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      scope.document.body.appendChild(textarea);
      textarea.select();
      scope.document.execCommand("copy");
      textarea.remove();
      if (typeof context.showToast === "function")
        context.showToast("Message copied", "success");
    }
  }
  function showReviewToast() {
    const message =
      "Thanks for your review, it helps to make our platform better";
    if (typeof context.showToast === "function")
      context.showToast(message, "success");
  }
  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }
  function getCodeLanguageFromClass(codeEl) {
    const className = codeEl?.className || "";
    const match = className.match(/(?:language|lang)-([\w#+.-]+)/i);
    return match ? match[1].toLowerCase() : "";
  }
  function getCodeExtension(language = "txt") {
    const map = {
      javascript: "js",
      js: "js",
      typescript: "ts",
      ts: "ts",
      jsx: "jsx",
      tsx: "tsx",
      html: "html",
      css: "css",
      python: "py",
      py: "py",
      cpp: "cpp",
      c: "c",
      json: "json",
      bash: "sh",
      shell: "sh",
      sql: "sql",
    };
    return map[language] || language || "txt";
  }
  function highlightCode(code, language = "") {
    const html = escapeHtml(code);
    if (language === "diff" || language === "patch") return html.split("\n").map(line => `<span class="gx-diff-line${line.startsWith("+") ? " gx-diff-add" : line.startsWith("-") ? " gx-diff-remove" : ""}">${line || " "}</span>`).join("\n");
    const keywords =
      /\b(const|let|var|function|return|if|else|for|while|class|new|async|await|try|catch|import|from|export|default|type|interface|extends|public|private|protected|static|void|int|float|double|char|bool|true|false|null|undefined|def|self|print|echo|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|CREATE|TABLE)\b/;
    const builtins =
      /\b(document|window|console|Math|Array|Object|String|Number|Promise|React|useState|useEffect)\b/;
    const tokenPattern =
      /(#(?:[0-9a-fA-F]{3,8})\b|[.#][A-Za-z_-][\w-]*|(?<=\s)[A-Za-z-]+(?=\s*:)|&lt;\/?[\w:-]+|\s[\w:-]+(?==)|&quot;.*?&quot;|&#039;.*?&#039;|`[\s\S]*?`|\/\/.*|\/\*[\s\S]*?\*\/|(?<![&\w])#(?![0-9a-fA-F]{3,8}\b).*|\b\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|s|ms)?\b|\b[A-Za-z_$][\w$]*\b)/g;
    // The pattern has one capture group, so the offset is the third argument.
    return html.replace(tokenPattern, (token, _group, offset, source) => {
      const trimmed = token.trim();
      const nextText = source.slice(offset + token.length).trimStart();
      const isCss =
        language === "css" || language === "scss" || language === "sass";
      if (/^#[0-9a-fA-F]{3,8}$/.test(token))
        return `<span class="tok-number">${token}</span>`;
      if (isCss && /^[.#][A-Za-z_-][\w-]*$/.test(trimmed))
        return `<span class="tok-selector">${token}</span>`;
      if (
        isCss &&
        /^[A-Za-z_-][\w-]*$/.test(trimmed) &&
        (code.includes(`.${trimmed}`) || code.includes(`#${trimmed}`))
      )
        return `<span class="tok-selector">${token}</span>`;
      if (isCss && /^[A-Za-z-]+$/.test(trimmed) && nextText.startsWith(":"))
        return `<span class="tok-property">${token}</span>`;
      if (token.startsWith("&lt;"))
        return token.replace(
          trimmed,
          `<span class="tok-tag">${trimmed}</span>`,
        );
      if (
        /^\s[\w:-]+$/.test(token) &&
        ["html", "xml", "jsx", "tsx"].includes(language)
      ) {
        return token.replace(
          trimmed,
          `<span class="tok-attr">${trimmed}</span>`,
        );
      }
      if (
        token.startsWith("&quot;") ||
        token.startsWith("&#039;") ||
        token.startsWith("`")
      )
        return `<span class="tok-string">${token}</span>`;
      if (
        token.startsWith("//") ||
        token.startsWith("/*") ||
        token.startsWith("#")
      )
        return `<span class="tok-comment">${token}</span>`;
      if (/^\d/.test(token)) return `<span class="tok-number">${token}</span>`;
      if (keywords.test(token))
        return `<span class="tok-keyword">${token}</span>`;
      if (builtins.test(token))
        return `<span class="tok-builtin">${token}</span>`;
      return token;
    });
  }
  function downloadTextFile(text, fileName = "code.txt") {
    const blob = new Blob([text], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = scope.document.createElement("a");
    link.href = url;
    link.download = fileName;
    scope.document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }
  function createCodeActionButton(iconClass, label, onClick) {
    const button = scope.document.createElement("button");
    button.type = "button";
    button.className = "code-action-btn";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.innerHTML = scope.sanitizeHtml(`<i class="${iconClass}"></i>`);
    scope.listen(button, "click", onClick);
    return button;
  }
  function normalizeCodeLanguage(language = "") {
    const normalized = String(language || "")
      .toLowerCase()
      .trim();
    const aliases = {
      htm: "html",
      markup: "html",
      xml: "html",
      mjs: "javascript",
      cjs: "javascript",
      sh: "bash",
      zsh: "bash",
      ps1: "powershell",
      text: "text",
      txt: "text",
    };
    return aliases[normalized] || normalized || "text";
  }
  function getDirectCodeElement(pre) {
    if (!pre) return null;
    for (const child of pre.children) {
      if (child.tagName?.toLowerCase() === "code") return child;
    }
    return null;
  }
  function getCodeLanguageFromPre(preEl) {
    const className = preEl?.className || "";
    const match = className.match(/(?:language|lang)-([\w#+.-]+)/i);
    return match ? match[1].toLowerCase() : "";
  }
  // Fences labelled ```lang file=name.ext are files the model made for the user.
  function markFileFences(markdown = "") {
    return markdown.replace(/```([\w#+.-]*)[ \t]+([^\n`]*)/g, (match, language, info) => {
      const file = /file=(["']?)([^\s"'`]+)\1/.exec(info)?.[2];
      const marks = /\{([\d,\s-]+)\}/.exec(info)?.[1]?.replace(/\s/g, "");
      if (!file && !marks) return match;
      return "```" + language + (file ? `:file=${file}` : "") + (marks ? `:hl=${marks}` : "");
    });
  }
  function getCodeFileName(codeEl) {
    const match = (codeEl?.className || "").match(/:file=([^\s:]+)/);
    return match ? match[1].split(/[\/]/).pop().slice(0, 120) : "";
  }
  const FILE_KINDS = {
    py: ["Python", "#3776ab"], js: ["JavaScript", "#e8c547"], ts: ["TypeScript", "#3178c6"], tsx: ["React", "#5fd1f5"],
    jsx: ["React", "#5fd1f5"], html: ["HTML page", "#e8673c"], css: ["Stylesheet", "#6f6cf0"], json: ["JSON data", "#9aa6a3"],
    md: ["Markdown", "#4cc9a4"], txt: ["Text", "#9aa6a3"], csv: ["Spreadsheet", "#22a55b"], sql: ["SQL", "#d48a32"],
    svg: ["SVG graphic", "#f2a33a"], sh: ["Shell script", "#7bc96f"], yml: ["YAML", "#cb4b6d"], yaml: ["YAML", "#cb4b6d"],
    xml: ["XML", "#e8673c"], java: ["Java", "#e76f00"], go: ["Go", "#00add8"], rs: ["Rust", "#dea584"], php: ["PHP", "#777bb3"],
    rb: ["Ruby", "#cc342d"], c: ["C", "#6e8fbf"], cpp: ["C++", "#6e8fbf"], cs: ["C#", "#8f5bd6"], kt: ["Kotlin", "#a97bff"], swift: ["Swift", "#f05138"],
  };
  function formatTextSize(text) {
    const bytes = new Blob([text]).size;
    return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  }
  function createFileCard(pre, codeEl, rawCode, language, fileName) {
    const extension = (fileName.match(/\.([\w]+)$/)?.[1] || getCodeExtension(language)).toLowerCase();
    const [kind, tint] = FILE_KINDS[extension] || [language && language !== "text" ? language.toUpperCase() : "File", "#4cc9a4"];
    const lines = rawCode.replace(/\n$/, "").split("\n").length;
    const card = scope.document.createElement("div");
    card.className = "gx-file-card";
    card.style.setProperty("--file-tint", tint);
    card.innerHTML = scope.sanitizeHtml(`<div class="gx-file-card-row"><span class="gx-file-icon"><span></span></span><span class="gx-file-meta"><strong></strong><small></small></span><span class="gx-file-actions"></span></div><div class="gx-file-code"><div class="ai-code-block"></div></div>`);
    card.querySelector(".gx-file-icon span").textContent = extension.slice(0, 4).toUpperCase();
    card.querySelector("strong").textContent = fileName;
    card.querySelector("small").textContent = `${kind} · ${lines} ${lines === 1 ? "line" : "lines"} · ${formatTextSize(rawCode)}`;
    const actions = card.querySelector(".gx-file-actions");
    const toggle = scope.document.createElement("button");
    toggle.type = "button";
    toggle.className = "gx-file-toggle";
    toggle.setAttribute("aria-expanded", "false");
    toggle.innerHTML = scope.sanitizeHtml(`<span>Show code</span><i class="fas fa-chevron-down"></i>`);
    scope.listen(toggle, "click", () => {
      const open = !card.classList.contains("is-open");
      card.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.querySelector("span").textContent = open ? "Hide code" : "Show code";
    });
    if (context.workspaceManaged) {
      const open = scope.document.createElement("button");
      open.type = "button";
      open.className = "gx-file-open";
      open.textContent = "Open";
      scope.listen(open, "click", () => openInCanvas(rawCode, normalizeCodeLanguage(language), fileName));
      actions.append(open);
    }
    actions.append(
      toggle,
      createCodeActionButton("fas fa-download", `Download ${fileName}`, () => downloadTextFile(rawCode, fileName)),
      createCodeActionButton("far fa-copy", "Copy code", () => copyTextToClipboard(rawCode)),
    );
    codeEl.innerHTML = scope.sanitizeHtml(highlightCode(rawCode, normalizeCodeLanguage(language)));
    pre.replaceWith(card);
    card.querySelector(".gx-file-code > div").append(pre);
  }
  // Files that follow each other read as one list, like a set of attachments.
  function groupFileCards(root) {
    root.querySelectorAll(".gx-file-card").forEach((card) => {
      if (card.parentElement?.classList.contains("gx-file-stack")) return;
      const previous = card.previousElementSibling;
      if (previous?.classList.contains("gx-file-stack")) { previous.append(card); return; }
      if (card.nextElementSibling?.classList.contains("gx-file-card")) {
        const stack = scope.document.createElement("div");
        stack.className = "gx-file-stack";
        card.replaceWith(stack);
        stack.append(card);
      }
    });
  }
  // ```genyxo-action fences are plugin write actions a model proposed. They run
  // only when the user confirms the exact details shown on this card.
  const ACTION_TINTS = { gmail: "#ea4335", github: "#8b949e", "google-drive": "#1fa463", "google-calendar": "#4285f4", "outlook-email": "#0a64c9", "outlook-calendar": "#0a64c9", "microsoft-teams": "#5059c9", notion: "#9b9a97", zoom: "#0b5cff", dropbox: "#0061ff", canva: "#7d2ae8", linear: "#5e6ad2", atlassian: "#1868db", stripe: "#635bff", paypal: "#0070e0", shopify: "#5e8e3e", gitlab: "#fc6d26", spotify: "#1db954", wix: "#0c6efc", "wordpress-com": "#3858e9", netlify: "#05bdba", railway: "#853bce", supabase: "#3ecf8e", kahoot: "#46178f", linkedin: "#0a66c2" };
  // Sends the agent's follow-up turn in Agent mode once the user has decided.
  let forcedMode = null;
  function continueAgent(note) {
    if (!userInput || userInput.disabled || sendBtn.disabled || activeSendController) return;
    forcedMode = "agent";
    userInput.value = note;
    userInput.dispatchEvent(new Event("input", { bubbles: true }));
    sendMessage();
  }
  const ACTION_STATUS = { pending: "Needs your confirmation", running: "Running…", done: "Done", failed: "Failed", cancelled: "Cancelled" };
  const actionStates = new Map();
  function createActionCard(pre, rawCode) {
    let card;
    try { card = JSON.parse(rawCode.trim()); } catch { card = null; }
    const element = scope.document.createElement("div");
    element.className = "gx-action-card";
    if (!card?.id) {
      element.classList.add("is-loading");
      element.textContent = "Preparing action…";
      pre.replaceWith(element);
      return;
    }
    const state = { ...card, ...(actionStates.get(card.id) || {}) };
    element.dataset.actionId = card.id;
    element.dataset.status = state.status || "pending";
    element.style.setProperty("--action-tint", ACTION_TINTS[card.plugin] || "var(--gx-accent, #5ee0c4)");
    element.setAttribute("role", "group");
    element.setAttribute("aria-label", `${card.pluginName || "Plugin"} action: ${card.title || "Action"}`);
    element.innerHTML = scope.sanitizeHtml(`<div class="gx-action-head"><span class="gx-action-mark" aria-hidden="true"></span><span class="gx-action-heading"><strong></strong><small></small></span><span class="gx-action-badge"></span></div><dl class="gx-action-fields"></dl><div class="gx-action-foot"><p class="gx-action-result" role="status"></p><span class="gx-action-buttons"><button type="button" class="gx-action-cancel">Cancel</button><button type="button" class="gx-action-confirm">Confirm</button></span></div>`);
    element.querySelector(".gx-action-mark").textContent = (card.pluginName || "?").slice(0, 1);
    element.querySelector(".gx-action-heading strong").textContent = card.title || "Plugin action";
    element.querySelector(".gx-action-heading small").textContent = card.pluginName || "Plugin";
    const fields = element.querySelector(".gx-action-fields");
    for (const field of Array.isArray(card.fields) ? card.fields : []) {
      const row = scope.document.createElement("div");
      const label = scope.document.createElement("dt");
      const value = scope.document.createElement("dd");
      label.textContent = String(field.label || "");
      value.textContent = String(field.value || "");
      row.append(label, value);
      fields.append(row);
    }
    if (card.body) {
      // A div, not <pre>: chat code styles must not restyle the exact message text.
      const body = scope.document.createElement("div");
      body.className = "gx-action-body";
      body.textContent = card.body + (card.bodyTruncated ? "\n…" : "");
      fields.after(body);
    }
    const render = (next) => {
      Object.assign(state, next);
      element.dataset.status = state.status;
      element.querySelector(".gx-action-badge").textContent = ACTION_STATUS[state.status] || state.status;
      const result = element.querySelector(".gx-action-result");
      result.textContent = "";
      if (state.status === "done") {
        result.textContent = state.result?.summary || "Done";
        if (typeof state.result?.url === "string" && /^https:\/\//.test(state.result.url)) {
          const link = scope.document.createElement("a");
          link.href = state.result.url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "Open ↗";
          result.append(" ", link);
        }
      } else if (state.status === "failed") result.textContent = state.error || state.result?.error || "The action failed.";
      else if (state.status === "cancelled") result.textContent = "Nothing was sent or changed.";
      element.querySelectorAll(".gx-action-buttons button").forEach((button) => { button.disabled = state.status !== "pending"; });
      element.querySelector(".gx-action-buttons").hidden = state.status !== "pending" && state.status !== "running";
    };
    const request = async (path, method = "GET") => {
      const response = await scope.fetch(`${context.API_BASE_URL}/integrations/actions/${encodeURIComponent(card.id)}${path}`, { method, headers: { Authorization: `Bearer ${context.token}` } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Object.assign(new Error(Array.isArray(data.message) ? data.message.join(". ") : data.message || "Request failed"), { status: response.status });
      return { status: data.status, result: data.result, error: data.result?.error };
    };
    const act = async (verb) => {
      const previous = state.status;
      render({ status: verb === "confirm" ? "running" : previous });
      try {
        const next = await request(`/${verb}`, "POST");
        actionStates.set(card.id, next);
        render(next);
        // In an agent task, the agent picks up where it stopped for confirmation.
        if (element.closest(".bot-message")?.querySelector(":scope > .gx-plan-slot") && (next.status === "done" || next.status === "cancelled"))
          continueAgent(next.status === "done" ? `Confirmed: ${card.title || "the action"}. Continue the task.` : `I cancelled: ${card.title || "the action"}. Do not do it; continue without it or tell me what you need.`);
      } catch (error) {
        // Another tab may have handled it already: show the real state.
        const latest = error.status === 409 ? await request("").catch(() => null) : null;
        const next = latest || { status: verb === "confirm" && error.status && error.status !== 410 ? "failed" : previous, error: error.message };
        if (error.status === 410) next.status = "cancelled";
        actionStates.set(card.id, next);
        render(next);
        if (!latest) context.showToast?.(error.message, "error");
      }
    };
    scope.listen(element.querySelector(".gx-action-confirm"), "click", () => act("confirm"));
    scope.listen(element.querySelector(".gx-action-cancel"), "click", () => act("cancel"));
    render({});
    pre.replaceWith(element);
  }
  // ```genyxo-media fences are audio and video the chat model generated with
  // its built-in tools. Videos render in the background, so the card polls.
  const mediaStates = new Map();
  const mediaPollers = new Set();
  const MEDIA_LABELS = { video: "Video", speech: "Voice-over", music: "Music" };
  function createMediaCard(pre, rawCode) {
    let card;
    try { card = JSON.parse(rawCode.trim()); } catch { card = null; }
    const element = scope.document.createElement("div");
    element.className = "gx-media-card";
    if (!card?.id || !/^[0-9a-f-]{36}$/i.test(card.id)) {
      element.classList.add("is-loading");
      element.textContent = "Preparing media…";
      pre.replaceWith(element);
      return;
    }
    const src = `${context.API_BASE_URL}/chat/media/${card.id}`;
    element.dataset.kind = card.kind || "media";
    element.innerHTML = scope.sanitizeHtml(`<div class="gx-media-head"><span class="gx-media-kind"></span><span class="gx-media-title"></span><a class="gx-media-download" download>Download</a></div><div class="gx-media-body"></div>`);
    element.querySelector(".gx-media-kind").textContent = MEDIA_LABELS[card.kind] || "Media";
    element.querySelector(".gx-media-title").textContent = card.title || "";
    const download = element.querySelector(".gx-media-download");
    download.href = src;
    const body = element.querySelector(".gx-media-body");
    const render = (status, error) => {
      element.dataset.status = status;
      body.textContent = "";
      download.hidden = status !== "ready";
      if (status === "ready") {
        const player = scope.document.createElement(card.kind === "video" ? "video" : "audio");
        player.controls = true;
        player.preload = "metadata";
        player.src = src;
        if (card.kind === "video") player.playsInline = true;
        body.append(player);
      } else if (status === "failed") {
        body.textContent = error || "Generation failed. Credits were refunded.";
      } else {
        const waiting = scope.document.createElement("span");
        waiting.className = "gx-media-wait";
        waiting.textContent = card.kind === "video" ? "Rendering video… usually 1–3 minutes" : "Generating…";
        body.append(waiting);
      }
    };
    const known = mediaStates.get(card.id);
    render(known?.status || card.status || "ready", known?.error);
    if ((known?.status || card.status) === "pending" && !mediaPollers.has(card.id)) {
      mediaPollers.add(card.id);
      const poll = async () => {
        try {
          const response = await scope.fetch(`${src}/status`);
          const data = await response.json();
          if (data.status && data.status !== "pending") {
            mediaStates.set(card.id, { status: data.status, error: data.error });
            mediaPollers.delete(card.id);
            scope.document.querySelectorAll(".gx-media-card").forEach((node) => node._mediaId === card.id && node._render?.(data.status, data.error));
            return;
          }
        } catch { /* Keep polling through brief network errors. */ }
        scope.setTimeout(poll, 6000);
      };
      scope.setTimeout(poll, 6000);
    }
    element._mediaId = card.id;
    element._render = render;
    pre.replaceWith(element);
  }
  // ```genyxo-map fences are places or a route from the built-in map tools. The
  // React map card mounts into the element; while the answer streams the same
  // element is reused, so the map is not rebuilt on every token.
  const mapCards = new Map();
  function createMapCard(pre, rawCode) {
    const key = rawCode.trim();
    let element = mapCards.get(key);
    if (!element) {
      let data;
      try { data = JSON.parse(key); } catch { data = null; }
      if (!data || (data.type !== "places" && data.type !== "route")) { pre.remove(); return; }
      element = scope.document.createElement("div");
      element.className = "gx-map-card-slot";
      mapCards.set(key, element);
      pre.replaceWith(element);
      scope.document.dispatchEvent(new CustomEvent("genyxo:map-card", { detail: { element, data } }));
      return;
    }
    pre.replaceWith(element);
  }
  // ```genyxo-sources (pages an answer used) and ```genyxo-memory ("Memory updated")
  // become React cards the same way, keyed by their content so streaming keeps them.
  const richCards = new Map();
  function createRichCard(pre, rawCode, kind) {
    const key = `${kind}:${rawCode.trim()}`;
    let element = richCards.get(key);
    if (element) { pre.replaceWith(element); return; }
    let data;
    try { data = JSON.parse(rawCode.trim()); } catch { data = null; }
    if (!data) { pre.remove(); return; }
    element = scope.document.createElement("div");
    element.className = `gx-rich-slot gx-rich-${kind}`;
    richCards.set(key, element);
    pre.replaceWith(element);
    scope.document.dispatchEvent(new CustomEvent("genyxo:rich-card", { detail: { kind, element, data } }));
  }
  // Interactive cards that are not JSON fences (tables, diagrams), kept by content like the others.
  function createRichSlot(node, kind, key, data) {
    let element = richCards.get(key);
    if (element) { node.replaceWith(element); return; }
    element = scope.document.createElement("div");
    element.className = `gx-rich-slot gx-rich-${kind}`;
    richCards.set(key, element);
    node.replaceWith(element);
    scope.document.dispatchEvent(new CustomEvent("genyxo:rich-card", { detail: { kind, element, data } }));
  }
  // While an answer streams, diagrams show as code and tables as plain tables;
  // the finished answer turns them into interactive cards.
  let finalMarkdownRender = false;
  function cellText(cell) {
    const clone = cell.cloneNode(true);
    clone.querySelectorAll("[data-tex]").forEach((node) => node.replaceWith(`$${node.getAttribute("data-tex")}$`));
    return (clone.textContent || "").replace(/\s+/g, " ").trim();
  }
  function enhanceTables(root) {
    root.querySelectorAll("table").forEach((table) => {
      if (table.closest(".gx-rich-slot, .ai-code-block, .gx-file-card")) return;
      const headRow = table.querySelector("thead tr") || table.querySelector("tr");
      if (!headRow) return;
      const read = (cell) => ({ html: cell.innerHTML, text: cellText(cell) });
      const head = [...headRow.children].map(read);
      const rows = [...table.querySelectorAll("tbody tr")].filter((row) => row !== headRow).map((row) => head.map((_, column) => (row.children[column] ? read(row.children[column]) : { html: "", text: "" })));
      if (!head.length || !rows.length) return;
      const align = [...headRow.children].map((cell) => cell.getAttribute("align") || cell.style.textAlign || null);
      createRichSlot(table, "table", `table:${table.outerHTML}`, { head, rows, align });
    });
  }
  function createHighlightedCodeBlock(pre, codeEl, rawCode, language, index) {
    if (finalMarkdownRender && /(?:^|\s)language-mermaid(?:\s|$)/.test(codeEl?.className || "") && rawCode.trim()) {
      createRichSlot(pre, "mermaid", `mermaid:${rawCode.trim()}`, { source: rawCode.trim() });
      return;
    }
    if (/(?:^|\s)language-genyxo-map(?:\s|$)/.test(codeEl?.className || "")) {
      createMapCard(pre, rawCode);
      return;
    }
    const rich = /(?:^|\s)language-genyxo-(sources|memory|task|weather|code|market|time)(?:\s|$)/.exec(codeEl?.className || "");
    if (rich) {
      createRichCard(pre, rawCode, rich[1]);
      return;
    }
    if (/(?:^|\s)language-genyxo-media(?:\s|$)/.test(codeEl?.className || "")) {
      createMediaCard(pre, rawCode);
      return;
    }
    if (/(?:^|\s)language-genyxo-action(?:\s|$)/.test(codeEl?.className || "")) {
      createActionCard(pre, rawCode);
      return;
    }
    const fileName = getCodeFileName(codeEl);
    if (fileName) {
      createFileCard(pre, codeEl, rawCode, language, fileName);
      return;
    }
    const normalizedLanguage = normalizeCodeLanguage(language);
    const code = rawCode.replace(/\n+$/, "");
    const wrapper = scope.document.createElement("div");
    wrapper.className = "ai-code-block";
    if (codeWrapPreferred()) wrapper.classList.add("is-wrapped");
    const header = scope.document.createElement("div");
    header.className = "ai-code-header";
    const label = scope.document.createElement("span");
    label.className = "ai-code-language";
    label.textContent = normalizedLanguage;
    const actions = scope.document.createElement("div");
    actions.className = "ai-code-actions";
    // Lines the answer points at (```js {2,4-6}), and lines changed since the
    // same code appeared in an earlier answer.
    const marked = parseLineRanges(/:hl=([\d,-]+)/.exec(codeEl?.className || "")?.[1] || "");
    const previous = finalMarkdownRender ? previousCodeVersion(pre, code, normalizedLanguage, getCodeFileName(codeEl)) : null;
    const changes = previous === null ? null : diffLines(previous, code);
    const changed = new Set((changes || []).filter((line) => line.kind === "added").map((line) => line.newLine));
    let showingChanges = false;
    let badge = null;
    const paint = () => renderCodeLines(codeEl, wrapper, code, normalizedLanguage, showingChanges ? { diff: changes } : { marked, changed });
    const runAs = finalMarkdownRender ? runLanguageOf(normalizedLanguage) : null;
    if (runAs) actions.append(createRunButton(wrapper, code, runAs));
    if (changes && changed.size + changes.filter((line) => line.kind === "removed").length) {
      const added = changes.filter((line) => line.kind === "added").length;
      const removed = changes.filter((line) => line.kind === "removed").length;
      badge = scope.document.createElement("span");
      badge.className = "ai-code-changes";
      badge.innerHTML = scope.sanitizeHtml(`<span class="is-added">+${added}</span> <span class="is-removed">−${removed}</span>`);
      badge.title = "Changed since the previous version";
      const toggle = createCodeActionButton("fas fa-code-compare", "Show changes", () => {
        showingChanges = !showingChanges;
        toggle.setAttribute("aria-pressed", String(showingChanges));
        toggle.setAttribute("aria-label", showingChanges ? "Hide changes" : "Show changes");
        toggle.title = showingChanges ? "Hide changes" : "Show changes";
        paint();
      });
      toggle.setAttribute("aria-pressed", "false");
      actions.append(toggle);
    }
    const wrapToggle = createCodeActionButton("fas fa-arrow-turn-down", "Wrap long lines", () => setCodeWrap(!wrapper.classList.contains("is-wrapped")));
    wrapToggle.classList.add("ai-code-wrap-toggle");
    wrapToggle.setAttribute("aria-pressed", String(wrapper.classList.contains("is-wrapped")));
    actions.append(wrapToggle);
    if (context.workspaceManaged) {
      actions.append(
        createCodeActionButton("fas fa-up-right-from-square", "Open in canvas", () =>
          openInCanvas(rawCode, normalizedLanguage),
        ),
      );
    }
    actions.append(
      createCodeActionButton("fas fa-download", "Download code", () => {
        downloadTextFile(
          rawCode,
          `genyxo-code-${Date.now()}-${index + 1}.${getCodeExtension(normalizedLanguage)}`,
        );
      }),
      createCodeActionButton("far fa-copy", "Copy code", () =>
        copyTextToClipboard(rawCode),
      ),
    );
    header.append(label, ...(badge ? [badge] : []), actions);
    paint();
    pre.replaceWith(wrapper);
    wrapper.append(header, pre);
  }
  /* ---------- Code blocks: lines, wrapping, changes, running ---------- */
  const CODE_WRAP_KEY = "gx-code-wrap";
  function codeWrapPreferred() {
    try { return scope.window.localStorage.getItem(CODE_WRAP_KEY) === "1"; } catch { return false; }
  }
  /** Wrapping is one preference for every code block. */
  function setCodeWrap(wrap) {
    try { scope.window.localStorage.setItem(CODE_WRAP_KEY, wrap ? "1" : "0"); } catch { /* private mode */ }
    scope.document.querySelectorAll(".ai-code-block").forEach((block) => {
      block.classList.toggle("is-wrapped", wrap);
      block.querySelector(".ai-code-wrap-toggle")?.setAttribute("aria-pressed", String(wrap));
    });
  }
  /** The same code as it stood in an earlier answer of this chat, if any. */
  function previousCodeVersion(pre, code, language, file) {
    const bubble = pre.closest(".bot-message");
    if (!bubble || !DOM.chatBox || code.split("\n").length < 2) return null;
    const answers = [...DOM.chatBox.querySelectorAll(".bot-message")];
    const index = answers.indexOf(bubble);
    if (index <= 0) return null;
    const earlier = answers.slice(Math.max(0, index - 6), index).filter((item) => !item.dataset.alternativeTo).map((item) => item._botText || "");
    return findPreviousVersion(code, language, file, earlier);
  }
  /**
   * The code as numbered lines: highlighted, with marked and changed lines, or
   * as a diff against the previous version (removed lines in place).
   */
  function renderCodeLines(codeEl, wrapper, code, language, view) {
    const line = (html, n, className = "") => `<span class="ai-code-line${className}"${n ? ` data-n="${n}"` : ""}>${html}</span>`;
    let html;
    let count;
    if (view.diff) {
      count = view.diff.length;
      html = view.diff
        .map((item) => {
          const highlighted = highlightCode(item.text, language);
          return line(highlighted || "", item.kind === "removed" ? "" : item.newLine, item.kind === "added" ? " is-added" : item.kind === "removed" ? " is-removed" : "");
        })
        .join("");
    } else if (language === "diff" || language === "patch") {
      const lines = escapeHtml(code).split("\n");
      count = lines.length;
      html = lines
        .map((text, index) => line(text, index + 1, /^\+(?!\+\+ )/.test(text) ? " is-added" : /^-(?!-- )/.test(text) ? " is-removed" : /^@@/.test(text) ? " is-hunk" : ""))
        .join("");
    } else {
      const lines = splitHighlightedLines(highlightCode(code, language));
      count = lines.length;
      html = lines.map((text, index) => line(text, index + 1, `${view.marked?.has(index + 1) ? " is-marked" : ""}${view.changed?.has(index + 1) ? " is-changed" : ""}`)).join("");
    }
    codeEl.innerHTML = scope.sanitizeHtml(html);
    wrapper.classList.toggle("has-gutter", count >= 3);
    wrapper.classList.toggle("is-diff", Boolean(view.diff));
    wrapper.style.setProperty("--gx-gutter", `${String(count).length + 1.5}ch`);
  }
  function createRunButton(wrapper, code, language) {
    const button = createCodeActionButton("fas fa-play", language === "html" ? "Preview" : "Run code", () => {
      if (wrapper._run) {
        wrapper._run.abort();
        return;
      }
      void runCodeBlock(wrapper, code, language, button);
    });
    button.classList.add("ai-code-run");
    return button;
  }
  /** Runs the block and shows its output under it. */
  async function runCodeBlock(wrapper, code, language, button) {
    let panel = wrapper.querySelector(".ai-code-output");
    if (!panel) {
      panel = scope.document.createElement("div");
      panel.className = "ai-code-output";
      panel.setAttribute("role", "region");
      panel.setAttribute("aria-label", "Output");
      panel.innerHTML = scope.sanitizeHtml(`<div class="ai-code-output-head"><span class="ai-code-output-status" role="status"></span><span class="ai-code-output-time"></span><span class="ai-code-output-spacer"></span><button type="button" class="ai-code-output-again"><i class="fas fa-rotate-right" aria-hidden="true"></i><span>Run again</span></button><button type="button" class="ai-code-output-close" aria-label="Close output" title="Close output"><i class="fas fa-xmark" aria-hidden="true"></i></button></div><div class="ai-code-output-body"></div>`);
      scope.listen(panel.querySelector(".ai-code-output-again"), "click", () => !wrapper._run && runCodeBlock(wrapper, code, language, button));
      scope.listen(panel.querySelector(".ai-code-output-close"), "click", () => {
        wrapper._run?.abort();
        panel.remove();
      });
      wrapper.append(panel);
    }
    const status = panel.querySelector(".ai-code-output-status");
    const time = panel.querySelector(".ai-code-output-time");
    const body = panel.querySelector(".ai-code-output-body");
    panel.dataset.state = "running";
    if (language === "html") {
      // The page itself, live, in a frame that cannot reach the app.
      const frame = scope.document.createElement("iframe");
      frame.className = "ai-code-preview";
      frame.setAttribute("sandbox", "allow-scripts");
      frame.setAttribute("title", "Preview");
      frame.srcdoc = code;
      body.replaceChildren(frame);
      status.textContent = "Preview";
      time.textContent = "";
      panel.dataset.state = "done";
      return;
    }
    if (language === "python" && !context.token) {
      status.textContent = "Sign in to run Python";
      body.replaceChildren();
      panel.dataset.state = "error";
      return;
    }
    const controller = new AbortController();
    wrapper._run = controller;
    button.classList.add("is-running");
    button.setAttribute("aria-label", "Stop");
    button.title = "Stop";
    button.querySelector("i").className = "fas fa-stop";
    status.textContent = language === "python" ? "Running in the sandbox…" : "Running…";
    time.textContent = "";
    body.replaceChildren();
    let result;
    try {
      result = language === "python"
        ? await runPython(code, { apiBase: context.API_BASE_URL, token: context.token, signal: controller.signal })
        : await runJavaScript(code, controller.signal);
    } catch (error) {
      result = { ok: false, seconds: 0, images: [], lines: [{ stream: controller.signal.aborted ? "info" : "err", text: controller.signal.aborted ? "Stopped." : "The run could not start. Check your connection and try again." }] };
    }
    wrapper._run = null;
    button.classList.remove("is-running");
    button.setAttribute("aria-label", "Run code");
    button.title = "Run code";
    button.querySelector("i").className = "fas fa-play";
    if (!panel.isConnected) return;
    panel.dataset.state = result.ok ? "done" : "error";
    status.textContent = result.ok ? "Finished" : "Finished with errors";
    time.textContent = result.seconds ? `${result.seconds < 1 ? Math.round(result.seconds * 1000) + " ms" : result.seconds.toFixed(2) + " s"}` : "";
    const out = scope.document.createElement("pre");
    out.className = "ai-code-output-text";
    for (const item of result.lines) {
      const row = scope.document.createElement("span");
      row.className = `ai-code-output-line is-${item.stream}`;
      row.textContent = item.text;
      out.append(row);
    }
    if (!result.lines.length) {
      const empty = scope.document.createElement("span");
      empty.className = "ai-code-output-line is-info";
      empty.textContent = "No output.";
      out.append(empty);
    }
    body.replaceChildren(out);
    for (const image of result.images) {
      const picture = scope.document.createElement("img");
      picture.className = "ai-code-output-image";
      picture.src = image.src;
      picture.alt = image.name;
      body.append(picture);
    }
  }
  function enhanceCodeBlocks(root, defaultLanguage = "") {
    if (!root) return;
    root.querySelectorAll("pre").forEach((pre, index) => {
      if (pre.closest(".ai-code-block")) return;
      let codeEl = getDirectCodeElement(pre);
      const rawCode = codeEl ? codeEl.textContent || "" : pre.textContent || "";
      if (!rawCode.trim()) return;
      if (!codeEl) {
        pre.textContent = "";
        codeEl = scope.document.createElement("code");
        pre.appendChild(codeEl);
      }
      const normalizedDefaultLanguage = normalizeCodeLanguage(defaultLanguage);
      const language =
        getCodeLanguageFromClass(codeEl) ||
        getCodeLanguageFromPre(pre) ||
        (normalizedDefaultLanguage !== "text"
          ? normalizedDefaultLanguage
          : "") ||
        inferCodeLanguageFromText(rawCode);
      createHighlightedCodeBlock(pre, codeEl, rawCode, language, index);
    });
    groupFileCards(root);
  }
  function looksLikeRawCodeResponse(markdown = "") {
    const trimmed = markdown.trim();
    if (!trimmed || trimmed.includes("```")) return false;
    return (
      /^<!doctype\s+html/i.test(trimmed) ||
      /^<html[\s>]/i.test(trimmed) ||
      /^<style[\s>]/i.test(trimmed) ||
      /^<script[\s>]/i.test(trimmed) ||
      /<\/(html|body|style|script)>/i.test(trimmed)
    );
  }
  function inferCodeLanguageFromText(text = "") {
    const trimmed = text.trim();
    if (
      /^<!doctype\s+html/i.test(trimmed) ||
      /^<html[\s>]/i.test(trimmed) ||
      /<\/(html|head|body|style|script)>/i.test(trimmed)
    )
      return "html";
    if (
      /^<style[\s>]/i.test(trimmed) ||
      /(^|\n)\s*[.#]?[\w-]+\s*\{/.test(trimmed)
    )
      return "css";
    if (
      /^<script[\s>]/i.test(trimmed) ||
      /\b(function|const|let|document|window)\b/.test(trimmed)
    )
      return "javascript";
    if (/^\s*[{[][\s\S]*[}\]]\s*$/.test(trimmed)) return "json";
    return "text";
  }
  function normalizeBotMarkdown(markdown = "") {
    const looseCodeMarkdown = normalizeLooseCodeMarkdown(markdown || "");
    if (looseCodeMarkdown !== (markdown || "")) return looseCodeMarkdown;
    if (!looksLikeRawCodeResponse(markdown)) return markdown || "";
    const language = inferCodeLanguageFromText(markdown);
    return `\`\`\`${language}\n${markdown.trim()}\n\`\`\``;
  }
  function hasOpenMarkdownCodeFence(markdown = "") {
    const matches = markdown.match(/(^|\n)\s*```/g);
    return Boolean(matches && matches.length % 2 === 1);
  }
  function closeOpenMarkdownCodeFence(markdown = "") {
    if (!hasOpenMarkdownCodeFence(markdown)) return markdown;
    return `${markdown.replace(/\s*$/, "")}\n\`\`\``;
  }
  function normalizeLooseCodeMarkdown(markdown = "") {
    if (!markdown || markdown.includes("```")) return markdown;
    const match = markdown.match(
      /(^|\n)(\s*)(<!doctype\s+html|<html[\s>]|<style[\s>]|<script[\s>])/i,
    );
    if (!match || typeof match.index !== "number") return markdown;
    const codeStartIndex = match.index + match[1].length;
    const intro = markdown.slice(0, codeStartIndex).trimEnd();
    const code = markdown.slice(codeStartIndex).trim();
    const language = inferCodeLanguageFromText(code);
    return `${intro ? `${intro}\n\n` : ""}\`\`\`${language}\n${code}\n\`\`\``;
  }
  function renderMarkdownInto(element, markdown, options = {}) {
    // A model's <think> block is not part of the answer: it joins the answer's reasoning.
    const thinking = splitThinking(markdown || "");
    if (thinking.thinking || thinking.open) {
      markdown = thinking.answer;
      const bubble = element.closest?.(".bot-message");
      if (bubble && messageList.keyOf(bubble)) {
        const reasoning = bubble._reasoning || (bubble._reasoning = { steps: [], thoughts: "", firstTokenMs: null, totalMs: null, live: Boolean(options.streaming), startedAt: performance.now() });
        if (reasoning.thoughts !== thinking.thinking && (!reasoning.thoughts || reasoning._inline)) {
          reasoning.thoughts = thinking.thinking;
          reasoning._inline = true;
          publishReasoning(bubble);
        }
      }
    }
    // Suggested follow-ups (```genyxo-next) belong to the composer, not the answer.
    if ((markdown || "").includes("`")) markdown = withoutNext(markdown || "", options.streaming);
    const sourceMarkdown = options.streaming
      ? closeOpenMarkdownCodeFence(markdown || "")
      : markdown || "";
    const normalizedMarkdown = markFileFences(normalizeBotMarkdown(sourceMarkdown));
    const math = extractMath(normalizedMarkdown, { streaming: options.streaming });
    const parsed = restoreMath(DOMPurify.sanitize(marked.parse(math.text)), math.segments);
    element.innerHTML = scope.sanitizeHtml(
      parsed || `<pre><code>${escapeHtml(markdown || "")}</code></pre>`,
    );
    finalMarkdownRender = !options.streaming;
    enhanceCodeBlocks(element, inferCodeLanguageFromText(markdown || ""));
    finalMarkdownRender = false;
    const final = !options.streaming;
    if (element.querySelector("[data-math-loading]"))
      void loadMath().then(() => {
        upgradeMath(element, scope.sanitizeHtml);
        if (final) enhanceTables(element);
      }, () => final && enhanceTables(element));
    else if (final) enhanceTables(element);
  }
  /**
   * The answer's text container. A streamed answer writes into the same
   * .bot-message-text a saved one has, so both read (and are styled) alike;
   * the waiting loader it replaces goes.
   */
  function answerTextOf(element) {
    if (!element?.classList?.contains("message-content")) return element;
    let text = element.querySelector(":scope > .bot-message-text");
    if (!text) {
      text = scope.document.createElement("div");
      text.className = "message-text bot-message-text";
      element.querySelector(":scope > .chat-loader")?.remove();
      element.prepend(text);
    }
    return text;
  }
  function createStreamingMarkdownRenderer(element, onRender) {
    let animationFrame = 0;
    let renderTimer = 0;
    let latestMarkdown = "";
    let lastRenderAt = 0;
    const minRenderInterval = 90;
    const clearPendingRender = () => {
      if (renderTimer) {
        clearTimeout(renderTimer);
        renderTimer = 0;
      }
      if (animationFrame) {
        if (typeof scope.cancelAnimationFrame === "function") {
          scope.cancelAnimationFrame(animationFrame);
        }
        animationFrame = 0;
      }
    };
    const render = (streaming = true) => {
      lastRenderAt = performance.now();
      if (streaming) element.classList.add("is-streaming-render");
      renderMarkdownInto(answerTextOf(element), latestMarkdown, { streaming });
      if (typeof onRender === "function") onRender();
    };
    return {
      update(markdown) {
        latestMarkdown = markdown || "";
        if (renderTimer || animationFrame) return;
        const elapsed = performance.now() - lastRenderAt;
        const delay = Math.max(0, minRenderInterval - elapsed);
        renderTimer = setTimeout(() => {
          renderTimer = 0;
          animationFrame = scope.requestAnimationFrame(() => {
            animationFrame = 0;
            render(true);
          });
        }, delay);
      },
      flush(markdown = latestMarkdown) {
        latestMarkdown = markdown || "";
        clearPendingRender();
        element.classList.remove("is-streaming-render");
        render(false);
      },
    };
  }
  function getPreviousUserMessage(botBubble) {
    let current = botBubble?.previousElementSibling;
    while (current) {
      if (current.classList?.contains("user-message")) return current;
      current = current.previousElementSibling;
    }
    return null;
  }
  function getResponseActivity(botBubble, sourcesOnly = false) {
    const steps = sourcesOnly ? [] : (botBubble?._activity || []).map((step) => ({
      title: step,
      body: "",
    }));
    const sources = botBubble?._sources || [];
    if (sources.length) {
      steps.push({ title: "Attached documents used", body: sources.join(", ") });
    }
    if (!steps.length) {
      steps.push({
        title: sourcesOnly ? "No attached documents used" : "Activity unavailable",
        body: sourcesOnly
          ? "No document was included in the context for this response."
          : "This response has no recorded activity details.",
      });
    }
    return steps;
  }
  // How the model reached the answer, as it happens: steps with their time,
  // its reasoning summary, then the record the server saved. Thought chunks
  // arrive fast, so the panel is updated at most once a frame.
  function liveReasoning(botBubble) {
    if (!botBubble._reasoning)
      botBubble._reasoning = { steps: [], thoughts: "", firstTokenMs: null, totalMs: null, live: true, startedAt: performance.now() };
    return botBubble._reasoning;
  }
  function publishReasoning(botBubble, now = false) {
    const push = () => {
      botBubble._reasoningFrame = 0;
      const reasoning = botBubble._reasoning;
      if (reasoning) setAnswer(botBubble, { reasoning: { ...reasoning, steps: [...reasoning.steps] } });
    };
    if (now) {
      if (botBubble._reasoningFrame) scope.cancelAnimationFrame(botBubble._reasoningFrame);
      push();
    } else if (!botBubble._reasoningFrame) botBubble._reasoningFrame = scope.requestAnimationFrame(push);
  }
  function recordReasoning(botBubble, data) {
    if (data.status === "activity" && typeof data.step === "string") {
      const reasoning = liveReasoning(botBubble);
      reasoning.steps.push({ title: data.step, ms: Number.isFinite(data.at) ? data.at : Math.round(performance.now() - reasoning.startedAt) });
      publishReasoning(botBubble);
    } else if (data.status === "thought" && typeof data.text === "string") {
      liveReasoning(botBubble).thoughts += data.text;
      publishReasoning(botBubble);
    } else if (data.token && botBubble._reasoning && botBubble._reasoning.firstTokenMs === null && String(data.token).trim()) {
      botBubble._reasoning.firstTokenMs = Math.round(performance.now() - botBubble._reasoning.startedAt);
      publishReasoning(botBubble);
    } else if (data.status === "reasoning" && data.reasoning) {
      const saved = reasoningFromHistory({ reasoning: data.reasoning }, null);
      if (saved) {
        const startedAt = botBubble._reasoning?.startedAt ?? null;
        botBubble._reasoning = { ...saved, thoughts: saved.thoughts || botBubble._reasoning?.thoughts || "", startedAt };
        publishReasoning(botBubble, true);
      }
    } else if (data.status === "done" && botBubble._reasoning) {
      const reasoning = botBubble._reasoning;
      reasoning.live = false;
      reasoning.totalMs ??= Math.round(performance.now() - (reasoning.startedAt || performance.now()));
      publishReasoning(botBubble, true);
    }
  }
  function recordResponseActivity(botBubble, data) {
    recordReasoning(botBubble, data);
    if (data.status === "next") {
      botBubble._botText = withoutNext(botBubble._botText || "");
      if (botBubble === latestAnswer()) setNextSuggestions(data.suggestions);
      return;
    }
    if (data.status === "activity" && typeof data.step === "string") {
      botBubble._activity ||= [];
      if (botBubble._activity.at(-1) !== data.step) botBubble._activity.push(data.step);
      setAnswer(botBubble, { activity: data.step });
      if (Array.isArray(data.sources)) botBubble._sources = data.sources;
    }
    if (data.status === "done") {
      botBubble._activity ||= [];
      botBubble._activity.push("Response saved");
      setAnswer(botBubble, { activity: null });
    }
  }
  function ensureReasoningPanel() {
    let panel = scope.document.getElementById("reasoningPanelOverlay");
    if (panel) return panel;
    panel = scope.document.createElement("div");
    panel.id = "reasoningPanelOverlay";
    panel.className = "reasoning-panel-overlay";
    panel.innerHTML = scope.sanitizeHtml(`
        <aside class="reasoning-panel" role="dialog" aria-modal="true" aria-labelledby="reasoningPanelTitle">
            <div class="reasoning-panel-header">
                <h2 id="reasoningPanelTitle">Response activity</h2>
                <button type="button" class="reasoning-panel-close" aria-label="Close reasoning panel">
                    <i class="fas fa-xmark"></i>
                </button>
            </div>
            <div class="reasoning-panel-body"></div>
        </aside>
    `);
    scope.document.body.appendChild(panel);
    const close = () => panel.classList.remove("show");
    scope.listen(panel.querySelector(".reasoning-panel-close"), "click", close);
    scope.listen(panel, "click", (event) => {
      if (event.target === panel) close();
    });
    return panel;
  }
  function openReasoningPanel(botBubble, sourcesOnly = false) {
    const panel = ensureReasoningPanel();
    panel.querySelector("#reasoningPanelTitle").textContent = sourcesOnly
      ? "Sources used" : "Response activity";
    const body = panel.querySelector(".reasoning-panel-body");
    const steps = getResponseActivity(botBubble, sourcesOnly);
    body.replaceChildren();
    steps.forEach((step, index) => {
      const item = scope.document.createElement("section");
      item.className = "reasoning-step";
      item.innerHTML = scope.sanitizeHtml(`
            <div class="reasoning-step-marker">${index === steps.length - 1 ? '<i class="fas fa-check"></i>' : ""}</div>
            <div class="reasoning-step-content">
                <h3></h3>
                <p></p>
            </div>
        `);
      item.querySelector("h3").textContent = step.title;
      item.querySelector("p").textContent = step.body;
      body.appendChild(item);
    });
    panel.classList.add("show");
  }
  function openInCanvas(content, language, title) {
    scope.document.dispatchEvent(new CustomEvent("genyxo:canvas-open", { detail: { content, language, title } }));
  }
  // Like Claude artifacts: a substantial previewable block gets a card and opens beside the chat.
  function findCanvasArtifact(markdown = "") {
    const blocks = [...markdown.matchAll(/```([\w#+.-]*)[^\n]*\n([\s\S]*?)```/g)];
    const previewable = blocks
      .map((match) => ({ language: normalizeCodeLanguage(match[1]), content: match[2].replace(/\n$/, "") }))
      .filter((block) => ["html", "svg", "jsx", "tsx", "react"].includes(block.language) && block.content.split("\n").length >= 12);
    return previewable.sort((a, b) => b.content.length - a.content.length)[0] || null;
  }
  function attachCanvasCard(botBubble, markdown, autoOpen) {
    if (!context.workspaceManaged || botBubble.querySelector(".gx-canvas-card")) return;
    const artifact = findCanvasArtifact(markdown);
    if (!artifact) return;
    const card = scope.document.createElement("button");
    card.type = "button";
    card.className = "gx-canvas-card";
    const kind = artifact.language === "html" ? "HTML page" : artifact.language === "svg" ? "SVG graphic" : "React component";
    card.innerHTML = scope.sanitizeHtml(`<span class="gx-canvas-card-icon"><i class="fas fa-code"></i></span><span><strong></strong><small></small></span><span class="gx-canvas-card-cta">Open ↗</span>`);
    card.querySelector("strong").textContent = kind;
    card.querySelector("small").textContent = `${artifact.content.split("\n").length} lines · Preview and edit in canvas`;
    scope.listen(card, "click", () => openInCanvas(artifact.content, artifact.language));
    const content = botBubble.querySelector(".message-content");
    content?.appendChild(card);
    if (autoOpen && isChatPath(scope.window.location.pathname)) openInCanvas(artifact.content, artifact.language);
  }
  // Read aloud in the chat: sentence by sentence, the one being read highlighted.
  let chatReading = null;
  function toggleReadAloud(botBubble, item) {
    if (!Speaker.supported()) {
      context.showToast?.("Read aloud is not supported in this browser.", "error");
      return;
    }
    const same = chatReading?.bubble === botBubble;
    if (chatReading) chatReading.speaker.stop();
    if (same) return;
    const root = botBubble.querySelector(".bot-message-text");
    if (!root) return;
    const language = detectLanguage(root.textContent || "");
    const reading = { bubble: botBubble, speaker: null };
    reading.speaker = new Speaker(collectSentences(root, language), language, (state) => {
      botBubble.classList.toggle("is-reading-aloud", state.playing);
      if (!state.playing && chatReading === reading) chatReading = null;
    }, DOM.chatBox);
    chatReading = reading;
    item?.classList.add("is-speaking");
    reading.speaker.play(0);
  }
  /** Reading mode: the answer full screen, large, read aloud and simplified (widgets/chat/ui/ReaderView). */
  function openReader(botBubble) {
    chatReading?.speaker.stop();
    const text = botBubble.querySelector(".bot-message-text");
    if (!text) return;
    scope.document.dispatchEvent(new CustomEvent("genyxo:reader-open", {
      detail: {
        messageId: botBubble.dataset.messageId || null,
        html: text.innerHTML,
        markdown: botBubble._botText || text.textContent || "",
        model: botBubble._messageModel || "",
        apiBase: context.API_BASE_URL,
        token: context.token || "",
      },
    }));
  }
  function describeTurnError(message = "") {
    if (/safety filter|flagged|declined/i.test(message)) return "The image models declined this request.";
    if (/daily (free )?(image )?allowance|resets at/i.test(message)) return "Free image generation is used up for today.";
    if (/429|rate.?limit|busy|overloaded/i.test(message)) return "The model is busy right now. Try again in a moment or choose another model.";
    if (/404|unavailable|not found|not supported/i.test(message)) return "This model isn't available right now. Choose another model and try again.";
    if (/401|403|auth|api key|permission/i.test(message)) return "The model provider rejected the request. Try another model.";
    if (/timeout|network|failed to fetch|connection/i.test(message)) return "The connection dropped before the answer arrived.";
    return "The model couldn't answer this message.";
  }
  /** The answer failed: React shows why, with Retry and Edit. */
  function showTurnError(botBubble, message, onRetry, onEdit) {
    const key = messageList.keyOf(botBubble);
    if (!key) return;
    failedTurns.set(key, { onRetry, onEdit });
    setAnswer(botBubble, { status: "failed", activity: null, error: { title: describeTurnError(message), detail: String(message || "") } });
  }
  function stopGeneration() {
    if (!activeSendController) return false;
    // Leaving the page keeps a reply generating on the server, so Stop has to say so.
    const target = {
      conversationId: currentChatId ? Number(currentChatId) : undefined,
      clientRequestId: pendingFirstSend?.id,
    };
    if (context.token && (target.conversationId || target.clientRequestId)) {
      scope.fetch(`${context.API_BASE_URL}/chat/workspace/stop`, {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${context.token}` },
        body: JSON.stringify(target),
      }).catch(() => {});
    }
    activeSendController.abort();
    return true;
  }
  // A reply that kept generating after the page was left: the chat shows it is
  // still coming, and loads it once the server has saved it.
  function showPendingReply() {
    const bubble = appendMessage("bot", "");
    setAnswer(bubble, { status: "pending", activity: "Still answering" });
    scrollToBottom(true);
  }
  /** The actions in an answer's "More" menu (also used by keyboard shortcuts). */
  function runAnswerAction(botBubble, action, item = null) {
    if (action === "reader") return openReader(botBubble);
    if (action === "factcheck") return startFactCheck(botBubble);
    if (action === "reasoning") return openReasoningPanel(botBubble);
    if (action === "sources") return openReasoningPanel(botBubble, true);
    const answer = botBubble._botText || botBubble.querySelector(".message-content")?.textContent || "";
    if (action === "canvas") openInCanvas(answer, "markdown");
    if (action === "listen") toggleReadAloud(botBubble, item);
    if (action === "download") {
      const url = URL.createObjectURL(new Blob([answer], { type: "text/markdown" }));
      const link = scope.document.createElement("a");
      link.href = url;
      link.download = "genyxo-answer.md";
      link.click();
      URL.revokeObjectURL(url);
    }
    if (action === "report") {
      scope.window.location.href = `mailto:info@genyxo.com?subject=${encodeURIComponent("Genyxo answer report")}&body=${encodeURIComponent(`Conversation: ${currentChatId || "new"}\nMessage: ${botBubble.dataset.messageId || "unsaved"}\n\nWhat went wrong:\n`)}`;
    }
  }
  function getModelIconSrc(value = "") {
    if (value === "auto") return "/images/auto-route.svg";
    if (value.includes("dall-e")) return "/images/dalle-text.png";
    // Each model family shows its own mark (LobeHub Icons, MIT; Leonardo from leonardo.ai).
    if (value.includes("black-forest-labs")) return "/images/flux-mark.svg";
    if (value.includes("leonardo")) return "/images/leonardo-mark.png";
    if (value.includes("mistral")) return "/images/mistral-color.svg";
    if (value.includes("minimax")) return "/images/minimax-color.svg";
    if (value.includes("stepfun")) return "/images/stepfun-color.svg";
    if (/glm|zai-org/.test(value)) return "/images/zai-mark.svg";
    if (/granite|ibm/.test(value)) return "/images/ibm-mark.svg";
    if (/lfm|liquid/.test(value)) return "/images/liquid-mark.svg";
    if (value.includes("gemma")) return "/images/gemma-color.svg";
    if (/flint|openrouter\/free/.test(value)) return "/images/model-open.svg";
    if (value.includes("qwen")) return "/images/qwen-icon.svg";
    if (value.includes("llama") || value.includes("/meta/")) return "/images/meta-icon.svg";
    if (value.includes("google/gemini") || value.includes("gemma"))
      return "/images/google-gemini.svg";
    if (value.includes("openai") || value.includes("gpt"))
      return "/images/openai-mark.svg";
    if (value.includes("anthropic") || value.includes("claude"))
      return "/images/claude-ai.svg";
    if (value.includes("nvidia/")) return "/images/nvidia-icon.svg";
    if (value.includes("kling")) return "/images/kling-video.svg";
    return "/images/logo.svg";
  }
  function getModelProviderName(value = "") {
    if (value === "auto") return "Auto";
    if (value.includes("qwen")) return "Qwen";
    if (value.includes("llama") || value.includes("/meta/")) return "Llama";
    if (value.includes("gpt-oss")) return "GPT-OSS";
    if (value.includes("google/gemini") || value.includes("gemma"))
      return "Gemini";
    if (value.includes("openai") || value.includes("gpt")) return "OpenAI";
    if (value.includes("anthropic") || value.includes("claude"))
      return "Claude";
    if (value.includes("nvidia/")) return "NVIDIA";
    if (value.includes("kling")) return "Kling";
    return "AI";
  }
  // Auto mode's pick sits above the answer; React renders it (IntelligenceHost).
  function setMessageRoute(botBubble, route) {
    if (!route?.model) return;
    botBubble._route = route;
    botBubble._messageModel = route.model;
    const slot = answerSlot(botBubble, "route");
    if (!slot) return;
    scope.document.dispatchEvent(new CustomEvent("genyxo:route-badge", {
      detail: { element: slot, route, answerWith: (model) => answerWithModel(botBubble, model) },
    }));
  }
  // Agent mode's plan sits above the answer and updates as the agent works.
  function setMessagePlan(botBubble, plan, live = false) {
    if (!Array.isArray(plan) || !plan.length) return;
    const slot = answerSlot(botBubble, "plan");
    if (!slot) return;
    scope.document.dispatchEvent(new CustomEvent("genyxo:agent-plan", { detail: { element: slot, plan, live } }));
  }
  // A second model checks the answer's facts; the card sits above the actions.
  function showFactCheck(botBubble, { result = null, run = false } = {}) {
    const slot = answerSlot(botBubble, "factCheck");
    if (!slot) return;
    scope.document.dispatchEvent(new CustomEvent("genyxo:fact-check", {
      detail: {
        element: slot,
        bubble: botBubble,
        messageId: Number(botBubble.dataset.messageId),
        answerModel: botBubble._messageModel || "",
        result,
        run,
        api: context.API_BASE_URL,
        token: () => context.token,
        onBalance: (balance) => context.updateBalanceUI?.(balance),
      },
    }));
  }
  function startFactCheck(botBubble) {
    if (!botBubble.dataset.messageId) return context.showToast("This answer is still being saved", "info");
    if (botBubble.classList.contains("streaming")) return;
    showFactCheck(botBubble, { run: true });
  }
  // A scheduled task's run shows as a quiet header with the task's name (as in
  // ChatGPT) instead of a user bubble; it opens to the instruction it ran.
  function appendTaskRun(text, messageId, key, placement) {
    let task;
    try { task = JSON.parse(text.replace(/^```genyxo-task-run\n/, "").replace(/\n```\s*$/, "")); } catch { task = null; }
    if (!task) return null;
    const row = commitRow({ kind: "legacy", key }, placement);
    row.className = "message task-run-message";
    if (messageId) row.dataset.messageId = String(messageId);
    const toggle = scope.document.createElement("button");
    toggle.type = "button";
    toggle.className = "gx-task-run";
    toggle.setAttribute("aria-expanded", "false");
    const title = scope.document.createElement("span");
    title.textContent = String(task.title || "Scheduled task");
    const chevron = scope.document.createElement("i");
    chevron.className = "fas fa-chevron-right";
    chevron.setAttribute("aria-hidden", "true");
    toggle.append(title, chevron);
    const prompt = scope.document.createElement("p");
    prompt.className = "gx-task-run-prompt";
    prompt.textContent = String(task.prompt || "");
    prompt.hidden = true;
    scope.listen(toggle, "click", () => {
      prompt.hidden = !prompt.hidden;
      toggle.setAttribute("aria-expanded", String(!prompt.hidden));
    });
    row.append(toggle, prompt);
    return row;
  }
  /**
   * Adds one message to the list and returns its element. `options.at: "top"`
   * puts it above everything loaded (older history) without scrolling;
   * `options.older` keeps the latest-answer marker where it is and
   * `options.restored` marks it as coming from history.
   */
  function appendMessage(sender, text, model = "", files = [], activity = [], sources = [], messageId = null, alternativeToMessageId = null, meta = null, options = {}) {
    const key = messageId ? `m-${messageId}` : messageList.newKey();
    const placement = placementFor(alternativeToMessageId, options);
    const modelClass = model ? `model-${model.replace("/", "-")}` : "";
    if (sender === "user" && typeof text === "string" && text.startsWith("```genyxo-task-run\n")) {
      const row = appendTaskRun(text, messageId, key, placement);
      if (row) {
        if (options.restored) row.classList.add("is-restored");
        return row;
      }
    }
    if (sender === "user") {
      // Rendered by React (ui/UserMessage.tsx); the controller keeps the
      // original files and text on the element for copy, edit and retry.
      const element = commitRow(
        {
          kind: "user",
          key,
          messageId: messageId ? String(messageId) : null,
          text: text || "",
          attachments: (files || []).map((file) => ({
            name: getAttachmentName(file),
            imageSrc: getAttachmentMime(file).startsWith("image/") ? getAttachmentImageSrc(file) : "",
            icon: getAttachmentIcon(file),
            kind: getAttachmentKind(file),
            size: getAttachmentSize(file) || "",
          })),
          modelClass,
          restored: Boolean(options.restored),
        },
        placement,
      );
      element._messageText = text || "";
      element._messageFiles = files || [];
      element._messageModel = model || "";
      element._activity = Array.isArray(activity) ? activity : [];
      element._sources = Array.isArray(sources) ? sources : [];
      if (options.at !== "top") scrollToBottom();
      return element;
    }
    // An answer: React draws its frame (ui/AssistantMessage.tsx); the
    // controller renders the markdown into its .message-content.
    const msgDiv = commitRow(
      {
        kind: "assistant",
        key,
        messageId: messageId ? String(messageId) : null,
        alternativeTo: alternativeToMessageId ? String(alternativeToMessageId) : null,
        model: model ? readableModelName(model) : "",
        modelIcon: model ? getModelIconSrc(model) : "",
        modelClass,
        restored: Boolean(options.restored),
        status: "idle",
        voice: false,
        rated: null,
        activity: null,
        slots: { route: false, plan: false, factCheck: false },
        error: null,
        reasoning: reasoningFromHistory(meta, activity),
        revision: null,
      },
      placement,
      !options.older,
    );
    msgDiv._messageText = text || "";
    msgDiv._messageFiles = files || [];
    msgDiv._messageModel = model || "";
    msgDiv._activity = Array.isArray(activity) ? activity : [];
    msgDiv._sources = Array.isArray(sources) ? sources : [];
    msgDiv._botText = text || "";
    const contentDiv = msgDiv.querySelector(":scope > .message-content");
    const textContainer = scope.document.createElement("div");
    textContainer.className = "message-text bot-message-text";
    // Attached first: rendering looks at the answer around it (earlier code versions, reasoning).
    contentDiv.appendChild(textContainer);
    renderMarkdownInto(textContainer, text || "");
    if (text) attachCanvasCard(msgDiv, text, false);
    if (meta?.route) setMessageRoute(msgDiv, meta.route);
    if (meta?.plan) setMessagePlan(msgDiv, meta.plan);
    if (meta?.factCheck) showFactCheck(msgDiv, { result: meta.factCheck });
    if (options.at !== "top") scrollToBottom();
    return msgDiv;
  }
  /* ---------- Chat history: cached, prefetched, revalidated ---------- */
  // Opened and hovered chats are kept for a while, so switching back and forth
  // shows them at once; every open still checks the server for newer messages.
  // Kept on the function itself so code that runs before this line can use them.
  function historyStore() {
    historyStore.state ||= { cache: new Map(), requests: new Map(), more: new Map() };
    return historyStore.state;
  }
  function fetchHistory(id) {
    const { cache: historyCache, requests: historyRequests } = historyStore();
    const HISTORY_CACHE_SIZE = 30;
    const key = String(id);
    if (historyRequests.has(key)) return historyRequests.get(key);
    const request = scope
      .fetch(`${context.API_BASE_URL}/chat/history/${id}?limit=${HISTORY_PAGE}`, { headers: { Authorization: `Bearer ${context.token}` } })
      .then((res) => {
        if (!res.ok) return Promise.reject(new Error(`History ${res.status}`));
        historyStore().more.set(key, hasOlderPage(res));
        return res.json();
      })
      .then((messages) => {
        const list = Array.isArray(messages) ? messages : [];
        historyCache.delete(key);
        historyCache.set(key, list);
        while (historyCache.size > HISTORY_CACHE_SIZE) historyCache.delete(historyCache.keys().next().value);
        return list;
      })
      .finally(() => historyRequests.delete(key));
    historyRequests.set(key, request);
    return request;
  }
  /** Whether the server has messages above this page (X-Has-More). */
  function hasOlderPage(response, list) {
    const header = response.headers.get("X-Has-More");
    if (header === "1" || header === "0") return header === "1";
    return Array.isArray(list) ? list.length >= HISTORY_PAGE : null;
  }
  const historySignature = (messages) => messages.map((msg) => `${msg.id}:${String(msg.content || "").length}`).join(",");
  /** Chats in the sidebar's order, latest activity first. */
  function orderedChats() {
    return conversations
      .filter((chat) => !chat.archivedAt)
      .slice()
      .sort((a, b) => new Date(b.lastActivityAt || b.updatedAt || b.createdAt).getTime() - new Date(a.lastActivityAt || a.updatedAt || a.createdAt).getTime() || b.id - a.id);
  }
  /** Loads the chats next to this one, ready for Alt+↑/↓. */
  function prefetchNeighbours(id) {
    const list = orderedChats();
    const at = list.findIndex((chat) => String(chat.id) === String(id));
    if (at < 0) return;
    [list[at - 1], list[at + 1]].forEach((chat) => {
      if (chat && !historyStore().cache.has(String(chat.id))) void fetchHistory(chat.id).catch(() => {});
    });
  }
  // A chat that just got a new answer is reloaded next time, not shown from memory.
  scope.listen(scope.document, "genyxo:answer-done", () => { if (currentChatId) historyStore().cache.delete(String(currentChatId)); });
  scope.listen(scope.document, "genyxo:generation-finished", (event) => { if (event.detail?.id) historyStore().cache.delete(String(event.detail.id)); });
  scope.listen(scope.document, "genyxo:prefetch-chat", (event) => {
    const ids = Array.isArray(event.detail?.ids) ? event.detail.ids.slice(0, 4) : [];
    ids.forEach((id) => { if (context.token && !historyStore().cache.has(String(id))) void fetchHistory(id).catch(() => {}); });
  });

  /* ---------- Cinematic chat transitions ---------- */
  function reducedMotion() {
    const setting = scope.document.documentElement.dataset.gxMotion;
    return setting === "on" || (setting !== "off" && scope.window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  /**
   * Swaps what the chat shows inside one transition. "next" and "prev" travel
   * through the list in depth (Alt+↓/↑), "open" dollies into a chosen chat and
   * "new" settles back to the welcome screen. View Transitions morph the two
   * states; elsewhere the new content plays the same entrance on its own.
   */
  async function transitionChat(kind, update) {
    await messageList.committable();
    const root = scope.document.documentElement;
    if (reducedMotion() || scope.document.hidden) {
      update();
      return Promise.resolve();
    }
    if (typeof scope.document.startViewTransition === "function") {
      root.dataset.gxChatNav = kind;
      const transition = scope.document.startViewTransition(() => {
        update();
        DOM.chatBox?.classList.remove("gx-chat-pending");
      });
      return transition.finished.catch(() => {}).finally(() => {
        if (root.dataset.gxChatNav === kind) delete root.dataset.gxChatNav;
      });
    }
    update();
    DOM.chatBox?.classList.remove("gx-chat-pending");
    const target = DOM.chatBox && !DOM.chatBox.classList.contains("hidden") ? DOM.chatBox : DOM.welcomeScreen;
    const from = { next: "translate3d(0, 7%, 0) scale(.965) rotateX(-9deg)", prev: "translate3d(0, -7%, 0) scale(.965) rotateX(9deg)", open: "scale(1.035)", new: "translate3d(0, 4%, 0) scale(.97)" }[kind];
    target?.animate(
      [{ opacity: 0, filter: "blur(10px)", transform: `perspective(1400px) ${from}` }, { opacity: 1, filter: "blur(0)", transform: "none" }],
      { duration: 560, easing: "cubic-bezier(.16, 1, .3, 1)" },
    );
    return Promise.resolve();
  }
  /** How the next chat change should move: set by shortcuts, read once. */
  function takeChatNav(fallback) {
    const root = scope.document.documentElement;
    const kind = root.dataset.gxNavIntent || fallback;
    delete root.dataset.gxNavIntent;
    return kind;
  }

  /* ---------- Long chats: first paint at once, the rest in slices ---------- */
  const historyView = { revision: 0, chatId: null, queue: [], oldestId: null, hasMore: false, loading: false, sentinel: null, observer: null, pinned: false };
  /** Older messages are wanted once the top of the history is within this distance. */
  const OLDER_MARGIN_PX = 1600;
  function nearHistoryTop() {
    const sentinel = historyView.sentinel;
    if (!sentinel?.isConnected) return false;
    return sentinel.getBoundingClientRect().bottom > chatBox.getBoundingClientRect().top - OLDER_MARGIN_PX;
  }
  // A freshly opened chat stays on its latest message while the rest of the
  // history is built above it, until the reader scrolls on their own.
  const unpinHistory = () => { historyView.pinned = false; };
  ["wheel", "touchstart", "pointerdown", "keydown"].forEach((type) => scope.listen(chatBox, type, unpinHistory, { passive: true }));
  function keepPinnedToBottom() {
    if (historyView.pinned) chatBox.scrollTo({ top: chatBox.scrollHeight, behavior: "instant" });
  }
  function resetHistoryView() {
    historyView.revision++;
    historyView.queue = [];
    historyView.hasMore = false;
    historyView.loading = false;
  }
  function renderStoredMessage(msg, options) {
    return appendMessage(msg.sender, msg.content, msg.model, msg.files || [], msg.activity, msg.sources, msg.id, msg.alternativeToMessageId, msg.meta, options);
  }
  /** The top of the loaded history (rendered by MessageList); seeing it asks for older messages. */
  function historySentinel() {
    if (!historyView.sentinel) {
      const sentinel = chatBox.querySelector(":scope > .gx-history-more");
      if (!sentinel) return null;
      historyView.sentinel = sentinel;
      historyView.observer = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) void loadOlderHistory(historyView.revision);
        },
        // Start well before the reader reaches the top, so scrolling never waits.
        { root: chatBox, rootMargin: `${OLDER_MARGIN_PX}px 0px 0px 0px` },
      );
      historyView.observer.observe(sentinel);
    }
    return historyView.sentinel;
  }
  function setHistoryLoading(loading) {
    historyView.loading = loading;
    messageList.setHistory(loading ? "loading" : historyView.hasMore || historyView.queue.length ? "more" : "start");
  }
  /** Builds the queued older messages above the chat, a slice at a time. */
  async function drainOlderHistory(revision) {
    while (historyView.queue.length) {
      await yieldToMain();
      await messageList.committable();
      if (revision !== historyView.revision) return;
      // Build from the newest queued message upwards, each one above the
      // last, until the frame budget is spent; then hand the frame back.
      const started = performance.now();
      keepingView(chatBox, () => {
        for (let built = 0; historyView.queue.length && built < SLICE && performance.now() - started < FRAME_BUDGET_MS; built++)
          renderStoredMessage(historyView.queue.pop(), { at: "top", older: true, restored: true });
      });
      keepPinnedToBottom();
    }
    if (revision !== historyView.revision) return;
    setHistoryLoading(false);
    // Messages near the end settle their real height on the next frame.
    scope.requestAnimationFrame(keepPinnedToBottom);
    if (nearHistoryTop()) void loadOlderHistory(revision);
  }
  /** Fetches the page above the oldest loaded message. */
  async function loadOlderHistory(revision) {
    if (revision !== historyView.revision || historyView.loading || historyView.queue.length || !historyView.hasMore || !historyView.oldestId) return;
    // Only the reader scrolling up asks for older pages; a chat sitting on its
    // latest message never pulls the whole history in.
    if (historyView.pinned || !nearHistoryTop()) return;
    const chatId = historyView.chatId;
    setHistoryLoading(true);
    try {
      const response = await scope.fetch(`${context.API_BASE_URL}/chat/history/${chatId}?before=${historyView.oldestId}&limit=${HISTORY_PAGE}`, { headers: { Authorization: `Bearer ${context.token}` } });
      if (!response.ok) throw new Error(`History ${response.status}`);
      const page = await response.json();
      if (revision !== historyView.revision) return;
      const list = Array.isArray(page) ? page : [];
      historyView.hasMore = hasOlderPage(response, list);
      if (list.length) historyView.oldestId = list[0].id;
      historyView.queue = displayOrder(list);
      await drainOlderHistory(revision);
    } catch (error) {
      console.error("Failed to load earlier messages:", error);
      if (revision === historyView.revision) setHistoryLoading(false);
    }
  }
  function renderHistory(id, messages) {
    resetHistoryView();
    const revision = historyView.revision;
    const list = Array.isArray(messages) ? messages : [];
    clearRows();
    historyView.chatId = id;
    historyView.hasMore = historyStore().more.get(String(id)) ?? list.length >= HISTORY_PAGE;
    historyView.oldestId = list[0]?.id ?? null;
    toggleChatView(true);
    const ordered = displayOrder(list);
    const recent = ordered.slice(-FIRST_PAINT);
    historyView.queue = ordered.slice(0, ordered.length - recent.length);
    historySentinel();
    setHistoryLoading(false);
    recent.forEach((msg) => renderStoredMessage(msg, { restored: true }));
    if (scope.window.genyxoGenerating?.has(Number(id)) && !activeSendController) showPendingReply();
    const lastMessage = list[list.length - 1];
    setNextSuggestions(lastMessage?.sender === "bot" ? lastMessage.meta?.next : []);
    historyView.pinned = true;
    keepPinnedToBottom();
    scrollToBottom(true);
    if (historyView.queue.length) void drainOlderHistory(revision);
  }

  async function selectChat(id) {
    if (!id || id === "null") {
      startNewChat();
      return;
    }
    if (currentChatId === id) return;
    const kind = takeChatNav("open");
    activePresetId = undefined;
    pendingFirstSend = null;
    chatViewRevision++;
    const revision = chatViewRevision;
    activeSendController?.abort();
    activeSendController = null;
    userInput.disabled = false;
    sendBtn.disabled = false;
    currentChatId = id;
    setActiveProject(conversations.find((item) => String(item.id) === String(id))?.projectId || null);
    renderHistoryList();
    updateUrl(id);
    const cached = historyStore().cache.get(String(id));
    try {
      if (cached) {
        // Instant: show what we have, then quietly bring in anything newer.
        await transitionChat(kind, () => renderHistory(id, cached));
        const fresh = await fetchHistory(id);
        if (revision === chatViewRevision && historySignature(fresh) !== historySignature(cached) && !activeSendController) {
          await messageList.committable();
          if (revision === chatViewRevision && !activeSendController) renderHistory(id, fresh);
        }
      } else {
        // While it loads, the current chat recedes a little instead of freezing.
        if (DOM.chatBox && !DOM.chatBox.classList.contains("hidden") && !reducedMotion()) DOM.chatBox.classList.add("gx-chat-pending");
        const messages = await fetchHistory(id);
        if (revision !== chatViewRevision) return;
        await transitionChat(kind, () => renderHistory(id, messages));
      }
      prefetchNeighbours(id);
    } catch (e) {
      DOM.chatBox?.classList.remove("gx-chat-pending");
      console.error("Failed to load chat history:", e);
    }
  }
  async function loadConversations() {
    try {
      if (context.workspaceManaged) {
        const snapshot = await scope.fetch(`${context.API_BASE_URL}/chat/workspace`, { headers: { Authorization: `Bearer ${context.token}` } });
        if (!snapshot.ok) throw new Error("Unable to load workspace");
        const data = await snapshot.json();
        conversations = Array.isArray(data.conversations) ? data.conversations : [];
        rememberChatKeys(conversations);
        projects = Array.isArray(data.projects) ? data.projects : [];
        setActiveProject(activeProjectId);
        publishWorkspaceState();
        return;
      }
      const res = await scope.fetch(
        `${context.API_BASE_URL}/chat/conversations`,
        {
          headers: {
            Authorization: `Bearer ${context.token}`,
          },
        },
      );
      if (res.ok) {
        conversations = await res.json();
        renderHistoryList();
        await loadProjects();
      }
    } catch (e) {
      console.error(e);
    }
  }
  async function workspaceRequest(path, options = {}) {
    if (!context.token) throw new Error("Sign in to use your workspace");
    const response = await scope.fetch(`${context.API_BASE_URL}/chat/${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${context.token}`, ...(options.body ? { "Content-Type": "application/json" } : {}) },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(Array.isArray(data.message) ? data.message.join(". ") : data.message || "Request failed");
    return data;
  }
  function showWorkspaceDialog(title, content) {
    const dialog = scope.document.createElement("dialog");
    dialog.className = "workspace-dialog";
    const header = scope.document.createElement("header");
    const heading = scope.document.createElement("h2");
    heading.textContent = title;
    const close = scope.document.createElement("button");
    close.type = "button";
    close.className = "workspace-dialog-close";
    close.setAttribute("aria-label", "Close dialog");
    close.textContent = "×";
    header.append(heading, close);
    dialog.append(header, content);
    scope.document.body.appendChild(dialog);
    const dismiss = () => { dialog.close(); dialog.remove(); };
    close.addEventListener("click", dismiss);
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); dismiss(); });
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dismiss(); });
    dialog.showModal();
    scope.cleanup(() => dialog.remove());
    return { dialog, dismiss };
  }
  function variantGroup(botBubble) {
    const originalId = botBubble.dataset.alternativeTo || botBubble.dataset.messageId;
    return Array.from(chatBox.querySelectorAll(".bot-message")).filter((item) =>
      item.dataset.messageId === originalId || item.dataset.alternativeTo === originalId,
    );
  }
  function showComparison(botBubble) {
    const group = variantGroup(botBubble);
    if (group.length < 2) return;
    const content = scope.document.createElement("div");
    content.className = "answer-comparison";
    const cards = [0, 1].map((index) => {
      const card = scope.document.createElement("section");
      card.className = "comparison-card";
      const select = scope.document.createElement("select");
      select.setAttribute("aria-label", index ? "Right answer" : "Left answer");
      group.forEach((item, optionIndex) => {
        const option = scope.document.createElement("option");
        option.value = String(optionIndex);
        const modelName = Array.from(modelSelect.options).find((model) => model.value === item._messageModel)?.textContent || item._messageModel || "AI";
        option.textContent = `${optionIndex ? "Alternative" : "Original"} · ${modelName}`;
        select.appendChild(option);
      });
      select.value = String(index);
      const body = scope.document.createElement("div");
      body.className = "comparison-body";
      const render = () => renderMarkdownInto(body, group[Number(select.value)]._botText || "");
      select.addEventListener("change", render);
      render();
      card.append(select, body);
      return card;
    });
    content.append(...cards);
    showWorkspaceDialog("Compare answers", content);
  }
  function openAlternativePicker(botBubble) {
    const originalId = botBubble.dataset.alternativeTo || botBubble.dataset.messageId;
    if (!originalId) return context.showToast("This answer is still being saved", "info");
    const originalBubble = variantGroup(botBubble).find((item) => item.dataset.messageId === originalId) || botBubble;
    const content = scope.document.createElement("div");
    content.className = "alternative-form";
    const intro = scope.document.createElement("p");
    intro.textContent = "Ask another model the same question. Both answers will stay in this chat.";
    const select = scope.document.createElement("select");
    select.setAttribute("aria-label", "Choose another model");
    Array.from(modelSelect.options).filter((option) =>
      option.value !== originalBubble._messageModel &&
      !/^auto$|dall-e|kling|embedding|robotics|audio|live-translate/.test(option.value),
    ).forEach((option) => {
      const item = scope.document.createElement("option");
      item.value = option.value;
      item.textContent = option.textContent;
      select.appendChild(item);
    });
    const submit = scope.document.createElement("button");
    submit.className = "workspace-primary-btn";
    submit.textContent = "Generate alternative";
    content.append(intro, select, submit);
    const { dismiss } = showWorkspaceDialog("Answer with another model", content);
    submit.addEventListener("click", async () => {
      submit.disabled = true;
      submit.textContent = "Generating…";
      try {
        await answerWithModel(botBubble, select.value);
        dismiss();
      } catch (error) {
        context.showToast(error.message, "error");
        submit.disabled = false;
        submit.textContent = "Generate alternative";
      }
    });
  }
  // The same question answered by another model, kept as a variant of the answer.
  async function answerWithModel(botBubble, model) {
    const originalId = botBubble.dataset.alternativeTo || botBubble.dataset.messageId;
    if (!originalId) throw new Error("This answer is still being saved");
    const result = await workspaceRequest("alternative", { method: "POST", body: JSON.stringify({ messageId: Number(originalId), model }) });
    appendMessage("bot", result.content, result.model, [], result.activity, result.sources, result.id, result.alternativeToMessageId);
    return result;
  }
  async function saveAnswerToLibrary(botBubble) {
    if (!botBubble.dataset.messageId) return context.showToast("Wait until this answer is saved", "info");
    try {
      await workspaceRequest("library", { method: "POST", body: JSON.stringify({
        name: `Answer · ${new Date().toLocaleDateString("en-US")}.md`,
        type: "document", content: botBubble._botText || "", sourceMessageId: Number(botBubble.dataset.messageId),
      }) });
      context.showToast("Saved to Library", "success");
    } catch (error) { context.showToast(error.message, "error"); }
  }
  function setActiveProject(id) {
    activeProjectId = id ? Number(id) : null;
    const project = projects.find((item) => item.id === activeProjectId);
    const badge = scope.document.getElementById("activeProjectBtn");
    if (badge) {
      // The workspace sidebar already marks the chat's project, as in ChatGPT.
      badge.hidden = context.workspaceManaged || !project;
      badge.textContent = project ? `⌁ ${project.name}` : "";
      badge.title = project ? `Project: ${project.name}` : "";
    }
    renderProjectSidebar();
  }
  function renderProjectSidebar() {
    if (context.workspaceManaged) return;
    const list = scope.document.getElementById("projectSidebarList");
    if (!list) return;
    list.replaceChildren();
    if (!projects.length) {
      const empty = scope.document.createElement("button");
      empty.type = "button";
      empty.className = "project-sidebar-empty";
      empty.textContent = "Create your first project";
      empty.addEventListener("click", () => openProjectsPanel());
      list.appendChild(empty);
    }
    projects.forEach((project) => {
      const row = scope.document.createElement("div");
      row.className = "project-sidebar-row";
      const button = scope.document.createElement("button");
      button.type = "button";
      button.className = "project-sidebar-item";
      button.classList.toggle("is-active", project.id === activeProjectId);
      button.innerHTML = scope.sanitizeHtml('<i class="far fa-folder" aria-hidden="true"></i><span></span>');
      button.querySelector("span").textContent = project.name;
      button.addEventListener("click", () => {
        startNewChat();
        setActiveProject(project.id);
        userInput?.focus();
      });
      const more = scope.document.createElement("button");
      more.type = "button";
      more.className = "project-sidebar-more";
      more.setAttribute("aria-label", `Manage ${project.name}`);
      more.innerHTML = scope.sanitizeHtml('<i class="fas fa-ellipsis-h" aria-hidden="true"></i>');
      more.addEventListener("click", () => openProjectsPanel({ focusProjectId: project.id }));
      row.append(button, more);
      list.appendChild(row);
      const chats = conversations.filter((chat) => Number(chat.projectId) === Number(project.id));
      if (chats.length) {
        const chatList = scope.document.createElement("div");
        chatList.className = "project-sidebar-chats";
        chatList.setAttribute("aria-label", `${project.name} chats`);
        chats.slice(0, 8).forEach((chat) => {
          const chatButton = scope.document.createElement("button");
          chatButton.type = "button";
          chatButton.className = "project-sidebar-chat";
          chatButton.classList.toggle("is-active", String(chat.id) === String(currentChatId));
          chatButton.textContent = chat.title || "New chat";
          chatButton.title = chat.title || "New chat";
          chatButton.addEventListener("click", () => selectChat(chat.id));
          chatList.appendChild(chatButton);
        });
        list.appendChild(chatList);
      }
    });
  }
  async function loadProjects() {
    if (!context.token) return;
    try {
      projects = await workspaceRequest("projects");
      renderProjectSidebar();
      if (activeProjectId) setActiveProject(activeProjectId);
    } catch (error) { console.error("Could not load projects", error); }
  }
  function projectEditor(project, onSaved) {
    const form = scope.document.createElement("form");
    form.className = "project-editor";
    form.innerHTML = `
      <label>Project name<input name="name" required maxlength="100" placeholder="e.g. Research workspace"></label>
      <label>Project instructions<textarea name="instructions" maxlength="8000" rows="5" placeholder="Tell models how to work in this project"></textarea></label>
      <label>Shared files <span class="field-note">Adding files here replaces the current set · PDF, DOCX or text · up to 5</span><input name="files" type="file" multiple accept=".pdf,.docx,.txt,.md,.csv,.json,.html,.js,.ts,.py,.xml,.yaml,.yml"></label>
      <div class="existing-project-files"></div>
      <button type="button" class="workspace-subtle-btn" data-clear-files hidden>Remove shared files</button>
      <button type="submit" class="workspace-primary-btn">Save project</button>
    `;
    const nameInput = form.querySelector('input[name="name"]');
    const instructionsInput = form.querySelector('textarea[name="instructions"]');
    const filesInput = form.querySelector('input[name="files"]');
    nameInput.value = project?.name || "";
    instructionsInput.value = project?.instructions || "";
    const fileNames = (project?.files || []).map((file) => file.name);
    const fileLabel = form.querySelector(".existing-project-files");
    fileLabel.textContent = fileNames.length ? `Shared now: ${fileNames.join(", ")}` : "No shared files yet";
    const clear = form.querySelector("[data-clear-files]");
    clear.hidden = !fileNames.length;
    let clearFiles = false;
    clear.addEventListener("click", () => {
      clearFiles = true;
      fileLabel.textContent = "Shared files will be removed";
      clear.hidden = true;
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      submit.textContent = "Saving…";
      try {
        const body = { name: nameInput.value.trim(), instructions: instructionsInput.value.trim() };
        const files = Array.from(filesInput.files || []);
        if (files.length) body.files = await Promise.all(files.map(buildAttachmentPayload));
        else if (clearFiles) body.files = [];
        await workspaceRequest(project ? `projects/${project.id}` : "projects", {
          method: project ? "PATCH" : "POST", body: JSON.stringify(body),
        });
        await loadProjects();
        onSaved();
      } catch (error) {
        context.showToast(error.message, "error");
        submit.disabled = false;
        submit.textContent = "Save project";
      }
    });
    return form;
  }
  async function openProjectsPanel({ focusProjectId } = {}) {
    if (!context.token) return context.showToast("Sign in to use Projects", "info");
    await loadProjects();
    const content = scope.document.createElement("div");
    content.className = "workspace-panel-content";
    const { dismiss } = showWorkspaceDialog("Projects", content);
    const render = () => {
      content.replaceChildren();
      const intro = scope.document.createElement("p");
      intro.className = "workspace-intro";
      intro.textContent = "Keep chats, shared documents and model instructions together.";
      const create = scope.document.createElement("button");
      create.className = "workspace-primary-btn";
      create.textContent = "+ New project";
      create.addEventListener("click", () => content.replaceChildren(projectEditor(null, render)));
      content.append(intro, create);
      projects.forEach((project) => {
        const row = scope.document.createElement("article");
        row.className = "workspace-project-card";
        if (focusProjectId === project.id) row.classList.add("is-highlighted");
        const detail = scope.document.createElement("div");
        const name = scope.document.createElement("h3");
        name.textContent = project.name;
        const info = scope.document.createElement("p");
        info.textContent = `${project.files?.length || 0} shared files · ${conversations.filter((chat) => chat.projectId === project.id).length} chats`;
        detail.append(name, info);
        const actions = scope.document.createElement("div");
        actions.className = "workspace-row-actions";
        const open = scope.document.createElement("button");
        open.textContent = "New chat";
        open.addEventListener("click", () => { startNewChat(); setActiveProject(project.id); dismiss(); userInput.focus(); });
        const edit = scope.document.createElement("button");
        edit.textContent = "Edit";
        edit.addEventListener("click", () => content.replaceChildren(projectEditor(project, render)));
        const remove = scope.document.createElement("button");
        remove.textContent = "Delete";
        remove.addEventListener("click", async () => {
          if (remove.dataset.confirm !== "true") {
            remove.dataset.confirm = "true";
            remove.textContent = "Confirm delete";
            return;
          }
          try { await workspaceRequest(`projects/${project.id}`, { method: "DELETE" }); await loadProjects(); render(); }
          catch (error) { context.showToast(error.message, "error"); }
        });
        actions.append(open, edit, remove);
        if (currentChatId && activeProjectId !== project.id) {
          const move = scope.document.createElement("button");
          move.textContent = "Move current chat";
          move.addEventListener("click", async () => {
            try {
              await workspaceRequest(`conversations/${currentChatId}/project`, { method: "PATCH", body: JSON.stringify({ projectId: project.id }) });
              const chat = conversations.find((item) => String(item.id) === String(currentChatId));
              if (chat) chat.projectId = project.id;
              setActiveProject(project.id);
              renderHistoryList();
              dismiss();
            } catch (error) { context.showToast(error.message, "error"); }
          });
          actions.prepend(move);
        }
        row.append(detail, actions);
        content.appendChild(row);
      });
    };
    render();
    if (focusProjectId) content.querySelector(".workspace-project-card.is-highlighted")?.scrollIntoView({ block: "nearest" });
  }
  async function openLibraryPanel() {
    if (!context.token) return context.showToast("Sign in to use Library", "info");
    const content = scope.document.createElement("div");
    content.className = "workspace-panel-content";
    showWorkspaceDialog("Library", content);
    const render = async () => {
      content.textContent = "Loading your library…";
      try {
        const items = await workspaceRequest("library");
        content.replaceChildren();
        const intro = scope.document.createElement("p");
        intro.className = "workspace-intro";
        intro.textContent = "Your generated images, videos and saved answers in one place.";
        content.appendChild(intro);
        if (!items.length) {
          const empty = scope.document.createElement("p");
          empty.className = "workspace-empty";
          empty.textContent = "Nothing saved yet. Generate an image or save an answer to start your library.";
          content.appendChild(empty);
        }
        const grid = scope.document.createElement("div");
        grid.className = "library-grid";
        items.forEach((item) => {
          const card = scope.document.createElement("article");
          card.className = "library-card";
          const media = scope.document.createElement("div");
          media.className = "library-media";
          if (item.type === "image" && /^https?:\/\//i.test(item.url || "")) {
            const img = scope.document.createElement("img");
            img.src = item.url;
            img.alt = item.name;
            media.appendChild(img);
          } else {
            const icon = scope.document.createElement("i");
            icon.className = item.type === "video" ? "fas fa-play" : "far fa-file-lines";
            media.appendChild(icon);
          }
          const name = scope.document.createElement("h3");
          name.textContent = item.name;
          const actions = scope.document.createElement("div");
          actions.className = "workspace-row-actions";
          const open = scope.document.createElement("button");
          open.textContent = item.type === "document" ? "Open" : "View";
          open.addEventListener("click", async () => {
            if (item.type !== "document") {
              if (/^https?:\/\//i.test(item.url || "")) scope.window.open(item.url, "_blank", "noopener,noreferrer");
              return;
            }
            try {
              const documentItem = await workspaceRequest(`library/document/${item.id}`);
              const file = new Blob([documentItem.content || ""], { type: "text/markdown;charset=utf-8" });
              const link = scope.document.createElement("a");
              link.href = URL.createObjectURL(file);
              link.download = item.name.endsWith(".md") ? item.name : `${item.name}.md`;
              link.click();
              scope.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
            } catch (error) { context.showToast(error.message, "error"); }
          });
          const remove = scope.document.createElement("button");
          remove.textContent = "Remove";
          remove.addEventListener("click", async () => {
            try { await workspaceRequest(`library/${item.id}`, { method: "DELETE" }); await render(); }
            catch (error) { context.showToast(error.message, "error"); }
          });
          actions.append(open, remove);
          card.append(media, name, actions);
          grid.appendChild(card);
        });
        content.appendChild(grid);
      } catch (error) { content.textContent = error.message; }
    };
    await render();
  }
  const legacyProjectsBtn = scope.document.getElementById("projectsBtn");
  if (legacyProjectsBtn) scope.listen(legacyProjectsBtn, "click", openProjectsPanel);
  const legacyProjectToggle = scope.document.getElementById("projectToggleBtn");
  if (legacyProjectToggle) scope.listen(legacyProjectToggle, "click", (event) => {
    const button = event.currentTarget;
    const expanded = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(expanded));
    scope.document.getElementById("projectSidebarList").hidden = !expanded;
  });
  const legacyLibraryBtn = scope.document.getElementById("libraryBtn");
  if (legacyLibraryBtn) scope.listen(legacyLibraryBtn, "click", openLibraryPanel);
  scope.listen(scope.document.getElementById("activeProjectBtn"), "click", () => {
    if (context.workspaceManaged && activeProjectId) scope.document.dispatchEvent(new CustomEvent("genyxo:workspace-project", { detail: { id: activeProjectId } }));
    else openProjectsPanel();
  });
  const composerTextWrapper = userInput?.closest(".textarea-wrapper");
  const composerScrollTrack = composerTextWrapper?.querySelector(".composer-scrollbar");
  const composerScrollThumb = composerTextWrapper?.querySelector(".composer-scrollbar-thumb");
  function updateComposerScrollbar() {
    if (!userInput || !composerTextWrapper || !composerScrollThumb) return;
    const viewport = userInput.clientHeight;
    const content = userInput.scrollHeight;
    const overflowing = content > viewport + 1;
    composerTextWrapper.classList.toggle("is-scrollable", overflowing);
    if (!overflowing) return;
    const trackHeight = composerScrollTrack.clientHeight;
    const thumbHeight = Math.max(24, Math.min(trackHeight, trackHeight * viewport / content));
    const travel = Math.max(0, trackHeight - thumbHeight);
    const scrollRange = Math.max(1, content - viewport);
    composerScrollThumb.style.height = `${thumbHeight}px`;
    composerScrollThumb.style.transform = `translateY(${travel * userInput.scrollTop / scrollRange}px)`;
  }
  let scrollbarDragOffset = null;
  function scrollComposerToPointer(event) {
    const track = composerScrollTrack.getBoundingClientRect();
    const thumbHeight = composerScrollThumb.getBoundingClientRect().height;
    const travel = Math.max(0, track.height - thumbHeight);
    if (!travel) return;
    const thumbTop = Math.max(0, Math.min(travel, event.clientY - track.top - scrollbarDragOffset));
    userInput.scrollTop = thumbTop / travel * (userInput.scrollHeight - userInput.clientHeight);
    updateComposerScrollbar();
  }
  if (composerScrollTrack && composerScrollThumb) {
    scope.listen(composerScrollTrack, "pointerdown", (event) => {
      if (!composerTextWrapper.classList.contains("is-scrollable")) return;
      event.preventDefault();
      const thumb = composerScrollThumb.getBoundingClientRect();
      scrollbarDragOffset = event.target === composerScrollThumb
        ? event.clientY - thumb.top
        : thumb.height / 2;
      composerScrollTrack.setPointerCapture(event.pointerId);
      scrollComposerToPointer(event);
    });
    scope.listen(composerScrollTrack, "pointermove", (event) => {
      if (scrollbarDragOffset !== null) scrollComposerToPointer(event);
    });
    const stopScrollbarDrag = () => { scrollbarDragOffset = null; };
    scope.listen(composerScrollTrack, "pointerup", stopScrollbarDrag);
    scope.listen(composerScrollTrack, "pointercancel", stopScrollbarDrag);
    scope.listen(composerScrollTrack, "lostpointercapture", stopScrollbarDrag);
  }
  function adjustHeight() {
    // Expanded (the composer's Expand button) takes the free height the composer measured.
    const expanded = DOM.chatForm?.classList.contains("is-expanded");
    const fitted = parseFloat(DOM.chatForm?.style.getPropertyValue("--gx-expanded-h") || "");
    const max = expanded ? Math.max(144, fitted || Math.round(scope.window.innerHeight * 0.5)) : 144;
    const previous = userInput.style.height;
    userInput.style.height = "auto";
    const next = (expanded ? max : Math.min(userInput.scrollHeight, max)) + "px";
    // Start from the old height so the CSS height transition animates growth.
    userInput.style.height = previous;
    void userInput.offsetHeight;
    userInput.style.height = next;
    updateComposerScrollbar();
    updateComposerState();
  }
  function updateComposerState() {
    const hasContent = Boolean(userInput?.value.trim()) ||
      Boolean(scope.window.attachedFiles?.length);
    DOM.chatForm?.classList.toggle("has-content", hasContent);
    sendBtn?.setAttribute("aria-hidden", String(!hasContent));
  }
  function useSuggestion(text) {
    if (userInput) {
      userInput.value = text;
      userInput.focus();
      adjustHeight();
    }
  }
  async function regenerateBotMessage(botBubble) {
    const previousUser = getPreviousUserMessage(botBubble);
    if (!previousUser || !context.token || sendBtn.disabled) return;
    const text = previousUser._messageText || "";
    const files = previousUser._messageFiles || [];
    const selectedModel = modelSelect
      ? modelSelect.value
      : "google/gemini-2.5-flash";
    const contentDiv = botBubble.querySelector(".message-content");
    if (!contentDiv) return;
    sendBtn.disabled = true;
    userInput.disabled = true;
    setAnswer(botBubble, { status: "streaming", error: null });
    messageList.setLatest(messageList.keyOf(botBubble));
    botBubble._activity = [];
    botBubble._reasoning = null;
    botBubble._sources = [];
    contentDiv.innerHTML = scope.sanitizeHtml(
      '<div class="chat-loader" aria-label="AI is thinking"></div>',
    );
    let fullContent = "";
    const streamingRenderer = createStreamingMarkdownRenderer(
      contentDiv,
      scrollToBottom,
    );
    const controller = new AbortController();
    activeSendController = controller;
    DOM.chatForm?.classList.add("is-generating");
    try {
      const base64Files = [];
      for (const file of files) {
        base64Files.push(await buildAttachmentPayload(file));
      }
      const payload = {
        message: text,
        model: selectedModel,
        files: base64Files,
      };
      if (selectedModel === "auto") {
        try {
          const preference = scope.window.localStorage.getItem("genyxo:auto-preference");
          if (/^(economy|balanced|quality)$/.test(preference || "")) payload.routePreference = preference;
        } catch { /* Storage can be blocked; Auto then stays balanced. */ }
      }
      if (currentChatId) payload.conversationId = currentChatId;
      const response = await scope.fetch(
        `${context.API_BASE_URL}/chat/stream`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${context.token}`,
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        if (response.status === 409 && errData.conversationId) {
          await selectChat(errData.conversationId);
          scope.document.dispatchEvent(new CustomEvent("genyxo:workspace-refresh"));
        }
        throw new Error(errData.message || `Server error: ${response.status}`);
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let leftover = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk =
          leftover +
          decoder.decode(value, {
            stream: true,
          });
        const lines = chunk.split("\n");
        leftover = lines.pop();
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const jsonStr = line.replace("data: ", "").trim();
          if (!jsonStr || jsonStr === "[DONE]") continue;
          const data = JSON.parse(jsonStr);
          if (data.error) throw new Error(data.error);
          if (data.status === "route" && data.route) {
            setMessageRoute(botBubble, data.route);
            continue;
          }
          recordResponseActivity(botBubble, data);
          if (data.token) {
            fullContent += data.token;
            scope.document.dispatchEvent(new CustomEvent("genyxo:answer-token", { detail: { token: data.token } }));
            botBubble._botText = fullContent;
            streamingRenderer.update(fullContent);
          }
          if (data.status === "done" && data.creditBalance !== undefined) {
            context.updateBalanceUI(data.creditBalance);
          }
        }
      }
      if (fullContent.trim()) streamingRenderer.flush(fullContent);
    } catch (err) {
      if (err.name !== "AbortError") {
        context.showToast(err.message, "error");
        contentDiv.textContent = `Error: ${err.message}`;
        contentDiv.style.color = "var(--error-red)";
      }
    } finally {
      if (fullContent.trim()) streamingRenderer.flush(fullContent);
      else if (controller.signal.aborted && botBubble.isConnected) {
        contentDiv.innerHTML = scope.sanitizeHtml('<div class="message-text bot-message-text gx-stopped">Response stopped.</div>');
      }
      if (messageList.assistant(messageList.keyOf(botBubble))?.status === "streaming") setAnswer(botBubble, { status: "idle" });
      if (activeSendController === controller) activeSendController = null;
      if (!activeSendController) DOM.chatForm?.classList.remove("is-generating");
      sendBtn.disabled = false;
      userInput.disabled = false;
      userInput.focus();
    }
  }
  // Human-readable model name for notifications ("Gemini 3.5 Flash-Lite").
  function modelLabel(value) {
    const option = modelSelect && Array.from(modelSelect.options || []).find((item) => item.value === value);
    return (option && option.textContent && option.textContent.trim()) || "";
  }
  /** A model id as people say it: "google/gemini-2.5-flash" → "Gemini 2.5 Flash". */
  function readableModelName(value = "") {
    const listed = modelLabel(value);
    if (listed) return listed;
    const name = String(value).split("/").pop().replace(/:free$/, "");
    const words = { gpt: "GPT", oss: "OSS", ai: "AI", glm: "GLM", lfm: "LFM", dall: "DALL", it: "IT", vl: "VL" };
    return name
      .split(/[-_]+/)
      .filter(Boolean)
      .map((word) => words[word.toLowerCase()] || (/^\d/.test(word) ? word : word[0].toUpperCase() + word.slice(1)))
      .join(" ");
  }
  async function sendMessage(background = false) {
    let navigateInBackground = background === true;
    const requestViewRevision = chatViewRevision;
    // A skill or map places mentioned with "@" in the React composer go with this message.
    const composer = { presetId: undefined, places: undefined, mode: undefined };
    scope.document.dispatchEvent(new CustomEvent("genyxo:composer-collect", { detail: composer }));
    const text = userInput.value.trim();
    // A spoken turn names its chat model: an image model in the picker never
    // answers what the user said in a call.
    const voiceModel = DOM.chatForm?.dataset.voiceTurn === "1" ? DOM.chatForm.dataset.voiceModel : "";
    if (DOM.chatForm) delete DOM.chatForm.dataset.voiceModel;
    const selectedModel = voiceModel || (modelSelect
      ? modelSelect.value
      : "google/gemini-2.5-flash");
    const files = scope.window.attachedFiles
      ? [...scope.window.attachedFiles]
      : [];
    if ((!text && files.length === 0) || !context.token || sendBtn.disabled)
      return;
    if (composer.presetId !== undefined) activePresetId = composer.presetId;
    setNextSuggestions([]);
    scope.document.dispatchEvent(new CustomEvent("genyxo:composer-sent"));
    stopDictation();
    sendBtn.disabled = true;
    userInput.disabled = true;
    if (!currentChatId) toggleChatView(true);
    const userBubble = appendMessage("user", text, "", files);
    userInput.value = "";
    userInput.style.height = "auto";
    updateComposerScrollbar();
    updateComposerState();
    if (typeof scope.window.clearAttachedFiles === "function") {
      scope.window.clearAttachedFiles();
    } else if (scope.window.attachedFiles) {
      scope.window.attachedFiles.length = 0;
    }
    if (typeof context.renderAllPreviews === "function") {
      context.renderAllPreviews();
    }
    const botBubble = appendMessage(
      "bot",
      '<div class="chat-loader" aria-label="AI is thinking"></div>',
    );
    botBubble._messageModel = selectedModel;
    setAnswer(botBubble, { status: "streaming" });
    botBubble._activity = [];
    botBubble._reasoning = null;
    botBubble._sources = [];
    const contentDiv = botBubble.querySelector(".message-content") || botBubble;
    let fullContent = "";
    const streamingRenderer = createStreamingMarkdownRenderer(
      contentDiv,
      scrollToBottom,
    );
    const controller = new AbortController();
    activeSendController = controller;
    DOM.chatForm?.classList.add("is-generating");
    let responseConversationId = currentChatId;
    let completed = false;
    let receivedResponse = false;
    try {
      const base64Files = [];
      for (const file of files) {
        base64Files.push(await buildAttachmentPayload(file));
      }
      const url = `${context.API_BASE_URL}/chat/stream`;
      const payload = {
        message: text,
        model: selectedModel,
        files: base64Files,
      };
      if (selectedModel === "auto") {
        try {
          const preference = scope.window.localStorage.getItem("genyxo:auto-preference");
          if (/^(economy|balanced|quality)$/.test(preference || "")) payload.routePreference = preference;
        } catch { /* Storage can be blocked; Auto then stays balanced. */ }
      }
      if (activePresetId !== undefined) payload.presetId = activePresetId;
      // The Maps page shares the user's location, which gives the model map tools.
      const sharedLocation = scope.window.genyxoMaps?.location?.();
      if (sharedLocation) payload.location = sharedLocation;
      if (composer.places?.length) payload.pinnedPlaces = composer.places;
      // "+" menu modes: Web search or Deep research for this message.
      if (composer.mode) payload.mode = composer.mode;
      else if (forcedMode) payload.mode = forcedMode;
      forcedMode = null;
      // Voice mode marks its turns on the form so replies come back short and in the spoken language.
      const voiceTurn = DOM.chatForm?.dataset.voiceTurn === "1";
      const voiceLanguage = DOM.chatForm?.dataset.voiceLanguage || "";
      if (DOM.chatForm) delete DOM.chatForm.dataset.voiceTurn;
      if (voiceTurn) payload.voice = true;
      if (voiceTurn && voiceLanguage) payload.language = voiceLanguage;
      const locales = [...(scope.window.navigator.languages || [])].filter((tag) => /^[a-zA-Z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(tag)).slice(0, 4);
      if (locales.length) payload.locales = locales;
      if (currentChatId) {
        payload.conversationId = currentChatId;
      } else if (activeProjectId) {
        payload.projectId = activeProjectId;
      }
      if (context.workspaceManaged && !currentChatId) {
        const fingerprint = JSON.stringify(payload);
        if (pendingFirstSend?.fingerprint !== fingerprint) pendingFirstSend = { fingerprint, id: crypto.randomUUID() };
        payload.clientRequestId = pendingFirstSend.id;
      }
      const response = await scope.fetch(url, {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${context.token}`,
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify(payload),
      });
      receivedResponse = true;
      if (!response.ok) {
        if (response.status === 401) {
          scope.window.location.href = "/";
          return;
        }
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.message || `Server error: ${response.status}`);
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let leftover = "";
      while (true) {
        const { value, done } = await reader.read();
        if (requestViewRevision !== chatViewRevision) { await reader.cancel(); break; }
        if (done) break;
        const chunk =
          leftover +
          decoder.decode(value, {
            stream: true,
          });
        const lines = chunk.split("\n");
        leftover = lines.pop();
        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const jsonStr = line.replace("data: ", "").trim();
            if (jsonStr.startsWith("402")) {
              throw new Error(
                "❌ Insufficient funds. Please top up your balance.",
              );
            }
            if (!jsonStr || jsonStr === "[DONE]") continue;
            try {
              const data = JSON.parse(jsonStr);
              if (data.conversationId) {
                responseConversationId = data.conversationId;
                if (navigateInBackground) { navigateInBackground = false; scope.document.dispatchEvent(new CustomEvent("genyxo:shortcut-background-ready")); }
              }
              if (data.error) {
                const failure = new Error(data.error);
                // The server undoes an unanswered turn; null means it removed the new chat.
                failure.rolledBack = Boolean(data.rolledBack);
                failure.conversationId = data.conversationId;
                throw failure;
              }
              if (data.status === "route" && data.route) {
                setMessageRoute(botBubble, data.route);
                continue;
              }
              if (data.status === "plan" && data.plan) {
                setMessagePlan(botBubble, data.plan, true);
                continue;
              }
              recordResponseActivity(botBubble, data);
              if (data.messageId) setAnswer(botBubble, { messageId: String(data.messageId) });
              if (data.token) {
                if (fullContent === "")
                  contentDiv.innerHTML = scope.sanitizeHtml("");
                fullContent += data.token;
                scope.document.dispatchEvent(new CustomEvent("genyxo:answer-token", { detail: { token: data.token } }));
                botBubble._botText = fullContent;
                streamingRenderer.update(fullContent);
              }
              if (
                data.status === "conversation" &&
                data.conversationId &&
                !currentChatId
              ) {
                currentChatId = data.conversationId;
                updateUrl(data.conversationId);
                addConversationToHistory({
                  id: currentChatId,
                  title:
                    data.conversationTitle ||
                    (context.workspaceManaged ? "New chat" : text
                      ? text.slice(0, 30) + (text.length > 30 ? "..." : "")
                      : "New Chat"),
                  model: selectedModel,
                });
                continue;
              }
              if (data.conversationId && !currentChatId) {
                currentChatId = data.conversationId;
                updateUrl(data.conversationId);
                addConversationToHistory({
                  id: currentChatId,
                  title: context.workspaceManaged ? "New chat" : text
                    ? text.slice(0, 30) + (text.length > 30 ? "..." : "")
                    : "New Chat",
                  model: selectedModel,
                });
              }
              if (
                data.messageId &&
                (botBubble._messageModel.includes("kling") ||
                  botBubble._messageModel.includes("luma"))
              ) {
                if (fullContent.trim()) streamingRenderer.flush(fullContent);
                setAnswer(botBubble, { status: "idle" });
                startVideoPolling(data.messageId, contentDiv);
                reader.cancel();
                break;
              }
              if (data.status === "done" && data.creditBalance !== undefined) {
                context.updateBalanceUI(data.creditBalance);
              }
              if (data.status === "done") completed = true;
            } catch (e) {
              if (
                e.message !== "Unexpected end of JSON input" &&
                !e.message.includes("JSON")
              ) {
                throw e;
              }
            }
          }
        }
        scrollToBottom();
      }
    } catch (err) {
      if (err.name === "AbortError") return;
      if (err.rolledBack && err.conversationId === null && currentChatId && String(currentChatId) === String(responseConversationId)) {
        currentChatId = null;
        responseConversationId = null;
        updateUrl(null);
        publishWorkspaceState();
      }
      if (requestViewRevision === chatViewRevision && !fullContent) {
        // A network failure can happen after server acceptance. Reuse its key.
        if (receivedResponse) pendingFirstSend = null;
        // Keep the question in place and offer Retry, like a failed send in any chat app.
        const restoreDraft = () => {
          removeRow(userBubble);
          removeRow(botBubble);
          userInput.value = text;
          scope.window.attachedFiles = files;
          context.renderAllPreviews?.();
          userInput.dispatchEvent(new Event("input", { bubbles: true }));
        };
        showTurnError(botBubble, err.message, () => { restoreDraft(); sendMessage(); }, () => { restoreDraft(); userInput.focus(); });
      } else {
        context.showToast(err.message, "error");
        contentDiv.textContent = `❌ Error: ${err.message}`;
        contentDiv.style.color = "var(--error-red)";
      }
    } finally {
      if (fullContent.trim()) streamingRenderer.flush(fullContent);
      else if (controller.signal.aborted && botBubble.isConnected) {
        contentDiv.innerHTML = scope.sanitizeHtml('<div class="message-text bot-message-text gx-stopped">Response stopped.</div>');
      }
      if (messageList.assistant(messageList.keyOf(botBubble))?.status === "streaming") setAnswer(botBubble, { status: "idle" });
      if (activeSendController === controller || !activeSendController) DOM.chatForm?.classList.remove("is-generating");
      if (requestViewRevision === chatViewRevision) {
        sendBtn.disabled = false;
        userInput.disabled = false;
        if (isChatPath(scope.window.location.pathname)) userInput.focus();
      }
      updateComposerState();
      if (activeSendController === controller) activeSendController = null;
      if (completed) { pendingFirstSend = null; activePresetId = undefined; attachCanvasCard(botBubble, fullContent, true); }
      scope.document.dispatchEvent(new CustomEvent("genyxo:answer-done", { detail: { ok: completed, aborted: controller.signal.aborted, text: fullContent, conversationId: responseConversationId || currentChatId, url: isChatPath(scope.window.location.pathname) && String(currentChatId) === String(responseConversationId) ? scope.window.location.pathname : "/chat", model: modelLabel(botBubble._messageModel || selectedModel) || botBubble._route?.label || "" } }));
      if (context.workspaceManaged) {
        scope.document.dispatchEvent(new CustomEvent("genyxo:workspace-refresh"));
        if (completed && responseConversationId) {
          scope.fetch(`${context.API_BASE_URL}/chat/workspace/conversations/${responseConversationId}/title-generation`, { method: "POST", headers: { Authorization: `Bearer ${context.token}`, "Content-Type": "application/json" }, body: "{}" }).then(() => scope.document.dispatchEvent(new CustomEvent("genyxo:workspace-refresh"))).catch(() => {});
        }
      }
    }
  }
  async function startVideoPolling(messageId, element) {
    let attempts = 0;
    const maxAttempts = 60;
    element.innerHTML = scope.sanitizeHtml(`
        <div class="video-loading-status">
            <i class="fas fa-spinner fa-spin"></i>
            <span class="status-text">Magic is happening... Generating your video</span>
        </div>
    `);
    const interval = scope.setInterval(async () => {
      if (!element.isConnected) {
        clearInterval(interval);
        return;
      }
      attempts++;
      try {
        const res = await scope.fetch(
          `${context.API_BASE_URL}/chat/message-status/${messageId}`,
          {
            headers: {
              Authorization: `Bearer ${context.token}`,
            },
          },
        );
        if (!res.ok) throw new Error("Failed to fetch status");
        const data = await res.json();
        if (data.isReady && data.videoUrl) {
          clearInterval(interval);
          scope.document.dispatchEvent(new CustomEvent("genyxo:media-ready", { detail: { ok: true, text: "Your video is ready to watch.", conversationId: currentChatId, url: scope.window.location.pathname } }));
          element.innerHTML = scope.sanitizeHtml(`
                    <div class="video-wrapper">
                        <video controls poster="">
                            <source src="${data.videoUrl}" type="video/mp4">
                            Your browser does not support the video tag.
                        </video>
                        <div class="video-actions">
                            <a href="${data.videoUrl}" target="_blank" class="download-btn">
                                <i class="fas fa-download"></i> Download Video
                            </a>
                        </div>
                    </div>
                `);
          scrollToBottom();
          return;
        }
        if (
          data.status === "error" ||
          (data.content && data.content.includes("❌"))
        ) {
          clearInterval(interval);
          element.innerHTML = scope.sanitizeHtml(
            `<div class="error-box">❌ Generation failed: ${data.content || "Unknown error"}</div>`,
          );
          return;
        }
        if (attempts >= maxAttempts) {
          clearInterval(interval);
          element.innerHTML = scope.sanitizeHtml(
            `<div class="error-box">⚠️ Generation is taking longer than expected. Please check your history in a few minutes.</div>`,
          );
        }
      } catch (e) {
        console.error("Polling error:", e);
        clearInterval(interval);
      }
    }, 5000);
  }

  async function initChat() {
    try {
      if (!context.token) {
        if (typeof context.updateUIState === "function")
          context.updateUIState(false);
        context.updateBalanceUI(0);
        toggleChatView(false);
        return;
      }
      const profileRes = await scope.fetch(`${context.API_BASE_URL}/profile`, {
        headers: {
          Authorization: `Bearer ${context.token}`,
        },
      });
      if (profileRes.ok) {
        const user = await profileRes.json();
        context.updateBalanceUI(user.credits || 0);
        if (navAvatarImg)
          navAvatarImg.src =
            user.avatar ||
            `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.name}`;
        const dropdownAv = scope.document.getElementById("dropdownAvatars");
        if (dropdownAv)
          dropdownAv.src =
            user.avatar ||
            `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.name}`;
        if (context.menuName)
          context.menuName.textContent = user.name || "User";
        if (context.menuEmail) context.menuEmail.textContent = user.email || "";
        if (context.menuCredits)
          context.menuCredits.textContent = user.credits || 0;
      } else if (profileRes.status === 401 || profileRes.status === 403) {
        localStorage.removeItem("authToken");
        context.token = null;
        scope.window.token = null;
        if (typeof context.updateUIState === "function")
          context.updateUIState(false);
        context.updateBalanceUI(0);
        toggleChatView(false);
        return;
      }
      const urlParams = new URLSearchParams(scope.window.location.search);
      let chatIdFromUrl = urlParams.get("id");
      await loadConversations();
      if (scope.window.location.pathname.startsWith("/c/")) {
        // Someone else's (or a made-up) key resolves to nothing: never load it.
        const key = chatKeyFromPath(scope.window.location.pathname);
        const found = key ? await resolveChatKey(key) : null;
        chatIdFromUrl = found ? String(found.id) : null;
        if (!found)
          scope.document.dispatchEvent(new CustomEvent("genyxo:workspace-notify", { detail: { message: "Chat not found", type: "error" } }));
      }
      if (chatIdFromUrl && chatIdFromUrl !== "null") {
        await selectChat(chatIdFromUrl);
      } else if (
        !context.workspaceManaged && Array.isArray(conversations) &&
        conversations.length > 0 &&
        conversations[0].id
      ) {
        await selectChat(conversations[0].id);
      } else {
        startNewChat();
      }
    } catch (e) {
      console.error("Critical initialization error:", e);
      toggleChatView(false);
    }
  }
  const newChatBtn = scope.document.querySelector(".new-chat-btn");
  if (newChatBtn) {
    newChatBtn.onclick = (e) => {
      e.preventDefault();
      startNewChat();
    };
  }
  // Formulas copy as the LaTeX they were written in: from their button, and
  // when a selection of an answer includes them.
  if (DOM.chatBox) {
    scope.listen(DOM.chatBox, "click", (event) => {
      const button = event.target instanceof Element ? event.target.closest(".gx-math-copy") : null;
      const tex = button?.closest(".gx-math-block")?.getAttribute("data-tex");
      if (!button || !tex) return;
      void navigator.clipboard?.writeText(tex).then(() => {
        button.classList.add("is-copied");
        button.setAttribute("aria-label", "Copied");
        setTimeout(() => { button.classList.remove("is-copied"); button.setAttribute("aria-label", "Copy LaTeX"); }, 1400);
      }, () => copyTextToClipboard(tex));
    });
    scope.listen(DOM.chatBox, "copy", (event) => {
      const selection = scope.document.getSelection();
      if (!selection || selection.isCollapsed || !event.clipboardData) return;
      const fragment = selection.getRangeAt(0).cloneContents();
      if (!fragment.querySelector("[data-tex]")) return;
      fragment.querySelectorAll(".gx-math-inline[data-tex], .gx-math-block[data-tex]").forEach((node) => {
        const tex = node.getAttribute("data-tex") || "";
        const display = node.classList.contains("gx-math-block");
        node.replaceWith(scope.document.createTextNode(display ? `\n$$\n${tex}\n$$\n` : `$${tex}$`));
      });
      event.clipboardData.setData("text/plain", fragment.textContent || "");
      event.preventDefault();
    });
  }
  /* ---------- What to send next, offered in the composer ---------- */
  // Like Claude Code: while the composer is empty, the message the user will
  // most likely send next shows in place of the placeholder. Tab takes it,
  // ↓ shows the next one, typing anything hides it.
  // Kept on the function itself: a new chat can clear it before this line runs.
  function nextState() {
    nextState.state ||= { list: [], index: 0, ghost: null };
    return nextState.state;
  }
  function latestAnswer() {
    const answers = DOM.chatBox?.querySelectorAll(".bot-message");
    return answers?.length ? answers[answers.length - 1] : null;
  }
  function nextGhost() {
    if (nextState().ghost?.isConnected) return nextState().ghost;
    const wrapper = userInput?.closest(".textarea-wrapper");
    if (!wrapper) return null;
    const ghost = scope.document.createElement("div");
    ghost.className = "gx-next-ghost";
    ghost.hidden = true;
    ghost.innerHTML = scope.sanitizeHtml('<span class="gx-next-text" id="gxNextSuggestion"></span><span class="gx-next-count" aria-hidden="true"></span><button type="button" class="gx-next-key" tabindex="-1"><kbd>Tab</kbd></button>');
    scope.listen(ghost.querySelector(".gx-next-key"), "pointerdown", (event) => event.preventDefault());
    scope.listen(ghost.querySelector(".gx-next-key"), "click", () => acceptNextSuggestion());
    wrapper.append(ghost);
    nextState().ghost = ghost;
    return ghost;
  }
  function renderNextSuggestion() {
    const ghost = nextGhost();
    if (!ghost || !userInput) return;
    const { list, index } = nextState();
    const paletteOpen = Boolean(scope.document.querySelector(".gx-cp"));
    const show = list.length > 0 && !userInput.value && !userInput.disabled && !paletteOpen;
    userInput.classList.toggle("has-next", show);
    if (!show) {
      ghost.hidden = true;
      userInput.removeAttribute("aria-describedby");
      return;
    }
    // Text where the placeholder would be: the same padding and line.
    const style = scope.window.getComputedStyle(userInput);
    ghost.style.padding = `${style.paddingTop} ${style.paddingRight} ${style.paddingBottom} ${style.paddingLeft}`;
    ghost.style.font = style.font;
    const text = ghost.querySelector(".gx-next-text");
    if (text.textContent !== list[index]) {
      text.textContent = list[index];
      text.classList.remove("is-new");
      void text.offsetWidth;
      text.classList.add("is-new");
    }
    ghost.querySelector(".gx-next-count").textContent = list.length > 1 ? `${index + 1}/${list.length}` : "";
    const key = ghost.querySelector(".gx-next-key");
    key.setAttribute("aria-label", `Use suggestion: ${list[index]}`);
    key.title = list.length > 1 ? "Tab to use · ↓ for another" : "Tab to use";
    ghost.hidden = false;
    userInput.setAttribute("aria-describedby", "gxNextSuggestion");
  }
  function setNextSuggestions(list) {
    nextState().list = cleanSuggestions(list);
    nextState().index = 0;
    renderNextSuggestion();
  }
  function acceptNextSuggestion() {
    const value = nextState().list[nextState().index];
    if (!value || !userInput || userInput.value) return;
    userInput.value = value;
    userInput.dispatchEvent(new Event("input", { bubbles: true }));
    userInput.focus();
    userInput.setSelectionRange(value.length, value.length);
    renderNextSuggestion();
  }
  /** Tab takes the suggestion and ↓ shows another, only while the composer is empty. */
  function handleNextSuggestionKey(event) {
    if (!nextState().list.length || userInput.value || event.isComposing || scope.document.querySelector(".gx-cp")) return false;
    if (event.altKey || event.ctrlKey || event.metaKey) return false;
    if (event.key === "Tab" && !event.shiftKey) {
      event.preventDefault();
      acceptNextSuggestion();
      return true;
    }
    if (event.key === "ArrowDown" && nextState().list.length > 1) {
      event.preventDefault();
      nextState().index = (nextState().index + 1) % nextState().list.length;
      renderNextSuggestion();
      return true;
    }
    return false;
  }
  if (userInput) {
    scope.listen(userInput, "input", renderNextSuggestion);
    // The composer is disabled while an answer streams; the ghost follows.
    const observer = new MutationObserver(renderNextSuggestion);
    observer.observe(userInput, { attributes: true, attributeFilter: ["disabled"] });
    scope.cleanup?.(() => observer.disconnect());
  }
  /* ---------- Asking about, and rewriting, part of an answer ---------- */
  // From the selection menu (widgets/chat/ui/SelectionMenu): a question goes
  // out with the selected text quoted above it; the user's own draft stays.
  scope.listen(scope.document, "genyxo:ask-about", (event) => {
    const { quote, question } = event.detail || {};
    if (!quote || !question) return;
    if (sendBtn.disabled) {
      context.showToast?.("Wait for the current answer to finish.", "info");
      return;
    }
    const draft = userInput.value;
    const message = quoteMessage(quote, question);
    userInput.value = message;
    void sendMessage();
    // sendMessage takes the composer's text before it awaits anything.
    if (userInput.value === message) userInput.value = draft;
    else if (draft) userInput.value = draft;
    userInput.dispatchEvent(new Event("input", { bubbles: true }));
  });
  scope.listen(scope.document, "genyxo:revise-answer", (event) => {
    const { element, selection, instruction, label, range } = event.detail || {};
    if (element && selection && instruction) void reviseAnswer(element, selection, instruction, label || instruction, range);
  });
  /** The answer's top-level blocks a selection touches. */
  function answerBlocksIn(bubble, range) {
    const root = bubble.querySelector(".bot-message-text");
    if (!root || !range) return [];
    return [...root.children].filter((child) => {
      try {
        return range.intersectsNode(child);
      } catch {
        return false;
      }
    });
  }
  function clearRevised(bubble) {
    bubble.querySelectorAll(".gx-revised, .gx-revising").forEach((block) => block.classList.remove("gx-revised", "gx-revising"));
  }
  /** Shows the answer's new text and marks the blocks that changed. */
  function showRevisedContent(bubble, content) {
    const root = bubble.querySelector(".bot-message-text");
    if (!root) return;
    const blockTexts = () => [...root.children].map((child) => (child.textContent || "").replace(/\s+/g, " ").trim());
    const before = blockTexts();
    bubble._botText = content;
    renderMarkdownInto(root, content);
    const changes = diffLines(before.join("\n"), blockTexts().join("\n")) || [];
    const changed = new Set(changes.filter((line) => line.kind === "added").map((line) => line.newLine - 1));
    [...root.children].forEach((child, index) => child.classList.toggle("gx-revised", changed.has(index)));
    // The cached history shows the new text when the chat is opened again.
    const cached = historyStore().cache.get(String(currentChatId));
    const saved = cached?.find((item) => String(item.id) === bubble.dataset.messageId);
    if (saved) saved.content = content;
  }
  async function reviseAnswer(bubble, selection, instruction, label, range) {
    const messageId = bubble.dataset.messageId;
    if (!messageId || bubble._revising || !context.token) return;
    bubble._revising = true;
    clearRevised(bubble);
    const blocks = answerBlocksIn(bubble, range);
    blocks.forEach((block) => block.classList.add("gx-revising"));
    setAnswer(bubble, { revision: { status: "working", label } });
    try {
      const response = await scope.fetch(`${context.API_BASE_URL}/chat/messages/${messageId}/revise`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${context.token}` },
        body: JSON.stringify({ selection, instruction }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || typeof body.content !== "string") {
        const message = Array.isArray(body.message) ? body.message.join(" ") : body.message;
        throw new Error(response.status === 429 ? "Too many rewrites in a minute. Try again shortly." : message || "This part could not be rewritten right now.");
      }
      showRevisedContent(bubble, body.content);
      setAnswer(bubble, { revision: { status: "done", label, before: body.before, after: body.after, canUndo: body.canUndo !== false } });
    } catch (error) {
      blocks.forEach((block) => block.classList.remove("gx-revising"));
      setAnswer(bubble, { revision: { status: "failed", label, error: error?.message || "This part could not be rewritten right now." } });
    } finally {
      bubble._revising = false;
    }
  }
  async function undoAnswerRevision(bubble) {
    const messageId = bubble.dataset.messageId;
    if (!messageId || bubble._revising) return;
    bubble._revising = true;
    try {
      const response = await scope.fetch(`${context.API_BASE_URL}/chat/messages/${messageId}/revise/undo`, {
        method: "POST",
        headers: { Authorization: `Bearer ${context.token}` },
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || typeof body.content !== "string") throw new Error(body.message || "Undo failed");
      showRevisedContent(bubble, body.content);
      setAnswer(bubble, { revision: null });
      context.showToast?.("The previous version is back.", "success");
      setTimeout(() => clearRevised(bubble), 2600);
    } catch {
      context.showToast?.("The previous version could not be restored. Try again.", "error");
    } finally {
      bubble._revising = false;
    }
  }
  function dismissAnswerRevision(bubble) {
    clearRevised(bubble);
    setAnswer(bubble, { revision: null });
  }
  const stopBtn = scope.document.getElementById("stopBtn");
  if (stopBtn) scope.listen(stopBtn, "click", stopGeneration);
  scope.listen(scope.document, "keydown", (event) => {
    if (!matchesShortcut(event, "stop") || event.defaultPrevented || scope.document.querySelector("dialog[open]")) return;
    if (stopGeneration()) event.preventDefault();
  });
  // Keyboard shortcuts and the command palette act on the latest turn.
  scope.listen(scope.document, "genyxo:chat-command", (event) => {
    const action = event.detail?.action;
    const box = DOM.chatBox;
    if (!box) return;
    const last = (selector) => [...box.querySelectorAll(selector)].filter((node) => !node.closest(".streaming")).pop();
    const say = (message, type = "info") => context.showToast?.(message, type);
    const bot = last(".message.bot-message");
    if (action === "stop") {
      if (!stopGeneration()) say("Nothing is generating right now.");
      return;
    }
    if (action === "copy-last") {
      if (bot) void copyTextToClipboard(bot._botText || bot.querySelector(".message-content")?.textContent || "");
      else say("There is no answer to copy yet.");
      return;
    }
    if (action === "copy-code") {
      const button = last('.message.bot-message button[aria-label="Copy code"]');
      if (button) button.click();
      else say("The last answers have no code block.");
      return;
    }
    if (action === "edit-last") {
      const button = last(".message.user-message .edit-message-btn");
      if (button) button.click();
      return;
    }
    if (action === "regenerate") {
      if (!bot) say("There is no answer to regenerate yet.");
      else if (sendBtn.disabled) say("Wait for the current answer to finish.");
      else void regenerateBotMessage(bot);
      return;
    }
    if (action === "read-aloud") {
      if (bot) runAnswerAction(bot, "listen");
      else say("There is no answer to read yet.");
    }
  });
  const scrollBottomBtn = scope.document.getElementById("scrollBottomBtn");
  if (scrollBottomBtn && DOM.chatBox) {
    const updateScrollButton = () => {
      const box = DOM.chatBox;
      const away = box.scrollHeight - box.scrollTop - box.clientHeight > 240;
      scrollBottomBtn.classList.toggle("is-visible", away);
      scrollBottomBtn.tabIndex = away ? 0 : -1;
    };
    scope.listen(DOM.chatBox, "scroll", updateScrollButton, { passive: true });
    scope.listen(scrollBottomBtn, "click", () => DOM.chatBox.scrollTo({ top: DOM.chatBox.scrollHeight, behavior: "smooth" }));
  }
  if (DOM.chatForm) {
    scope.listen(DOM.chatForm, "submit", (event) => {
      event.preventDefault();
      sendMessage();
    });
  } else if (sendBtn) {
    scope.listen(sendBtn, "click", sendMessage);
  }
  if (toggleBtn && sidebar) {
    scope.listen(toggleBtn, "click", () => {
      const opened = sidebar.classList.toggle("active");
      if (sidebarOverlay) sidebarOverlay.classList.toggle("show", opened);
    });
  }
  if (sidebarOverlay && sidebar) {
    scope.listen(sidebarOverlay, "click", () => {
      sidebar.classList.remove("active");
      sidebarOverlay.classList.remove("show");
    });
  }
  if (userInput) {
    scope.listen(userInput, "input", adjustHeight);
    scope.listen(userInput, "scroll", updateComposerScrollbar);
    scope.listen(userInput, "keydown", (e) => {
      if (handleNextSuggestionKey(e)) return;
      if (matchesShortcut(e, "send") || matchesShortcut(e, "backgroundSend")) {
        e.preventDefault();
        sendMessage(matchesShortcut(e, "backgroundSend"));
      }
    });
  }
  scope.listen(scope.window, "genyxo:attachments-changed", updateComposerState);
  updateComposerState();
  updateComposerScrollbar();
  const voiceBtn = scope.document.getElementById("voiceBtn");
  const dictationStatus = scope.document.getElementById("dictationStatus");
  const syncDictation = () => { if (voiceBtn) voiceBtn.hidden = !getInteractions().settings.dictationEnabled; if (!getInteractions().settings.dictationEnabled) stopDictation(); };
  syncDictation();
  scope.cleanup(subscribeInteractions(syncDictation));
  const SpeechRecognition = scope.window.SpeechRecognition || scope.window.webkitSpeechRecognition;
  // Signed-in dictation records the microphone and lets Gemini transcribe it,
  // so any language works; the browser recognizer stays as the guest fallback.
  const serverDictation = Boolean(voiceBtn && context.workspaceManaged && scope.window.MediaRecorder && scope.window.navigator.mediaDevices?.getUserMedia);
  if (voiceBtn && serverDictation) {
    let recorder = null;
    let micStream = null;
    let micContext = null;
    let chunks = [];
    let limitTimer = null;
    let busy = false;
    const setState = (state) => {
      voiceBtn.classList.toggle("is-listening", state === "listening");
      voiceBtn.classList.toggle("is-transcribing", state === "transcribing");
      voiceBtn.setAttribute("aria-label", state === "listening" ? "Stop dictation" : state === "transcribing" ? "Transcribing" : "Dictate a message");
      voiceBtn.title = voiceBtn.getAttribute("aria-label");
      dictationStatus.textContent = state === "listening" ? "Listening" : state === "transcribing" ? "Transcribing" : "";
    };
    const release = () => {
      if (limitTimer) scope.window.clearTimeout(limitTimer);
      limitTimer = null;
      micStream?.getTracks().forEach((track) => track.stop());
      micStream = null;
      micContext?.close().catch(() => {});
      micContext = null;
    };
    const transcribe = async (blob) => {
      busy = true;
      setState("transcribing");
      try {
        const audio = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
        const response = await scope.fetch(`${context.API_BASE_URL}/chat/voice/transcribe`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${context.token}` },
          body: JSON.stringify({ audio, mimeType: blob.type || "audio/webm", locales: [...(scope.window.navigator.languages || [])].filter((tag) => /^[a-zA-Z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(tag)).slice(0, 4) }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || "Dictation failed");
        if (data.text && !userInput.disabled) {
          userInput.value = [userInput.value.trim(), data.text].filter(Boolean).join(" ");
          userInput.dispatchEvent(new Event("input", { bubbles: true }));
          userInput.focus();
        } else if (!data.text) {
          context.showToast?.("No speech was recognized. Try again a little closer to the microphone.", "info");
        }
      } catch (error) {
        context.showToast?.(error.message || "Dictation failed", "error");
      } finally {
        busy = false;
        setState("idle");
      }
    };
    const stop = () => {
      if (!recorder || recorder.state === "inactive") return;
      recorder.stop();
    };
    stopDictation = stop;
    scope.listen(voiceBtn, "click", async () => {
      if (busy || !getInteractions().settings.dictationEnabled) return;
      if (recorder && recorder.state !== "inactive") { stop(); return; }
      if (!context.token) { context.showToast?.("Sign in to use dictation.", "info"); return; }
      try {
        micStream = await scope.window.navigator.mediaDevices.getUserMedia({ audio: microphoneConstraints() });
      } catch {
        dictationStatus.textContent = "Microphone permission was denied";
        context.showToast?.("Allow microphone access to dictate.", "error");
        return;
      }
      // A little extra input gain makes quiet laptop microphones easier to transcribe.
      micContext = new scope.window.AudioContext();
      if (micContext.state === "suspended") await micContext.resume().catch(() => {});
      const gain = micContext.createGain();
      gain.gain.value = 1.8 * getAudioSettings().microphone;
      const unsubscribeGain = subscribeAudioSettings(() => { if (micContext) gain.gain.setTargetAtTime(1.8 * getAudioSettings().microphone, micContext.currentTime, .02); });
      micContext.addEventListener("statechange", () => { if (!micContext || micContext.state === "closed") unsubscribeGain(); });
      const destination = micContext.createMediaStreamDestination();
      micContext.createMediaStreamSource(micStream).connect(gain);
      gain.connect(destination);
      const type = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"].find((candidate) => scope.window.MediaRecorder.isTypeSupported(candidate));
      recorder = new scope.window.MediaRecorder(destination.stream, type ? { mimeType: type } : undefined);
      chunks = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: recorder?.mimeType || "audio/webm" });
        recorder = null;
        release();
        if (blob.size > 600) void transcribe(blob);
        else setState("idle");
      };
      recorder.start(250);
      setState("listening");
      limitTimer = scope.setTimeout(stop, 120000);
    });
    scope.cleanup(() => { if (recorder && recorder.state !== "inactive") { recorder.onstop = null; recorder.stop(); } release(); });
  } else if (voiceBtn) {
    if (!SpeechRecognition) {
      voiceBtn.title = "Voice dictation is unavailable in this browser";
      scope.listen(voiceBtn, "click", () => context.showToast("Voice dictation is unavailable in this browser", "info"));
    } else {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = scope.window.navigator.language || scope.document.documentElement.lang || "en-US";
      let listening = false;
      let startingText = "";
      stopDictation = () => { if (listening) recognition.stop(); };
      recognition.onresult = (event) => {
        if (userInput.disabled) return;
        const spoken = Array.from(event.results).map((result) => result[0]?.transcript || "").join(" ").trim();
        userInput.value = [startingText, spoken].filter(Boolean).join(" ");
        userInput.dispatchEvent(new Event("input", { bubbles: true }));
      };
      recognition.onend = () => {
        listening = false;
        voiceBtn.classList.remove("is-listening");
        voiceBtn.setAttribute("aria-label", "Dictate a message");
        dictationStatus.textContent = "Dictation stopped";
      };
      recognition.onerror = (event) => {
        dictationStatus.textContent = event.error === "not-allowed"
          ? "Microphone permission was denied"
          : "Dictation could not start";
      };
      scope.listen(voiceBtn, "click", () => {
        if (listening) {
          recognition.stop();
          return;
        }
        startingText = userInput.value.trim();
        recognition.lang = scope.window.navigator.language || scope.document.documentElement.lang || "en-US";
        try {
          recognition.start();
          listening = true;
          voiceBtn.classList.add("is-listening");
          voiceBtn.setAttribute("aria-label", "Stop dictation");
          dictationStatus.textContent = "Listening";
        } catch {
          dictationStatus.textContent = "Dictation could not start";
        }
      });
      scope.cleanup(() => recognition.abort());
    }
  }
  scope.window.useSuggestion = function (cardElement) {
    const text = cardElement.querySelector(".suggestion-text").innerText;
    userInput.value = text;
    sendMessage();
  };
  scope.window.toggleDropdown = function (e, id) {
    e.stopPropagation();
    scope.document
      .querySelectorAll(".options-dropdown")
      .forEach((d) => d.classList.remove("show"));
    const dropdown = scope.document.getElementById(`dropdown-${id}`);
    if (dropdown) dropdown.classList.toggle("show");
  };
  scope.window.addEventListener("click", () => {
    scope.document
      .querySelectorAll(".options-dropdown")
      .forEach((d) => d.classList.remove("show"));
  });
  (function () {
    const docEl = scope.document.documentElement;
    function updateViewportVars() {
      const vv = scope.window.visualViewport;
      const height = vv ? vv.height : scope.window.innerHeight;
      docEl.style.setProperty("--app-height", `${height}px`);
      if (vv) {
        const bottom = Math.max(
          0,
          scope.window.innerHeight - vv.height - vv.offsetTop,
        );
        docEl.style.setProperty("--vv-bottom", `${bottom}px`);
      } else {
        docEl.style.setProperty("--vv-bottom", "0px");
      }
    }
    updateViewportVars();
    if (scope.window.visualViewport) {
      scope.listen(scope.window.visualViewport, "resize", updateViewportVars);
      scope.listen(scope.window.visualViewport, "scroll", updateViewportVars);
    }
    scope.window.addEventListener("resize", updateViewportVars);
  })();
  (function () {
    const native = scope.document.getElementById("modelSelect");
    const custom = scope.document.getElementById("customModelSelect");
    if (!native || !custom) return;
    const optionsList = custom.querySelector(".custom-options");
    const current = custom.querySelector(".current-model-name");
    const menu = custom.querySelector(".model-picker-menu");
    const search = custom.querySelector(".model-picker-search");
    const modeTabs = Array.from(custom.querySelectorAll("[data-mode]"));
    const favoriteKey = "genyxo:model-favorites";
    let favorites = [];
    try { favorites = JSON.parse(scope.window.localStorage.getItem(favoriteKey) || "[]"); } catch { favorites = []; }
    if (!Array.isArray(favorites)) favorites = [];
    const modeFor = (value) => {
      if (value === "auto") return "chat";
      if (/flux|leonardo/.test(value)) return "image";
      if (value === "openai/dall-e-3") return "image";
      if (value === "kling-video") return "video";
      if (/embedding|robotics|audio|live-translate/.test(value)) return "unsupported";
      return "chat";
    };
    let activeMode = modeFor(native.value);
    const providerFor = (value) => {
      // Free models from Groq, Cloudflare and OpenRouter group by model family.
      if (value.includes("black-forest-labs")) return "FLUX";
      if (value.includes("leonardo")) return "Leonardo";
      if (value.includes("gpt-oss")) return "OpenAI";
      if (value.includes("glm")) return "GLM";
      if (value.includes("minimax")) return "MiniMax";
      if (value.includes("stepfun")) return "StepFun";
      if (value.includes("nemotron")) return "NVIDIA Nemotron";
      if (/granite|flint|lfm|openrouter\/free/.test(value)) return "More models";
      if (value.includes("qwen")) return "Qwen";
      if (value.includes("llama") || value.includes("/meta/")) return "Llama";
      if (value.includes("mistral")) return "Mistral";
      if (value.includes("deepseek")) return "DeepSeek";
      if (value.startsWith("openai/") && value !== "openai/dall-e-3") return "OpenAI";
      if (value.startsWith("google/") && !value.includes("gemma")) return "Gemini";
      if (value.startsWith("anthropic/")) return "Claude";
      if (value.startsWith("nvidia/")) return "NVIDIA Nemotron";
      if (value.includes("gemma")) return "Gemma";
      if (value === "openai/dall-e-3") return "DALL·E";
      if (value === "kling-video") return "Kling";
      return "Other models";
    };
    let expandedProvider = providerFor(native.value);
    function renderModelLabel(container, option, withPrice = false) {
      container.replaceChildren();
      const icon = scope.document.createElement("img");
      icon.className = "model-option-icon";
      icon.src = getModelIconSrc(option.value);
      icon.alt = getModelProviderName(option.value);
      const label = scope.document.createElement("span");
      label.className = "model-option-label";
      label.textContent = option.textContent;
      container.append(icon, label);
      // Paid models show their price per message before they are chosen.
      if (withPrice && option.dataset.credits) {
        const price = scope.document.createElement("small");
        price.className = "model-option-price";
        price.textContent = `${option.dataset.credits} cr`;
        container.append(price);
      }
    }
    const autoPreferenceKey = "genyxo:auto-preference";
    const readAutoPreference = () => {
      try { return scope.window.localStorage.getItem(autoPreferenceKey) || "balanced"; } catch { return "balanced"; }
    };
    // Auto leads the Chat tab: one row that picks the model per message, with
    // how hard it should lean on cost or quality.
    function renderAutoRow() {
      const li = scope.document.createElement("li");
      li.className = "model-auto-row";
      li.dataset.value = "auto";
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(native.value === "auto"));
      li.tabIndex = 0;
      if (native.value === "auto") li.classList.add("active");
      const glyph = scope.document.createElement("span");
      glyph.className = "model-auto-glyph";
      const icon = scope.document.createElement("img");
      icon.src = "/images/auto-route.svg";
      icon.alt = "";
      glyph.appendChild(icon);
      const copy = scope.document.createElement("span");
      copy.className = "model-auto-copy";
      const title = scope.document.createElement("strong");
      title.textContent = "Auto";
      const hint = scope.document.createElement("small");
      hint.textContent = "Best model for each message";
      copy.append(title, hint);
      const prefs = scope.document.createElement("span");
      prefs.className = "model-auto-prefs";
      prefs.setAttribute("role", "radiogroup");
      prefs.setAttribute("aria-label", "Auto mode leans toward");
      const preference = readAutoPreference();
      [["economy", "Cheaper", "Prefer free and cheaper models"], ["balanced", "Balanced", "Best value for each task"], ["quality", "Smarter", "Top models, higher cost"]].forEach(([value, label, tip]) => {
        const button = scope.document.createElement("button");
        button.type = "button";
        button.dataset.autoPreference = value;
        button.setAttribute("role", "radio");
        button.setAttribute("aria-checked", String(preference === value));
        button.title = tip;
        button.textContent = label;
        prefs.appendChild(button);
      });
      prefs.dataset.active = preference;
      li.append(glyph, copy);
      // How Auto weighs cost only matters once Auto is chosen.
      if (native.value === "auto") li.appendChild(prefs);
      return li;
    }
    function renderOptions() {
      optionsList.replaceChildren();
      const query = search.value.trim().toLowerCase();
      if (activeMode === "chat" && (!query || "auto smart".includes(query))) optionsList.appendChild(renderAutoRow());
      const matching = Array.from(native.options).filter((opt) =>
        opt.value !== "auto" &&
        modeFor(opt.value) === activeMode &&
        opt.textContent.toLowerCase().includes(query),
      );
      const groups = new Map();
      matching.forEach((opt) => {
        const provider = providerFor(opt.value);
        if (!groups.has(provider)) groups.set(provider, []);
        groups.get(provider).push(opt);
      });
      const providerOrder = ["Gemini", "Claude", "OpenAI", "Qwen", "Llama", "Mistral", "MiniMax", "StepFun", "GLM", "NVIDIA Nemotron", "Gemma", "More models", "FLUX", "Leonardo", "DALL·E", "Kling"];
      Array.from(groups.entries()).sort((a, b) => providerOrder.indexOf(a[0]) - providerOrder.indexOf(b[0])).forEach(([provider, models]) => {
        const group = scope.document.createElement("li");
        group.className = "model-provider";
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", `${provider} models`);
        const heading = scope.document.createElement("button");
        heading.type = "button";
        heading.className = "model-provider-heading";
        heading.dataset.provider = provider;
        heading.setAttribute("aria-expanded", String(Boolean(query) || expandedProvider === provider));
        const icon = scope.document.createElement("img");
        // A mixed group shows a neutral mark rather than one member's logo.
        icon.src = provider === "More models" ? "/images/model-open.svg" : getModelIconSrc(models[0].value);
        icon.alt = "";
        const title = scope.document.createElement("span");
        title.textContent = provider;
        const count = scope.document.createElement("small");
        count.textContent = String(models.length);
        const chevron = scope.document.createElement("i");
        chevron.className = "fas fa-chevron-down";
        chevron.setAttribute("aria-hidden", "true");
        heading.append(icon, title, count, chevron);
        const children = scope.document.createElement("ul");
        children.className = "model-provider-options";
        children.hidden = !query && expandedProvider !== provider;
        models.sort((a, b) => Number(favorites.includes(b.value)) - Number(favorites.includes(a.value))).forEach((opt) => {
        const li = scope.document.createElement("li");
        li.dataset.value = opt.value;
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", String(opt.selected));
        li.tabIndex = 0;
        renderModelLabel(li, opt, true);
        const favorite = scope.document.createElement("button");
        favorite.type = "button";
        favorite.className = "model-favorite";
        favorite.dataset.favorite = opt.value;
        favorite.setAttribute("aria-label", favorites.includes(opt.value) ? `Remove ${opt.textContent} from favorites` : `Add ${opt.textContent} to favorites`);
        favorite.setAttribute("aria-pressed", String(favorites.includes(opt.value)));
        favorite.textContent = favorites.includes(opt.value) ? "★" : "☆";
        li.appendChild(favorite);
        if (opt.selected) li.classList.add("active");
        children.appendChild(li);
        });
        group.append(heading, children);
        optionsList.appendChild(group);
      });
      if (!matching.length && !optionsList.querySelector(".model-auto-row")) {
        const empty = scope.document.createElement("li");
        empty.className = "model-picker-empty";
        empty.textContent = activeMode === "video" && !query ? "Video models are coming soon" : "No compatible models found";
        optionsList.appendChild(empty);
      }
      modeTabs.forEach((tab) => tab.setAttribute("aria-selected", String(tab.dataset.mode === activeMode)));
      custom.querySelector(".model-picker-tabs").dataset.activeMode = activeMode;
    }
    const chosenModelKey = "genyxo:chat-model";
    try {
      const saved = scope.window.localStorage.getItem(chosenModelKey);
      if (saved && Array.from(native.options).some((opt) => opt.value === saved && modeFor(saved) === "chat")) {
        native.value = saved;
        activeMode = modeFor(saved);
        expandedProvider = providerFor(saved);
        native.dispatchEvent(new Event("change"));
      }
    } catch { /* Storage can be blocked; the default model stays. */ }
    renderOptions();
    const selected = native.options[native.selectedIndex];
    if (selected && current) renderModelLabel(current, selected);
    scope.listen(native, "change", () => {
      const option = native.options[native.selectedIndex];
      if (!option) return;
      // Chat models are remembered; image and video stay one-off choices.
      if (modeFor(option.value) === "chat") {
        try { scope.window.localStorage.setItem(chosenModelKey, option.value); } catch { /* Storage can be blocked. */ }
      }
      activeMode = modeFor(option.value);
      expandedProvider = providerFor(option.value);
      renderModelLabel(current, option);
      // Rebuild only once the menu has closed, so the open list never jumps.
      if (menu.classList.contains("is-closing")) scope.setTimeout(renderOptions, 180);
      else renderOptions();
    });
    let closeTimer = null;
    function closeOptions() {
      if (!menu.classList.contains("show") || menu.classList.contains("is-closing")) return;
      custom.setAttribute("aria-expanded", "false");
      // Let the exit animation play before the menu leaves the layout.
      menu.classList.add("is-closing");
      closeTimer = scope.setTimeout(() => {
        menu.classList.remove("show", "is-closing");
        closeTimer = null;
      }, scope.window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 170);
    }
    function openOptions() {
      if (closeTimer) { scope.window.clearTimeout(closeTimer); closeTimer = null; }
      menu.classList.remove("is-closing");
      menu.classList.add("show");
      custom.setAttribute("aria-expanded", "true");
    }
    // Expands one provider in place with a height animation instead of re-rendering the list.
    function toggleProvider(provider) {
      const reduced = scope.window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const animate = (list, open) => {
        const heading = list.previousElementSibling;
        heading.setAttribute("aria-expanded", String(open));
        list.getAnimations().forEach((animation) => animation.cancel());
        if (reduced) { list.hidden = !open; return; }
        if (open) {
          list.hidden = false;
          const height = list.scrollHeight;
          list.classList.add("is-entering");
          list.animate([{ height: "0px", opacity: 0 }, { height: `${height}px`, opacity: 1 }], { duration: 300, easing: "cubic-bezier(.22, 1, .36, 1)" })
            .finished.then(() => list.classList.remove("is-entering"), () => {});
        } else {
          const height = list.scrollHeight;
          list.animate([{ height: `${height}px`, opacity: 1 }, { height: "0px", opacity: 0 }], { duration: 220, easing: "cubic-bezier(.4, 0, .2, 1)" })
            .finished.then(() => { if (heading.getAttribute("aria-expanded") === "false") list.hidden = true; }, () => {});
        }
      };
      expandedProvider = expandedProvider === provider ? "" : provider;
      optionsList.querySelectorAll(".model-provider").forEach((group) => {
        const heading = group.querySelector("[data-provider]");
        const list = group.querySelector(".model-provider-options");
        const shouldOpen = heading.dataset.provider === expandedProvider;
        if ((heading.getAttribute("aria-expanded") === "true") !== shouldOpen) animate(list, shouldOpen);
      });
      const heading = Array.from(optionsList.querySelectorAll("[data-provider]")).find((item) => item.dataset.provider === expandedProvider);
      if (heading) {
        scope.setTimeout(() => optionsList.scrollTo({ top: optionsList.scrollTop + heading.getBoundingClientRect().top - optionsList.getBoundingClientRect().top - 4, behavior: reduced ? "auto" : "smooth" }), 60);
      }
    }
    scope.listen(custom, "click", (e) => {
      if (menu.contains(e.target)) return;
      e.stopPropagation();
      // A menu that is animating closed counts as closed, so a quick click reopens it.
      const isOpen = menu.classList.contains("show") && !menu.classList.contains("is-closing");
      if (isOpen) closeOptions();
      else openOptions();
    });
    modeTabs.forEach((tab) => scope.listen(tab, "click", (e) => {
      e.stopPropagation();
      activeMode = tab.dataset.mode;
      search.value = "";
      const first = Array.from(native.options).find((opt) => modeFor(opt.value) === activeMode);
      if (first) {
        native.value = first.value;
        renderModelLabel(current, first);
        native.dispatchEvent(new Event("change"));
      }
      renderOptions();
      openOptions();
    }));
    scope.listen(search, "click", (e) => e.stopPropagation());
    scope.listen(search, "input", renderOptions);
    scope.listen(optionsList, "click", (e) => {
      const preferenceButton = e.target.closest("[data-auto-preference]");
      if (preferenceButton) {
        e.stopPropagation();
        try { scope.window.localStorage.setItem(autoPreferenceKey, preferenceButton.dataset.autoPreference); } catch { /* Storage can be blocked. */ }
        const group = preferenceButton.parentElement;
        group.dataset.active = preferenceButton.dataset.autoPreference;
        group.querySelectorAll("button").forEach((button) => button.setAttribute("aria-checked", String(button === preferenceButton)));
        scope.document.dispatchEvent(new CustomEvent("genyxo:auto-preference", { detail: preferenceButton.dataset.autoPreference }));
        return;
      }
      const providerButton = e.target.closest("[data-provider]");
      if (providerButton) {
        e.stopPropagation();
        if (search.value.trim()) return;
        toggleProvider(providerButton.dataset.provider);
        return;
      }
      const favoriteButton = e.target.closest("[data-favorite]");
      if (favoriteButton) {
        e.stopPropagation();
        const value = favoriteButton.dataset.favorite;
        favorites = favorites.includes(value) ? favorites.filter((item) => item !== value) : [...favorites, value];
        try { scope.window.localStorage.setItem(favoriteKey, JSON.stringify(favorites)); } catch { /* Private browsing can disable storage. */ }
        renderOptions();
        return;
      }
      const li = e.target.closest("li");
      if (!li?.dataset.value) return;
      // The list re-renders after this click; without this the trigger would read it as a new open.
      e.stopPropagation();
      native.value = li.dataset.value;
      const selectedOption = Array.from(native.options).find(
        (opt) => opt.value === li.dataset.value,
      );
      if (current && selectedOption) renderModelLabel(current, selectedOption);
      optionsList
        .querySelectorAll("li")
        .forEach((n) => n.classList.remove("active"));
      li.classList.add("active");
      closeOptions();
      native.dispatchEvent(new Event("change"));
    });
    scope.listen(optionsList, "keydown", (e) => {
      if ((e.key === "Enter" || e.key === " ") && e.target.closest("li[data-value]")) {
        e.preventDefault();
        e.target.click();
      }
    });
    scope.document.addEventListener("click", (e) => {
      if (!custom.contains(e.target) && !optionsList.contains(e.target))
        closeOptions();
    });
    scope.listen(custom, "keydown", (e) => {
      if (menu.contains(e.target)) return;
      const items = Array.from(optionsList.querySelectorAll("li[data-value]"));
      const idx = items.findIndex((it) => it.classList.contains("active"));
      if (e.key === "ArrowDown") {
        const next = items[Math.min(items.length - 1, Math.max(0, idx + 1))];
        if (next) next.click();
        e.preventDefault();
      } else if (e.key === "ArrowUp") {
        const prev = items[Math.max(0, idx - 1)];
        if (prev) prev.click();
        e.preventDefault();
      } else if (e.key === "Enter" || e.key === " ") {
        const isOpen = menu.classList.contains("show");
        if (!isOpen) openOptions();
        else closeOptions();
        e.preventDefault();
      } else if (e.key === "Escape") {
        closeOptions();
      }
    });
  })();
  scope.window.addEventListener("load", () => {
    const urlParams = new URLSearchParams(scope.window.location.search);
    const searchQuery = urlParams.get("q");
    if (searchQuery && userInput) {
      userInput.value = searchQuery;
      scope.setTimeout(() => {
        sendMessage();
      }, 500);
    }
  });
  scope.document.addEventListener("DOMContentLoaded", () => {
    if (scope.window.i18n && typeof scope.window.i18n.init === "function") {
      scope.window.i18n.init().then(initChat);
    } else {
      return initChat();
    }
  });
  scope.document.addEventListener("DOMContentLoaded", () => {
    const savedModel = localStorage.getItem("selectedAIModel");
    if (savedModel) {
      // Знаходиш свій select по ID
      const selectBox = scope.document.getElementById("yourChatSelectId");
      if (selectBox) {
        selectBox.value = savedModel;
        // Викликаємо change, щоб чат оновився
        selectBox.dispatchEvent(new Event("change"));
      }
      // Очищаємо пам'ять
      localStorage.removeItem("selectedAIModel");
    }
  });

  // Редактор та передперегляд зображень в інпуті
  scope.document.addEventListener("DOMContentLoaded", () => {
    const modal = scope.document.getElementById("imageEditorModal");
    const canvas = scope.document.getElementById("editorCanvas");
    const ctx = canvas.getContext("2d");
    const closeBtn = scope.document.getElementById("editorCloseBtn");
    const undoBtn = scope.document.getElementById("editorUndoBtn");
    const redoBtn = scope.document.getElementById("editorRedoBtn");
    const saveBtn = scope.document.getElementById("editorSaveBtn");
    const toolBrush = scope.document.getElementById("toolBrush");
    const toolText = scope.document.getElementById("toolText");
    const colorPicker = scope.document.getElementById("editorColorPicker");
    const colorPresets = scope.document.querySelectorAll(".color-preset");
    const brushSizeInput = scope.document.getElementById("brushSize");
    const canvasContainer = scope.document.querySelector(".canvas-container");
    let currentTool = "brush"; // 'brush' або 'text'
    let currentColor = "#ff0000";
    let brushSize = 6;
    let isDrawing = false;
    let originalImage = null;
    let targetPreviewImg = null; // Зберігає посилання на DOM-елемент мініатюри в інпуті
    let targetFileIndex = null;

    // Стек історії (Undo/Redo)
    let historyStack = [];
    let undoIndex = -1;

    // Обробка палітри кольорів
    colorPresets.forEach((preset) => {
      scope.listen(preset, "click", () => {
        colorPresets.forEach((p) => p.classList.remove("active"));
        preset.classList.add("add", "active");
        currentColor = preset.getAttribute("data-color");
        colorPicker.value = currentColor;
        colorPicker.parentElement.style.borderColor = currentColor;
      });
    });
    scope.listen(colorPicker, "input", (e) => {
      currentColor = e.target.value;
      colorPicker.parentElement.style.borderColor = currentColor;
      colorPresets.forEach((p) => p.classList.remove("active"));
    });

    // Перемикання інструментів
    scope.listen(toolBrush, "click", () => {
      currentTool = "brush";
      toolBrush.classList.add("active");
      toolText.classList.remove("active");
    });
    scope.listen(toolText, "click", () => {
      currentTool = "text";
      toolText.classList.add("active");
      toolBrush.classList.remove("active");
    });
    scope.listen(brushSizeInput, "input", (e) => {
      brushSize = parseInt(e.target.value);
    });

    // --- ГОЛОВНА ФУНКЦІЯ: ВІДКРИТТЯ РЕДАКТОРА ---
    scope.window.openImageEditor = function (imgSrc, sourceImgElement, index) {
      targetPreviewImg = sourceImgElement;
      targetFileIndex = index;
      modal.style.display = "flex";
      originalImage = new Image();
      originalImage.crossOrigin = "anonymous"; // Запобігає проблемам з CORS
      originalImage.src = imgSrc;
      originalImage.onload = () => {
        // Встановлюємо внутрішню роздільну здатність полотна рівною реальному фото
        canvas.width = originalImage.naturalWidth;
        canvas.height = originalImage.naturalHeight;

        // Малюємо базове зображення
        ctx.drawImage(originalImage, 0, 0);

        // Очищення стеку історії
        historyStack = [];
        undoIndex = -1;
        saveState(); // Записуємо початковий нульовий крок
      };
    };

    // Збереження знімка стану (Snapshot)
    function saveState() {
      if (undoIndex < historyStack.length - 1) {
        historyStack = historyStack.slice(0, undoIndex + 1);
      }
      const state = ctx.getImageData(0, 0, canvas.width, canvas.height);
      historyStack.push(state);
      undoIndex++;
      updateHistoryControls();
    }
    function updateHistoryControls() {
      undoBtn.disabled = undoIndex <= 0;
      redoBtn.disabled = undoIndex >= historyStack.length - 1;
      undoBtn.style.opacity = undoBtn.disabled ? "0.3" : "1";
      redoBtn.style.opacity = redoBtn.disabled ? "0.3" : "1";
    }
    scope.listen(undoBtn, "click", () => {
      if (undoIndex > 0) {
        undoIndex--;
        ctx.putImageData(historyStack[undoIndex], 0, 0);
        updateHistoryControls();
      }
    });
    scope.listen(redoBtn, "click", () => {
      if (undoIndex < historyStack.length - 1) {
        undoIndex++;
        ctx.putImageData(historyStack[undoIndex], 0, 0);
        updateHistoryControls();
      }
    });

    // Корекція координат миші/тача відносно оригінального масштабу матриці canvas
    function getCanvasCoordinates(e) {
      const rect = canvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      const x = ((clientX - rect.left) / rect.width) * canvas.width;
      const y = ((clientY - rect.top) / rect.height) * canvas.height;
      return {
        x,
        y,
        relativeX: clientX - rect.left,
        relativeY: clientY - rect.top,
      };
    }

    // --- МЕХАНІКА МАЛЮВАННЯ (ПЕНЗЕЛЬ) ---
    function startDrawing(e) {
      if (currentTool !== "brush") return;
      isDrawing = true;
      const coords = getCanvasCoordinates(e);
      ctx.beginPath();
      ctx.moveTo(coords.x, coords.y);
      ctx.lineTo(coords.x, coords.y);
      ctx.strokeStyle = currentColor;
      ctx.lineWidth =
        brushSize * (canvas.width / canvas.getBoundingClientRect().width); // Адаптивна товщина лінії
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
    }
    function draw(e) {
      if (!isDrawing || currentTool !== "brush") return;
      e.preventDefault();
      const coords = getCanvasCoordinates(e);
      ctx.lineTo(coords.x, coords.y);
      ctx.stroke();
    }
    function stopDrawing() {
      if (isDrawing) {
        isDrawing = false;
        ctx.closePath();
        saveState();
      }
    }
    scope.listen(canvas, "mousedown", startDrawing);
    scope.listen(canvas, "mousemove", draw);
    scope.window.addEventListener("mouseup", stopDrawing);
    scope.listen(canvas, "touchstart", startDrawing, {
      passive: false,
    });
    scope.listen(canvas, "touchmove", draw, {
      passive: false,
    });
    scope.window.addEventListener("touchend", stopDrawing);

    // --- МЕХАНІКА ТЕКСТУ (КЛІК ТА ВВЕДЕННЯ) ---
    scope.listen(canvas, "click", (e) => {
      if (currentTool !== "text") return;
      if (scope.document.querySelector(".canvas-text-input")) return; // Тільки один інпут одночасно

      const coords = getCanvasCoordinates(e);
      const rect = canvas.getBoundingClientRect();
      const input = scope.document.createElement("input");
      input.type = "text";
      input.className = "canvas-text-input";

      // Розрахунок відображуваного розміру шрифту в редакторі
      const scale = rect.width / canvas.width;
      const calculatedSize = Math.max(14, brushSize * 3.5 * scale);
      input.style.left = `${coords.relativeX + canvas.offsetLeft}px`;
      input.style.top = `${coords.relativeY + canvas.offsetTop}px`;
      input.style.fontSize = `${calculatedSize}px`;
      input.style.color = currentColor;
      canvasContainer.appendChild(input);
      input.focus();
      function commitText() {
        const val = input.value.trim();
        if (val) {
          ctx.fillStyle = currentColor;
          const realFontSize = brushSize * 3.5;
          ctx.font = `bold ${realFontSize}px sans-serif`;
          ctx.textBaseline = "top";
          ctx.fillText(val, coords.x, coords.y);
          saveState();
        }
        input.remove();
      }
      scope.listen(input, "keydown", (ev) => {
        if (ev.key === "Enter") commitText();
        if (ev.key === "Escape") input.remove();
      });
      scope.listen(input, "blur", commitText);
    });

    // ЗАКРИТТЯ БЕЗ ЗБЕРЕЖЕННЯ
    scope.listen(closeBtn, "click", () => {
      modal.style.display = "none";
      const activeInput = scope.document.querySelector(".canvas-text-input");
      if (activeInput) activeInput.remove();
    });

    // --- ФІКСАЦІЯ ЗМІН ТА ОНОВЛЕННЯ В ЧАТІ ---
    scope.listen(saveBtn, "click", () => {
      const finalDataUrl = canvas.toDataURL("image/png");
      if (targetPreviewImg) {
        // Змінюємо src у нашої маленької мініатюри в інпуті
        targetPreviewImg.src = finalDataUrl;

        // Зберігаємо також у спеціальний кастомний дата-атрибут
        if (
          typeof targetFileIndex !== "undefined" &&
          targetFileIndex !== null &&
          scope.window.attachedFiles
        ) {
          // Перетворюємо намальований canvas назад у справжній файл
          scope
            .fetch(finalDataUrl)
            .then((res) => res.blob())
            .then((blob) => {
              // Беремо ім'я старого файлу
              const originalFile = scope.window.attachedFiles[targetFileIndex];
              const fileName = originalFile
                ? originalFile.name
                : "edited_image.png";

              // Створюємо новий файл з малюнками і замінюємо його в масиві
              const editedFile = new File([blob], fileName, {
                type: "image/png",
              });
              scope.window.attachedFiles[targetFileIndex] = editedFile;
            });
        }
      }
      modal.style.display = "none";
    });

    // Додаємо підтримку гарячих клавіш Ctrl+Z / Ctrl+Y всередині модалки
    scope.window.addEventListener("keydown", (e) => {
      if (modal.style.display === "flex") {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          undoBtn.click();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
          e.preventDefault();
          redoBtn.click();
        }
      }
    });
  });

  // Конвертируем файл в Base64
  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        // Отсекаем префикс "data:image/png;base64," и берем только саму строку
        const base64String = reader.result.split(",")[1];
        resolve(base64String);
      };
      reader.onerror = (error) => reject(error);
    });
  }
  Object.defineProperty(context, "currentChatId", {
    configurable: true,
    get: () => currentChatId,
    set: (value) => {
      currentChatId = value;
    },
  });
  Object.defineProperty(context, "conversations", {
    configurable: true,
    get: () => conversations,
    set: (value) => {
      conversations = value;
    },
  });
  Object.defineProperty(context, "_scrollPending", {
    configurable: true,
    get: () => _scrollPending,
    set: (value) => {
      _scrollPending = value;
    },
  });
  Object.defineProperty(context, "MAX_INLINE_BASE64_LENGTH", {
    configurable: true,
    get: () => MAX_INLINE_BASE64_LENGTH,
  });
  Object.defineProperty(context, "DOM", { configurable: true, get: () => DOM });
  Object.defineProperty(context, "chatBox", {
    configurable: true,
    get: () => chatBox,
  });
  Object.defineProperty(context, "welcomeScreen", {
    configurable: true,
    get: () => welcomeScreen,
  });
  Object.defineProperty(context, "userInput", {
    configurable: true,
    get: () => userInput,
  });
  Object.defineProperty(context, "sendBtn", {
    configurable: true,
    get: () => sendBtn,
  });
  Object.defineProperty(context, "modelSelect", {
    configurable: true,
    get: () => modelSelect,
  });
  Object.defineProperty(context, "historyList", {
    configurable: true,
    get: () => historyList,
  });
  Object.defineProperty(context, "navAvatarImg", {
    configurable: true,
    get: () => navAvatarImg,
  });
  Object.defineProperty(context, "toggleBtn", {
    configurable: true,
    get: () => toggleBtn,
  });
  Object.defineProperty(context, "sidebar", {
    configurable: true,
    get: () => sidebar,
  });
  Object.defineProperty(context, "sidebarOverlay", {
    configurable: true,
    get: () => sidebarOverlay,
  });
  Object.defineProperty(context, "TEXT_FILE_EXTENSIONS", {
    configurable: true,
    get: () => TEXT_FILE_EXTENSIONS,
  });
  Object.defineProperty(context, "EXTENSION_MIME_TYPES", {
    configurable: true,
    get: () => EXTENSION_MIME_TYPES,
  });
  Object.defineProperty(context, "updateUrl", {
    configurable: true,
    get: () => updateUrl,
  });
  Object.defineProperty(context, "toggleChatView", {
    configurable: true,
    get: () => toggleChatView,
  });
  Object.defineProperty(context, "scrollToBottom", {
    configurable: true,
    get: () => scrollToBottom,
  });
  Object.defineProperty(context, "showModal", {
    configurable: true,
    get: () => showModal,
  });
  Object.defineProperty(context, "renameChat", {
    configurable: true,
    get: () => renameChat,
  });
  Object.defineProperty(context, "deleteChat", {
    configurable: true,
    get: () => deleteChat,
  });
  Object.defineProperty(context, "initHistoryListEvents", {
    configurable: true,
    get: () => initHistoryListEvents,
  });
  Object.defineProperty(context, "renderHistoryList", {
    configurable: true,
    get: () => renderHistoryList,
  });
  Object.defineProperty(context, "addConversationToHistory", {
    configurable: true,
    get: () => addConversationToHistory,
  });
  Object.defineProperty(context, "startNewChat", {
    configurable: true,
    get: () => startNewChat,
  });
  Object.defineProperty(context, "getAttachmentExtension", {
    configurable: true,
    get: () => getAttachmentExtension,
  });
  Object.defineProperty(context, "inferAttachmentMime", {
    configurable: true,
    get: () => inferAttachmentMime,
  });
  Object.defineProperty(context, "getAttachmentMime", {
    configurable: true,
    get: () => getAttachmentMime,
  });
  Object.defineProperty(context, "getAttachmentName", {
    configurable: true,
    get: () => getAttachmentName,
  });
  Object.defineProperty(context, "getAttachmentSize", {
    configurable: true,
    get: () => getAttachmentSize,
  });
  Object.defineProperty(context, "getAttachmentImageSrc", {
    configurable: true,
    get: () => getAttachmentImageSrc,
  });
  Object.defineProperty(context, "isDocxFile", {
    configurable: true,
    get: () => isDocxFile,
  });
  Object.defineProperty(context, "isTextLikeFile", {
    configurable: true,
    get: () => isTextLikeFile,
  });
  Object.defineProperty(context, "textToBase64", {
    configurable: true,
    get: () => textToBase64,
  });
  Object.defineProperty(context, "base64ToText", {
    configurable: true,
    get: () => base64ToText,
  });
  Object.defineProperty(context, "blobToText", {
    configurable: true,
    get: () => blobToText,
  });
  Object.defineProperty(context, "inflateRawZipEntry", {
    configurable: true,
    get: () => inflateRawZipEntry,
  });
  Object.defineProperty(context, "findZipEndOfCentralDirectory", {
    configurable: true,
    get: () => findZipEndOfCentralDirectory,
  });
  Object.defineProperty(context, "readZipEntry", {
    configurable: true,
    get: () => readZipEntry,
  });
  Object.defineProperty(context, "docxXmlToText", {
    configurable: true,
    get: () => docxXmlToText,
  });
  Object.defineProperty(context, "extractDocxText", {
    configurable: true,
    get: () => extractDocxText,
  });
  Object.defineProperty(context, "canSendInlineToAI", {
    configurable: true,
    get: () => canSendInlineToAI,
  });
  Object.defineProperty(context, "resizeImageForVision", {
    configurable: true,
    get: () => resizeImageForVision,
  });
  Object.defineProperty(context, "buildAttachmentPayload", {
    configurable: true,
    get: () => buildAttachmentPayload,
  });
  Object.defineProperty(context, "getAttachmentIcon", {
    configurable: true,
    get: () => getAttachmentIcon,
  });
  Object.defineProperty(context, "getAttachmentKind", {
    configurable: true,
    get: () => getAttachmentKind,
  });
  Object.defineProperty(context, "getAttachmentDataUrl", {
    configurable: true,
    get: () => getAttachmentDataUrl,
  });
  Object.defineProperty(context, "ensureFileInspector", {
    configurable: true,
    get: () => ensureFileInspector,
  });
  Object.defineProperty(context, "getAttachmentPreviewText", {
    configurable: true,
    get: () => getAttachmentPreviewText,
  });
  Object.defineProperty(context, "openFileInspector", {
    configurable: true,
    get: () => openFileInspector,
  });

  Object.defineProperty(context, "buildCopyableUserMessage", {
    configurable: true,
    get: () => buildCopyableUserMessage,
  });
  Object.defineProperty(context, "copyTextToClipboard", {
    configurable: true,
    get: () => copyTextToClipboard,
  });
  Object.defineProperty(context, "showReviewToast", {
    configurable: true,
    get: () => showReviewToast,
  });
  Object.defineProperty(context, "escapeHtml", {
    configurable: true,
    get: () => escapeHtml,
  });
  Object.defineProperty(context, "getCodeLanguageFromClass", {
    configurable: true,
    get: () => getCodeLanguageFromClass,
  });
  Object.defineProperty(context, "getCodeExtension", {
    configurable: true,
    get: () => getCodeExtension,
  });
  Object.defineProperty(context, "highlightCode", {
    configurable: true,
    get: () => highlightCode,
  });
  Object.defineProperty(context, "downloadTextFile", {
    configurable: true,
    get: () => downloadTextFile,
  });
  Object.defineProperty(context, "createCodeActionButton", {
    configurable: true,
    get: () => createCodeActionButton,
  });
  Object.defineProperty(context, "normalizeCodeLanguage", {
    configurable: true,
    get: () => normalizeCodeLanguage,
  });
  Object.defineProperty(context, "getCodeLanguageFromPre", {
    configurable: true,
    get: () => getCodeLanguageFromPre,
  });
  Object.defineProperty(context, "createHighlightedCodeBlock", {
    configurable: true,
    get: () => createHighlightedCodeBlock,
  });
  Object.defineProperty(context, "enhanceCodeBlocks", {
    configurable: true,
    get: () => enhanceCodeBlocks,
  });
  Object.defineProperty(context, "looksLikeRawCodeResponse", {
    configurable: true,
    get: () => looksLikeRawCodeResponse,
  });
  Object.defineProperty(context, "inferCodeLanguageFromText", {
    configurable: true,
    get: () => inferCodeLanguageFromText,
  });
  Object.defineProperty(context, "normalizeBotMarkdown", {
    configurable: true,
    get: () => normalizeBotMarkdown,
  });
  Object.defineProperty(context, "renderMarkdownInto", {
    configurable: true,
    get: () => renderMarkdownInto,
  });
  Object.defineProperty(context, "getPreviousUserMessage", {
    configurable: true,
    get: () => getPreviousUserMessage,
  });
  Object.defineProperty(context, "ensureReasoningPanel", {
    configurable: true,
    get: () => ensureReasoningPanel,
  });
  Object.defineProperty(context, "openReasoningPanel", {
    configurable: true,
    get: () => openReasoningPanel,
  });
  Object.defineProperty(context, "getModelIconSrc", {
    configurable: true,
    get: () => getModelIconSrc,
  });
  Object.defineProperty(context, "getModelProviderName", {
    configurable: true,
    get: () => getModelProviderName,
  });
  Object.defineProperty(context, "appendMessage", {
    configurable: true,
    get: () => appendMessage,
  });
  Object.defineProperty(context, "selectChat", {
    configurable: true,
    get: () => selectChat,
  });
  Object.defineProperty(context, "loadConversations", {
    configurable: true,
    get: () => loadConversations,
  });
  Object.defineProperty(context, "adjustHeight", {
    configurable: true,
    get: () => adjustHeight,
  });
  Object.defineProperty(context, "useSuggestion", {
    configurable: true,
    get: () => useSuggestion,
  });
  Object.defineProperty(context, "regenerateBotMessage", {
    configurable: true,
    get: () => regenerateBotMessage,
  });
  Object.defineProperty(context, "sendMessage", {
    configurable: true,
    get: () => sendMessage,
  });
  Object.defineProperty(context, "startVideoPolling", {
    configurable: true,
    get: () => startVideoPolling,
  });

  Object.defineProperty(context, "initChat", {
    configurable: true,
    get: () => initChat,
  });
  Object.defineProperty(context, "newChatBtn", {
    configurable: true,
    get: () => newChatBtn,
  });
  Object.defineProperty(context, "fileToBase64", {
    configurable: true,
    get: () => fileToBase64,
  });
  scope.expose("updateUrl", updateUrl);
  scope.expose("toggleChatView", toggleChatView);
  scope.expose("scrollToBottom", scrollToBottom);
  scope.expose("showModal", showModal);
  scope.expose("renameChat", renameChat);
  scope.expose("deleteChat", deleteChat);
  scope.expose("initHistoryListEvents", initHistoryListEvents);
  scope.expose("renderHistoryList", renderHistoryList);
  scope.expose("addConversationToHistory", addConversationToHistory);
  scope.expose("startNewChat", startNewChat);
  scope.expose("getAttachmentExtension", getAttachmentExtension);
  scope.expose("inferAttachmentMime", inferAttachmentMime);
  scope.expose("getAttachmentMime", getAttachmentMime);
  scope.expose("getAttachmentName", getAttachmentName);
  scope.expose("getAttachmentSize", getAttachmentSize);
  scope.expose("getAttachmentImageSrc", getAttachmentImageSrc);
  scope.expose("isDocxFile", isDocxFile);
  scope.expose("isTextLikeFile", isTextLikeFile);
  scope.expose("textToBase64", textToBase64);
  scope.expose("base64ToText", base64ToText);
  scope.expose("blobToText", blobToText);
  scope.expose("inflateRawZipEntry", inflateRawZipEntry);
  scope.expose("findZipEndOfCentralDirectory", findZipEndOfCentralDirectory);
  scope.expose("readZipEntry", readZipEntry);
  scope.expose("docxXmlToText", docxXmlToText);
  scope.expose("extractDocxText", extractDocxText);
  scope.expose("canSendInlineToAI", canSendInlineToAI);
  scope.expose("resizeImageForVision", resizeImageForVision);
  scope.expose("buildAttachmentPayload", buildAttachmentPayload);
  scope.expose("getAttachmentIcon", getAttachmentIcon);
  scope.expose("getAttachmentKind", getAttachmentKind);
  scope.expose("getAttachmentDataUrl", getAttachmentDataUrl);
  scope.expose("ensureFileInspector", ensureFileInspector);
  scope.expose("getAttachmentPreviewText", getAttachmentPreviewText);
  scope.expose("openFileInspector", openFileInspector);

  scope.expose("buildCopyableUserMessage", buildCopyableUserMessage);
  scope.expose("copyTextToClipboard", copyTextToClipboard);
  scope.expose("showReviewToast", showReviewToast);
  scope.expose("escapeHtml", escapeHtml);
  scope.expose("getCodeLanguageFromClass", getCodeLanguageFromClass);
  scope.expose("getCodeExtension", getCodeExtension);
  scope.expose("highlightCode", highlightCode);
  scope.expose("downloadTextFile", downloadTextFile);
  scope.expose("createCodeActionButton", createCodeActionButton);
  scope.expose("normalizeCodeLanguage", normalizeCodeLanguage);
  scope.expose("getCodeLanguageFromPre", getCodeLanguageFromPre);
  scope.expose("createHighlightedCodeBlock", createHighlightedCodeBlock);
  scope.expose("enhanceCodeBlocks", enhanceCodeBlocks);
  scope.expose("looksLikeRawCodeResponse", looksLikeRawCodeResponse);
  scope.expose("inferCodeLanguageFromText", inferCodeLanguageFromText);
  scope.expose("normalizeBotMarkdown", normalizeBotMarkdown);
  scope.expose("renderMarkdownInto", renderMarkdownInto);
  scope.expose("getPreviousUserMessage", getPreviousUserMessage);
  scope.expose("ensureReasoningPanel", ensureReasoningPanel);
  scope.expose("openReasoningPanel", openReasoningPanel);
  scope.expose("getModelIconSrc", getModelIconSrc);
  scope.expose("getModelProviderName", getModelProviderName);
  scope.expose("appendMessage", appendMessage);
  scope.expose("selectChat", selectChat);
  scope.expose("loadConversations", loadConversations);
  scope.expose("adjustHeight", adjustHeight);
  scope.expose("useSuggestion", useSuggestion);
  scope.expose("regenerateBotMessage", regenerateBotMessage);
  scope.expose("sendMessage", sendMessage);
  scope.expose("startVideoPolling", startVideoPolling);

  scope.expose("initChat", initChat);
  scope.expose("fileToBase64", fileToBase64);
  // Gemini Live calls: the reply streams into a bubble while it is spoken, and each
  // finished exchange is saved to this chat (creating it on the first turn).
  let liveTurn = null;
  let liveSaving = Promise.resolve();
  function ensureLiveTurn(user) {
    if (liveTurn) return liveTurn;
    if (!currentChatId) toggleChatView(true);
    const userBubble = user ? appendMessage("user", user) : null;
    const botBubble = appendMessage("bot", "");
    setAnswer(botBubble, { status: "streaming", voice: true });
    const content = botBubble.querySelector(".message-content") || botBubble;
    liveTurn = { userBubble, botBubble, renderer: createStreamingMarkdownRenderer(content, scrollToBottom), markdown: "" };
    return liveTurn;
  }
  scope.listen(scope.document, "genyxo:voice-live", (event) => {
    const detail = event.detail || {};
    const markdown = String(detail.markdown || "");
    const user = String(detail.user || "").trim();
    if (detail.type === "reply" && markdown) {
      const turn = ensureLiveTurn(user);
      turn.markdown = markdown;
      turn.botBubble._botText = markdown;
      turn.botBubble._messageText = markdown;
      turn.renderer.update(markdown);
      return;
    }
    if (detail.type !== "turn" || !markdown) return;
    const turn = ensureLiveTurn(user);
    liveTurn = null;
    turn.botBubble._botText = markdown;
    turn.botBubble._messageText = markdown;
    turn.renderer.flush(markdown);
    setAnswer(turn.botBubble, { status: "idle" });
    attachCanvasCard(turn.botBubble, markdown, false);
    // Saved one after another so the first turn's new chat id reaches the next.
    liveSaving = liveSaving.then(async () => {
      try {
        const response = await scope.fetch(`${context.API_BASE_URL}/chat/voice/turn`, {
          method: "POST",
          headers: { Authorization: `Bearer ${context.token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ conversationId: currentChatId || undefined, projectId: !currentChatId && activeProjectId ? activeProjectId : undefined, user, assistant: markdown }),
        });
        const saved = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(saved.message || `Saving failed (${response.status})`);
        if (saved.messageId) setAnswer(turn.botBubble, { messageId: String(saved.messageId) });
        const userKey = turn.userBubble && messageList.keyOf(turn.userBubble);
        if (saved.userMessageId && userKey) messageList.updateUser(userKey, { messageId: String(saved.userMessageId) });
        if (saved.conversationId && !currentChatId) {
          currentChatId = saved.conversationId;
          updateUrl(saved.conversationId);
          addConversationToHistory({ id: currentChatId, title: saved.conversationTitle || "New chat", model: "google/gemini-3.8-live" });
          if (context.workspaceManaged)
            scope.fetch(`${context.API_BASE_URL}/chat/workspace/conversations/${saved.conversationId}/title-generation`, { method: "POST", headers: { Authorization: `Bearer ${context.token}`, "Content-Type": "application/json" }, body: "{}" }).then(() => scope.document.dispatchEvent(new CustomEvent("genyxo:workspace-refresh"))).catch(() => {});
        }
        if (context.workspaceManaged) scope.document.dispatchEvent(new CustomEvent("genyxo:workspace-refresh"));
      } catch (error) {
        context.showToast?.("This voice reply couldn't be saved to the chat.", "error");
        console.warn(error);
      }
    });
  });
  // Credits spent outside a chat turn (canvas edits) update the balance too.
  scope.listen(scope.document, "genyxo:balance", (event) => {
    if (typeof event.detail === "number") context.updateBalanceUI?.(event.detail);
  });
  if (context.workspaceManaged) {
    scope.listen(scope.document, "genyxo:workspace-data", (event) => {
      conversations = event.detail.conversations || [];
      projects = event.detail.projects || [];
      setActiveProject(activeProjectId);
    });
    // React can send these from inside an effect, where the message list
    // cannot commit synchronously; each one starts on the next microtask.
    scope.listen(scope.document, "genyxo:workspace-select", async (event) => {
      await null;
      await selectChat(event.detail.id);
      setActiveProject(event.detail.projectId);
      publishWorkspaceState();
    });
    scope.listen(scope.document, "genyxo:generation-finished", async (event) => {
      await null;
      const id = event.detail?.id;
      if (!id || String(currentChatId) !== String(id) || activeSendController) return;
      currentChatId = null;
      selectChat(id);
    });
    scope.listen(scope.document, "genyxo:workspace-new", async (event) => {
      await null;
      startNewChat();
      setActiveProject(event.detail.projectId);
      publishWorkspaceState();
      scope.requestAnimationFrame(() => userInput?.focus());
    });
    scope.listen(scope.document, "genyxo:workspace-preset", (event) => { activePresetId = event.detail.presetId ?? null; });
    // "Try now" on the Plugins page suggests a prompt. The library can also attach
    // a file, and sends only when the person typed the question themselves.
    scope.listen(scope.document, "genyxo:composer-draft", (event) => {
      const draft = String(event.detail?.text || "").slice(0, 2000);
      const files = Array.isArray(event.detail?.files) ? event.detail.files.filter((file) => file instanceof scope.window.File) : [];
      if ((!draft && !files.length) || !userInput || userInput.disabled) return;
      if (files.length) {
        const attached = scope.window.attachedFiles || (scope.window.attachedFiles = []);
        attached.push(...files.slice(0, Math.max(0, 5 - attached.length)));
        scope.window.renderAllPreviews?.();
      }
      userInput.value = draft;
      userInput.dispatchEvent(new Event("input", { bubbles: true }));
      if (event.detail?.send === true && draft) { scope.requestAnimationFrame(() => sendMessage()); return; }
      scope.requestAnimationFrame(() => { userInput.focus(); userInput.setSelectionRange(draft.length, draft.length); });
    });
    scope.listen(scope.document, "genyxo:workspace-active-project", (event) => setActiveProject(event.detail.projectId));
    scope.cleanup(() => activeSendController?.abort());
  }
}
