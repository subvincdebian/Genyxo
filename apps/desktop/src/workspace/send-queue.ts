import type { Chat } from "./chat-state.ts";
import type { Draft } from "./chat-store.ts";

export type Queued = Readonly<{
  id: string;
  draft: Draft;
  model: string;
  phase: "waiting" | "stopping" | "sending" | "failed";
}>;
type Ports = Readonly<{
  chat: (
    key: string,
  ) => Pick<Chat, "active" | "stopping" | "messages" | "load"> | undefined;
  working: (key: string) => boolean;
  stop: (key: string) => Promise<void>;
  send: (key: string, item: Queued) => Promise<boolean>;
}>;

const none: readonly Queued[] = [];
const PAUSE = 150;

export class SendQueue {
  private readonly lists = new Map<string, readonly Queued[]>();
  private readonly listeners = new Set<() => void>();
  private readonly ports: Ports;
  private readonly makeId: () => string;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(ports: Ports, makeId: () => string = () => crypto.randomUUID()) {
    this.ports = ports;
    this.makeId = makeId;
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly get = (key: string): readonly Queued[] =>
    this.lists.get(key) ?? none;
  readonly any = () => this.lists.size > 0;
  readonly holds = (key: string) =>
    this.get(key).some((item) => item.phase !== "failed");

  add(key: string, draft: Draft, model: string) {
    this.set(key, [
      ...this.get(key),
      { id: this.makeId(), draft, model, phase: "waiting" },
    ]);
    this.wake();
  }

  take(key: string, id: string): Draft | null {
    const item = this.get(key).find((entry) => entry.id === id);
    if (!item || item.phase === "sending") return null;
    this.set(
      key,
      this.get(key).filter((entry) => entry !== item),
    );
    return item.draft;
  }

  hurry(key: string, id: string) {
    const list = this.get(key);
    const item = list.find((entry) => entry.id === id);
    if (!item || item.phase === "sending" || item.phase === "stopping") return;
    const rest = list
      .filter((entry) => entry !== item)
      .map((entry): Queued =>
        entry.phase === "stopping" ? { ...entry, phase: "waiting" } : entry,
      );
    const leaving = rest.filter((entry) => entry.phase === "sending");
    this.set(key, [
      ...leaving,
      { ...item, phase: "stopping" },
      ...rest.filter((entry) => entry.phase !== "sending"),
    ]);
    if (this.ports.chat(key)?.active) void this.ports.stop(key);
    this.wake();
  }

  clear() {
    this.lists.clear();
    this.emit();
  }

  readonly wake = () => {
    if (!this.lists.size || this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      Array.from(this.lists.keys()).forEach((key) => this.next(key));
    }, PAUSE);
  };

  private next(key: string) {
    const [item] = this.get(key);
    const chat = this.ports.chat(key);
    if (!item || !chat || chat.load === "loading") return;
    if (item.phase === "sending" || item.phase === "failed") return;
    if (item.phase === "stopping") {
      if (!chat.active) return void this.send(key, item);
      if (!chat.stopping) this.mark(key, item.id, "waiting");
      return;
    }
    const status = chat.messages.at(-1)?.status;
    if (this.ports.working(key) || status === "stopped" || status === "failed")
      return;
    void this.send(key, item);
  }

  private async send(key: string, item: Queued) {
    this.mark(key, item.id, "sending");
    try {
      if (await this.ports.send(key, item))
        this.set(
          key,
          this.get(key).filter((entry) => entry.id !== item.id),
        );
      else this.mark(key, item.id, "waiting");
    } catch {
      this.mark(key, item.id, "failed");
    }
    this.wake();
  }

  private mark(key: string, id: string, phase: Queued["phase"]) {
    this.set(
      key,
      this.get(key).map((entry) =>
        entry.id === id ? { ...entry, phase } : entry,
      ),
    );
  }

  private set(key: string, list: readonly Queued[]) {
    if (list.length) this.lists.set(key, list);
    else this.lists.delete(key);
    this.emit();
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}
