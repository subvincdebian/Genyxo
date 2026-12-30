import type { TurnEvent, TurnFile, TurnRequest } from "./api.ts";
import { routeFor } from "./model-choice.ts";
import {
  applyEvent,
  beginTurn,
  canReplay,
  creditBalance,
  dropFailedTurn,
  emptyChat,
  failTurn,
  fromStored,
  type Chat,
} from "./chat-state.ts";
import {
  noMarks,
  readFailure,
  type Conversation,
  type Marks,
  type StoredMessage,
} from "./contracts.ts";
import type { FileLink } from "./artifact-store.ts";
import type { ContextUsage } from "./context-usage.ts";
import type { Row } from "./values.ts";

export type ChatApi = Readonly<{
  messages: (
    id: number,
    before?: number,
  ) => Promise<{
    items: readonly StoredMessage[];
    hasMore: boolean;
    marks?: Marks;
  }>;
  stream: (turn: TurnRequest) => Promise<unknown>;
  stop: (clientRequestId: string) => Promise<unknown>;
}>;
export type Draft = Readonly<{
  text: string;
  files: readonly TurnFile[];
  mode: "search" | "research" | null;
  skill?: Readonly<{ id: number; name: string }> | null;
  quote?: string | null;
  disk?: boolean;
}>;
export const emptyDraft: Draft = { text: "", files: [], mode: null };

const FLUSH = 32;
const KEPT = 30;
export const HELPER = "agent-";

export class ChatStore {
  onSettled: (conversationId: number | null, isNew: boolean) => void = () => {};
  onBalance: (credits: number) => void = () => {};
  onReply: (chat: Chat) => void = () => {};
  onEnd: (chat: Chat) => void = () => {};
  onDraft: (key: string, draft: Draft) => void = () => {};
  onFile: (key: string, file: unknown) => void = () => {};
  private readonly api: ChatApi;
  private readonly makeId: () => string;
  private readonly chats = new Map<string, Chat>();
  private readonly evicted = new Map<
    string,
    Pick<Chat, "title" | "projectId"> & { conversationId: number }
  >();
  private readonly drafts = new Map<string, Draft>();
  private readonly listeners = new Set<() => void>();
  private readonly routes = new Map<string, { key: string; isNew: boolean }>();
  private readonly pending = new Map<string, string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: ReadonlySet<number> = new Set();

  constructor(api: ChatApi, makeId: () => string = () => crypto.randomUUID()) {
    this.api = api;
    this.makeId = makeId;
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly get = (key: string): Chat | undefined => this.chats.get(key);
  readonly known = (
    key: string,
  ): Pick<Chat, "conversationId" | "title"> | undefined =>
    this.chats.get(key) ?? this.evicted.get(key);
  readonly runningConversations = (): ReadonlySet<number> => this.running;
  readonly busy = () => [...this.chats.values()].some((chat) => chat.active);
  readonly draft = (key: string): Draft => this.drafts.get(key) ?? emptyDraft;

  saveDraft(key: string, draft: Draft) {
    if (
      draft.text ||
      draft.files.length ||
      draft.mode ||
      draft.skill ||
      draft.quote
    )
      this.drafts.set(key, draft);
    else this.drafts.delete(key);
    this.onDraft(key, draft);
  }

  unsaved(kept?: string): boolean {
    return (
      [...this.drafts].some(
        ([key, draft]) =>
          (key !== kept && draft.text.trim()) || draft.files.length,
      ) || [...this.chats.values()].some((chat) => chat.active)
    );
  }

  find(conversationId: number): string | undefined {
    for (const chat of this.chats.values())
      if (chat.conversationId === conversationId) return chat.key;
    return undefined;
  }

  create(projectId: number | null = null, scope = ""): string {
    for (const chat of scope === HELPER ? [] : this.chats.values())
      if (
        chat.conversationId === null &&
        !chat.messages.length &&
        chat.projectId === projectId &&
        (/^(?:code|side)-/.exec(chat.key)?.[0] ?? "") === scope
      )
        return chat.key;
    const key = scope + this.makeId();
    this.set(emptyChat(key, { projectId }));
    return key;
  }

  revive(key: string): string | null {
    if (this.chats.has(key)) return key;
    const old = this.evicted.get(key);
    if (!old) return null;
    const opened = this.find(old.conversationId);
    if (opened) return opened;
    this.evicted.delete(key);
    this.set(emptyChat(key, old));
    void this.load(key);
    return key;
  }

  open(conversation: Pick<Conversation, "id" | "title" | "projectId">): string {
    const opened = this.find(conversation.id);
    if (opened) {
      if (this.chats.get(opened)?.load === "failed") void this.load(opened);
      return opened;
    }
    const key = `c${conversation.id}`;
    this.set(
      emptyChat(key, {
        conversationId: conversation.id,
        title: conversation.title,
        projectId: conversation.projectId,
      }),
    );
    void this.load(key);
    return key;
  }

  async load(key: string): Promise<void> {
    const chat = this.chats.get(key);
    if (!chat?.conversationId || chat.load === "loading" || chat.active) return;
    this.update(key, (current) => ({ ...current, load: "loading" }));
    try {
      const page = await this.api.messages(chat.conversationId);
      this.update(key, (current) =>
        current.active
          ? { ...current, load: "ready" }
          : {
              ...current,
              messages: page.items.map(fromStored),
              context:
                [...page.items].reverse().find((item) => item.context)
                  ?.context ?? null,
              hasMore: page.hasMore,
              marks: page.marks ?? noMarks,
              load: "ready",
              request: null,
            },
      );
    } catch {
      this.update(key, (current) => ({ ...current, load: "failed" }));
    }
  }

  async loadOlder(key: string): Promise<void> {
    const chat = this.chats.get(key);
    const first = chat?.messages.find((message) => message.id !== null)?.id;
    if (!chat?.conversationId || !chat.hasMore || !first) return;
    const page = await this.api.messages(chat.conversationId, first);
    this.update(key, (current) => {
      const known = new Set(current.messages.map((message) => message.id));
      return {
        ...current,
        hasMore: page.hasMore,
        messages: [
          ...page.items
            .filter((message) => !known.has(message.id))
            .map(fromStored),
          ...current.messages,
        ],
      };
    });
  }

  rename(
    conversationId: number,
    patch: Partial<Pick<Chat, "title" | "projectId">>,
  ) {
    const key = this.find(conversationId);
    if (key) this.update(key, (current) => ({ ...current, ...patch }));
  }

  place(key: string, projectId: number | null) {
    this.update(key, (current) => ({ ...current, projectId }));
  }

  mark(key: string, change: (marks: Marks) => Marks) {
    this.update(key, (current) => ({
      ...current,
      marks: change(current.marks),
    }));
  }

  measure(conversationId: number, context: ContextUsage) {
    const key = this.find(conversationId);
    if (key) this.update(key, (current) => ({ ...current, context }));
  }

  remove(conversationId: number) {
    for (const [key, old] of this.evicted)
      if (old.conversationId === conversationId) this.evicted.delete(key);
    for (const chat of this.chats.values())
      if (chat.conversationId === conversationId) {
        if (chat.active) void this.stop(chat.key);
        this.chats.delete(chat.key);
        this.drafts.delete(chat.key);
      }
    this.emit();
  }

  clear() {
    this.chats.clear();
    this.evicted.clear();
    this.drafts.clear();
    this.routes.clear();
    this.pending.clear();
    this.emit();
  }

  send(
    key: string,
    input: Readonly<{
      message: string;
      model: string;
      files?: readonly TurnFile[];
      mode?: "search" | "research" | null;
      skillId?: number;
      file?: FileLink;
    }>,
  ): boolean {
    const chat = this.chats.get(key);
    if (!chat || chat.active) return false;
    this.start(chat, {
      message: input.message,
      model: input.model,
      clientRequestId: this.makeId(),
      ...(chat.conversationId ? { conversationId: chat.conversationId } : {}),
      ...(!chat.conversationId && chat.projectId
        ? { projectId: chat.projectId }
        : {}),
      ...(!chat.conversationId && input.skillId
        ? { presetId: input.skillId }
        : {}),
      ...(input.mode ? { mode: input.mode } : {}),
      ...routeFor(input.model),
      ...input.file,
      ...(input.files?.length ? { files: input.files } : {}),
    });
    return true;
  }

  retry(key: string) {
    const chat = this.chats.get(key);
    if (!chat || chat.active || !chat.request) return;
    const failed = chat.messages.at(-1)?.error;
    if (!failed) return;
    const { conversationId: _previous, presetId, ...request } = chat.request;
    const replay = canReplay(failed.code);
    this.start(dropFailedTurn(chat), {
      ...(replay ? chat.request : request),
      ...(!replay && chat.conversationId
        ? { conversationId: chat.conversationId }
        : {}),
      ...(!replay && !chat.conversationId && presetId ? { presetId } : {}),
      clientRequestId: replay ? chat.request.clientRequestId : this.makeId(),
    });
  }

  async stop(key: string): Promise<void> {
    const id = this.chats.get(key)?.active;
    if (!id) return;
    this.update(key, (chat) => ({ ...chat, stopping: true }));
    try {
      await this.api.stop(id);
    } catch {
      this.update(key, (chat) =>
        chat.active === id ? { ...chat, stopping: false } : chat,
      );
    }
  }

  readonly receive = ({ clientRequestId: id, event }: TurnEvent) => {
    if (!this.routes.has(id)) return;
    if (typeof event.token === "string" && typeof event.error !== "string") {
      this.pending.set(id, (this.pending.get(id) ?? "") + event.token);
      this.timer ??= setTimeout(this.flush, FLUSH);
      return;
    }
    this.flush();
    this.apply(id, event);
  };

  readonly flush = () => {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const tokens = [...this.pending];
    this.pending.clear();
    for (const [id, token] of tokens) this.apply(id, { token });
  };

  private apply(id: string, event: Row) {
    const route = this.routes.get(id);
    const chat = route && this.chats.get(route.key);
    if (!route || !chat) {
      this.routes.delete(id);
      return;
    }
    if (event.status === "file") {
      this.onFile(chat.key, event.file);
      return;
    }
    const balance = creditBalance(event);
    if (balance !== null) this.onBalance(balance);
    const next =
      event.status === "failed"
        ? failTurn(chat, id, readFailure(event).code, readFailure(event).detail)
        : applyEvent(chat, id, event);
    this.set(next);
    if (chat.conversationId === null && next.conversationId !== null)
      this.onSettled(next.conversationId, false);
    if (chat.active && !next.active) {
      this.routes.delete(id);
      this.onFile(chat.key, null);
      this.onSettled(next.conversationId, route.isNew);
      if (next.messages.at(-1)?.status === "done") this.onReply(next);
      this.onEnd(next);
    }
  }

  private start(chat: Chat, request: TurnRequest) {
    const id = request.clientRequestId;
    this.routes.set(id, {
      key: chat.key,
      isNew: chat.conversationId === null,
    });
    this.set(beginTurn(chat, request));
    void this.api.stream(request).catch((error: unknown) => {
      const failure = readFailure(error);
      this.flush();
      this.apply(id, {
        status: "failed",
        code: failure.code,
        message: failure.detail,
      });
    });
  }

  private update(key: string, change: (chat: Chat) => Chat) {
    const chat = this.chats.get(key);
    if (chat) this.set(change(chat));
  }

  private set(chat: Chat) {
    this.chats.delete(chat.key);
    this.chats.set(chat.key, chat);
    if (this.chats.size > KEPT)
      for (const old of this.chats.values())
        if (
          old.key !== chat.key &&
          old.conversationId !== null &&
          !old.active &&
          !this.drafts.has(old.key)
        ) {
          this.chats.delete(old.key);
          this.evicted.set(old.key, {
            conversationId: old.conversationId,
            title: old.title,
            projectId: old.projectId,
          });
          break;
        }
    this.emit();
  }

  private emit() {
    const running = new Set<number>();
    for (const chat of this.chats.values())
      if (chat.active && chat.conversationId !== null)
        running.add(chat.conversationId);
    if (
      running.size !== this.running.size ||
      [...running].some((id) => !this.running.has(id))
    )
      this.running = running;
    for (const listener of this.listeners) listener();
  }
}
