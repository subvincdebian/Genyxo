// The open chat's message list: the single source of truth for which
// messages are shown and in what order. React renders the list
// (ui/MessageList.tsx); the chat controller changes it only through this
// store, never by inserting or removing message elements itself.
//
// Migration note: user messages are React components. An assistant answer's
// frame (state, slots, actions, error, model) is React too; only the
// rendered markdown inside its .message-content still comes from the
// controller. Task runs are still built by the controller inside a row
// element React creates and owns ("legacy" rows).
import { flushSync } from "react-dom";
import type { Reasoning } from "./thinking";

export type HistoryState = "more" | "loading" | "start";

export type UserAttachment = {
  name: string;
  /** Inline preview for images; empty for other files. */
  imageSrc: string;
  /** Font Awesome classes for the file icon. */
  icon: string;
  kind: string;
  size: string;
};

export type UserRow = {
  kind: "user";
  key: string;
  messageId: string | null;
  text: string;
  attachments: UserAttachment[];
  /** Model class kept for styling parity with older markup. */
  modelClass: string;
  restored: boolean;
};

export type AssistantStatus = "idle" | "streaming" | "pending" | "failed";

export type AssistantRow = {
  kind: "assistant";
  key: string;
  messageId: string | null;
  /** The answer this one is an alternative to. */
  alternativeTo: string | null;
  /** Readable name of the model that wrote the answer (only for answers loaded with one). */
  model: string;
  /** The model family's mark, shown next to its name. */
  modelIcon: string;
  modelClass: string;
  restored: boolean;
  status: AssistantStatus;
  /** Spoken in a live voice call. */
  voice: boolean;
  rated: "like" | "dislike" | null;
  /** The step the model is on while it works. */
  activity: string | null;
  /** Places for Auto's route badge, the agent plan and the fact check (mounted by IntelligenceHost). */
  slots: { route: boolean; plan: boolean; factCheck: boolean };
  error: { title: string; detail: string } | null;
  /** How the model reached the answer: timed steps and its reasoning summary. */
  reasoning: Reasoning | null;
  /** A part of the answer being rewritten in place, or just rewritten. */
  revision: Revision | null;
};

export type Revision = {
  status: "working" | "done" | "failed";
  /** What was asked ("Shorter"), as the user saw it. */
  label: string;
  before?: string;
  after?: string;
  canUndo?: boolean;
  error?: string;
};

export type LegacyRow = { kind: "legacy"; key: string };

export type MessageRow = UserRow | AssistantRow | LegacyRow;

export type AnswerMenuAction = "reader" | "factcheck" | "canvas" | "listen" | "download" | "report" | "sources" | "reasoning";

export type Placement = { at: "end" } | { at: "top" } | { after: string };

/** What user rows ask the controller to do; set once by the controller. */
export type UserMessageHandlers = {
  openAttachment(rowKey: string, index: number, imageSrc: string): void;
  editInComposer(text: string): void;
  copy(rowKey: string): void;
  resized(): void;
};

/** What assistant answers ask the controller to do. */
export type AssistantMessageHandlers = {
  undoRevision(rowKey: string): void;
  dismissRevision(rowKey: string): void;
  rate(rowKey: string, value: "like" | "dislike"): void;
  alternative(rowKey: string): void;
  factCheck(rowKey: string): void;
  compare(rowKey: string): void;
  save(rowKey: string): void;
  copy(rowKey: string): void;
  menu(rowKey: string, action: AnswerMenuAction, item: HTMLElement): void;
  retry(rowKey: string): void;
  edit(rowKey: string): void;
};

type Snapshot = { rows: readonly MessageRow[]; history: HistoryState; latestKey: string | null; epoch: number };

class MessageListStore {
  private snapshot: Snapshot = { rows: [], history: "start", latestKey: null, epoch: 0 };
  private committedEpoch = -1;
  private readonly listeners = new Set<() => void>();
  private readonly elements = new Map<string, HTMLElement>();
  private readonly keys = new WeakMap<HTMLElement, string>();
  private sequence = 0;
  handlers: UserMessageHandlers | null = null;
  assistantHandlers: AssistantMessageHandlers | null = null;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Called by the list as it commits, with the epoch it rendered. */
  committed(epoch: number) {
    this.committedEpoch = epoch;
  }

  /**
   * Resolves once React commits the list synchronously again. Rows are added
   * with flushSync and used at once, but while the page is still starting (the
   * list not yet mounted, or React holding a commit under load) a flush can
   * render nothing. Callers that add many rows wait here first.
   */
  async committable(timeoutMs = 4000) {
    const until = performance.now() + timeoutMs;
    for (;;) {
      flushSync(() => this.set({ epoch: this.snapshot.epoch + 1 }));
      if (this.committedEpoch === this.snapshot.epoch || performance.now() > until) return;
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
  }

  getSnapshot = () => this.snapshot;

  /** A key for a message that has no server id yet. */
  newKey() {
    this.sequence += 1;
    return `local-${this.sequence}`;
  }

  /** `latest` makes an assistant answer the one marked as the newest. */
  add(row: MessageRow, placement: Placement = { at: "end" }, latest = false) {
    const rows = this.snapshot.rows.filter((item) => item.key !== row.key);
    if ("after" in placement) {
      const index = rows.findIndex((item) => item.key === placement.after);
      rows.splice(index < 0 ? rows.length : index + 1, 0, row);
    } else if (placement.at === "top") rows.unshift(row);
    else rows.push(row);
    this.set(latest ? { rows, latestKey: row.key } : { rows });
  }

  updateUser(key: string, patch: Partial<Omit<UserRow, "kind" | "key">>) {
    this.patch(key, "user", patch);
  }

  updateAssistant(key: string, patch: Partial<Omit<AssistantRow, "kind" | "key">>) {
    this.patch(key, "assistant", patch);
  }

  assistant(key: string) {
    const row = this.snapshot.rows.find((item) => item.key === key);
    return row?.kind === "assistant" ? row : null;
  }

  setLatest(key: string) {
    if (this.snapshot.latestKey !== key) this.set({ latestKey: key });
  }

  remove(key: string) {
    const rows = this.snapshot.rows.filter((row) => row.key !== key);
    if (rows.length !== this.snapshot.rows.length) this.set({ rows });
  }

  clear() {
    if (this.snapshot.rows.length || this.snapshot.latestKey) this.set({ rows: [], latestKey: null });
  }

  setHistory(history: HistoryState) {
    if (history !== this.snapshot.history) this.set({ history });
  }

  /** Called by React as a row element mounts. */
  register(key: string, element: HTMLElement) {
    this.elements.set(key, element);
    this.keys.set(element, key);
  }

  /**
   * Called as a row element unmounts. Only that element is forgotten: when the
   * chat page remounts (a route change), the old list can let go of a row after
   * the new list has already mounted the same row.
   */
  unregister(key: string, element: HTMLElement) {
    if (this.elements.get(key) === element) this.elements.delete(key);
  }

  element(key: string) {
    return this.elements.get(key) || null;
  }

  keyOf(element: Element | null | undefined) {
    return element ? this.keys.get(element as HTMLElement) || null : null;
  }

  private patch(key: string, kind: MessageRow["kind"], patch: object) {
    let changed = false;
    const rows = this.snapshot.rows.map((row) => {
      if (row.key !== key || row.kind !== kind) return row;
      changed = true;
      return { ...row, ...patch } as MessageRow;
    });
    if (changed) this.set({ rows });
  }

  private set(patch: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((listener) => listener());
  }
}

export const messageList = new MessageListStore();
