// The open chat's message list: the single source of truth for which
// messages are shown and in what order. React renders the list
// (ui/MessageList.tsx); the chat controller changes it only through this
// store, never by inserting or removing message elements itself.
//
// Migration note: user messages are React components. Assistant answers and
// task runs are still built by the controller inside a row element React
// creates and owns ("legacy" rows); they move to React one by one.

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

export type LegacyRow = { kind: "legacy"; key: string };

export type MessageRow = UserRow | LegacyRow;

export type Placement = { at: "end" } | { at: "top" } | { after: string };

/** What user rows ask the controller to do; set once by the controller. */
export type UserMessageHandlers = {
  openAttachment(rowKey: string, index: number, imageSrc: string): void;
  editInComposer(text: string): void;
  copy(rowKey: string): void;
  resized(): void;
};

type Snapshot = { rows: readonly MessageRow[]; history: HistoryState };

class MessageListStore {
  private snapshot: Snapshot = { rows: [], history: "start" };
  private readonly listeners = new Set<() => void>();
  private readonly elements = new Map<string, HTMLElement>();
  private readonly keys = new WeakMap<HTMLElement, string>();
  private sequence = 0;
  handlers: UserMessageHandlers | null = null;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  /** A key for a message that has no server id yet. */
  newKey() {
    this.sequence += 1;
    return `local-${this.sequence}`;
  }

  add(row: MessageRow, placement: Placement = { at: "end" }) {
    const rows = this.snapshot.rows.filter((item) => item.key !== row.key);
    if ("after" in placement) {
      const index = rows.findIndex((item) => item.key === placement.after);
      rows.splice(index < 0 ? rows.length : index + 1, 0, row);
    } else if (placement.at === "top") rows.unshift(row);
    else rows.push(row);
    this.set({ rows });
  }

  update(key: string, patch: Partial<Omit<UserRow, "kind" | "key">>) {
    let changed = false;
    const rows = this.snapshot.rows.map((row) => {
      if (row.key !== key || row.kind !== "user") return row;
      changed = true;
      return { ...row, ...patch };
    });
    if (changed) this.set({ rows });
  }

  remove(key: string) {
    const rows = this.snapshot.rows.filter((row) => row.key !== key);
    if (rows.length !== this.snapshot.rows.length) this.set({ rows });
  }

  clear() {
    if (this.snapshot.rows.length) this.set({ rows: [] });
  }

  setHistory(history: HistoryState) {
    if (history !== this.snapshot.history) this.set({ history });
  }

  /** Called by React as row elements mount and unmount. */
  register(key: string, element: HTMLElement | null) {
    if (element) {
      this.elements.set(key, element);
      this.keys.set(element, key);
    } else this.elements.delete(key);
  }

  element(key: string) {
    return this.elements.get(key) || null;
  }

  keyOf(element: Element | null | undefined) {
    return element ? this.keys.get(element as HTMLElement) || null : null;
  }

  private set(patch: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((listener) => listener());
  }
}

export const messageList = new MessageListStore();
