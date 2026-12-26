import {
  readArtifactId,
  readCard,
  readKind,
  titleOf,
  type Artifact,
  type ArtifactKind,
} from "./artifact-types.ts";
import { Failure, readFailure, type FailureCode } from "./contracts.ts";
import { isRow, text, type Row } from "./values.ts";

export type ArtifactApi = Readonly<{
  artifact: (id: string) => Promise<Artifact>;
  saveArtifact: (input: Row) => Promise<Artifact>;
  deleteArtifact: (id: string) => Promise<unknown>;
}>;
export type OpenFile = Readonly<{
  key: string;
  id: string | null;
  kind: ArtifactKind;
  title: string;
  content: string;
  revision: number;
  state: "loading" | "ready" | "failed" | "writing";
  saving: "saved" | "waiting" | "sending" | "failed";
  problem: FailureCode | null;
  epoch: number;
}>;
export type FileLink = Readonly<{
  artifactId?: string;
  artifactKind?: ArtifactKind;
}>;
type Writing = {
  key: string;
  before: string;
  text: string;
  shown: boolean;
  created: boolean;
};

const PAUSE = 900;
const PAINT = 120;

export class ArtifactStore {
  onOpen: (key: string, chat: string) => void = () => {};
  private readonly api: ArtifactApi;
  private readonly makeId: () => string;
  private readonly files = new Map<string, OpenFile>();
  private readonly links = new Map<string, string>();
  private readonly named = new Set<string>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly sending = new Map<string, Promise<void>>();
  private readonly writing = new Map<string, Writing>();
  private readonly listeners = new Set<() => void>();
  private readonly pulls = new Map<string, () => void>();
  private painter: ReturnType<typeof setTimeout> | null = null;

  constructor(
    api: ArtifactApi,
    makeId: () => string = () => crypto.randomUUID(),
  ) {
    this.api = api;
    this.makeId = makeId;
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly get = (key: string): OpenFile | undefined => this.files.get(key);
  readonly linked = (chat: string): OpenFile | undefined =>
    this.files.get(this.links.get(chat) ?? "");
  readonly unsaved = () =>
    [...this.files.values()].some(
      (file) => file.saving !== "saved" && file.content.trim(),
    );

  create(kind: ArtifactKind, chat: string | null): string {
    const empty = chat ? this.linked(chat) : undefined;
    if (empty && empty.id === null && empty.kind === kind && !empty.content)
      return empty.key;
    const key = this.makeId();
    this.set({
      key,
      id: null,
      kind,
      title: "",
      content: "",
      revision: 0,
      state: "ready",
      saving: "saved",
      problem: null,
      epoch: 0,
    });
    if (chat) this.link(chat, key);
    return key;
  }

  open(id: string, kind: ArtifactKind, title = ""): string {
    const known = [...this.files.values()].find((file) => file.id === id);
    if (known) {
      if (known.state === "failed") void this.reload(known.key);
      return known.key;
    }
    this.named.add(id);
    this.set({
      key: id,
      id,
      kind,
      title,
      content: "",
      revision: 0,
      state: "loading",
      saving: "saved",
      problem: null,
      epoch: 0,
    });
    void this.reload(id);
    return id;
  }

  async reload(key: string): Promise<void> {
    const file = this.files.get(key);
    if (!file?.id) return;
    this.patch(key, { state: "loading", problem: null });
    try {
      this.adopt(key, await this.api.artifact(file.id));
    } catch (error) {
      this.patch(key, { state: "failed", problem: readFailure(error).code });
    }
  }

  link(chat: string, key: string | null) {
    if (key) this.links.set(chat, key);
    else this.links.delete(chat);
    this.emit();
  }

  edit(
    key: string,
    change: Readonly<{ title?: string; content?: string }>,
    fresh = false,
  ) {
    const file = this.files.get(key);
    if (!file || file.state !== "ready") return;
    if (change.title !== undefined) this.named.add(key);
    const content = change.content ?? file.content;
    const title =
      change.title ??
      (this.named.has(key) ? file.title : titleOf(content, file.kind));
    if (content === file.content && title === file.title) return;
    this.set({
      ...file,
      title,
      content,
      saving: "waiting",
      epoch: fresh ? file.epoch + 1 : file.epoch,
    });
    this.later(key);
  }

  watch(key: string, pull: () => void) {
    this.pulls.set(key, pull);
    return () => {
      if (this.pulls.get(key) === pull) this.pulls.delete(key);
    };
  }

  async flush(key: string): Promise<void> {
    this.pulls.get(key)?.();
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
    await this.sending.get(key);
    const file = this.files.get(key);
    if (
      !file ||
      file.state !== "ready" ||
      file.saving === "saved" ||
      (!file.id && !file.content.trim())
    )
      return;
    const work = this.send(file).finally(() => this.sending.delete(key));
    this.sending.set(key, work);
    await work;
  }

  readonly flushAll = async () => {
    await Promise.all([...this.files.keys()].map((key) => this.flush(key)));
  };

  async forTurn(chat: string): Promise<FileLink> {
    const file = this.linked(chat);
    if (!file) return {};
    await this.flush(file.key);
    const { id, kind, content } = this.files.get(file.key) ?? file;
    if (id) return { artifactId: id };
    if (content.trim()) throw new Failure("offline");
    return { artifactKind: kind };
  }

  close(key: string) {
    void this.flush(key).then(() => {
      const file = this.files.get(key);
      if (!file || (file.saving !== "saved" && file.content.trim())) return;
      if ([...this.writing.values()].some((item) => item.key === key)) return;
      if ([...this.links.values()].includes(key) && file.id) return;
      this.drop(key);
    });
  }

  async erase(key: string): Promise<void> {
    clearTimeout(this.timers.get(key));
    await this.sending.get(key);
    const id = this.files.get(key)?.id;
    if (id) await this.api.deleteArtifact(id);
    this.drop(key);
  }

  refresh(id: string) {
    for (const file of this.files.values())
      if (file.id === id && file.saving === "saved") void this.reload(file.key);
  }

  forget(id: string) {
    for (const file of this.files.values())
      if (file.id === id) this.drop(file.key);
  }

  clear() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    if (this.painter) clearTimeout(this.painter);
    this.painter = null;
    this.timers.clear();
    this.files.clear();
    this.links.clear();
    this.named.clear();
    this.writing.clear();
    this.emit();
  }

  readonly receive = (chat: string, value: unknown) => {
    if (!isRow(value)) return this.settle(chat);
    if (value.phase === "start") return this.start(chat, value);
    const work = this.writing.get(chat);
    if (!work)
      return value.phase === "done" ? this.show(chat, value) : undefined;
    if (value.phase === "part") {
      work.text += text(value.text);
      this.painter ??= setTimeout(this.paint, PAINT);
      return;
    }
    if (value.phase === "done") void this.finish(chat, work, value.card);
  };

  private show(chat: string, value: Row) {
    const card = readCard(value.card);
    if (!card) return;
    const key = this.open(card.id, card.kind, card.title);
    this.link(chat, key);
    this.onOpen(key, chat);
  }

  private start(chat: string, value: Row) {
    this.settle(chat);
    const id = readArtifactId(value.id);
    const kind = readKind(value.kind);
    const created = value.action === "create";
    let key: string;
    if (created) {
      if (!kind) return;
      key = this.create(kind, chat);
      const file = this.files.get(key);
      if (file?.id || file?.content) {
        this.links.delete(chat);
        key = this.create(kind, chat);
      }
      this.named.add(key);
      this.patch(key, { title: text(value.title) });
    } else {
      const known = [...this.files.values()].find((file) => file.id === id);
      if (!known) return;
      key = known.key;
    }
    const before = this.files.get(key)?.content ?? "";
    this.writing.set(chat, {
      key,
      before,
      text: "",
      shown: value.action !== "patch",
      created,
    });
    this.link(chat, key);
    this.patch(key, { state: "writing" });
    this.onOpen(key, chat);
  }

  private readonly paint = () => {
    this.painter = null;
    for (const work of this.writing.values()) {
      const file = this.files.get(work.key);
      if (file && work.shown && work.text.trim() && file.content !== work.text)
        this.set({ ...file, content: work.text, epoch: file.epoch + 1 });
    }
  };

  private async finish(chat: string, work: Writing, value: unknown) {
    this.writing.delete(chat);
    const card = readCard(value);
    if (!card) return this.keep(work);
    this.patch(work.key, {
      id: card.id,
      title: card.title,
      ...(work.shown ? { content: work.text.trim() } : {}),
    });
    this.named.add(work.key);
    await this.reload(work.key);
  }

  private settle(chat: string) {
    const work = this.writing.get(chat);
    if (!work) return;
    this.writing.delete(chat);
    this.keep(work);
  }

  private keep(work: Writing) {
    const file = this.files.get(work.key);
    if (!file) return;
    const content = work.created ? work.text.trim() : work.before;
    this.set({
      ...file,
      content,
      state: "ready",
      saving: work.created && content ? "failed" : file.saving,
      epoch: file.epoch + 1,
    });
  }

  private async send(file: OpenFile): Promise<void> {
    const { key } = file;
    this.patch(key, { saving: "sending" });
    const input = (revision: number): Row => ({
      ...(file.id ? { id: file.id, revision } : { kind: file.kind }),
      title: file.title,
      content: file.content,
    });
    try {
      let saved: Artifact;
      try {
        saved = await this.api.saveArtifact(input(file.revision));
      } catch (error) {
        if (!file.id || readFailure(error).code !== "conflict") throw error;
        const latest = await this.api.artifact(file.id);
        saved = await this.api.saveArtifact(input(latest.revision));
      }
      const now = this.files.get(key);
      if (!now) return;
      const same = now.content === file.content && now.title === file.title;
      this.set({
        ...now,
        id: saved.id,
        revision: saved.revision,
        saving: same ? "saved" : "waiting",
        problem: null,
      });
      if (!same) this.later(key);
    } catch (error) {
      this.patch(key, { saving: "failed", problem: readFailure(error).code });
    }
  }

  private adopt(key: string, value: Artifact) {
    const file = this.files.get(key);
    if (!file) return;
    this.set({
      ...file,
      id: value.id,
      title: value.title,
      content: value.content,
      revision: value.revision,
      state: "ready",
      saving: "saved",
      problem: null,
      epoch: file.epoch + 1,
    });
  }

  private later(key: string) {
    clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      setTimeout(() => void this.flush(key), PAUSE),
    );
  }

  private drop(key: string) {
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
    this.files.delete(key);
    this.named.delete(key);
    for (const [chat, linked] of this.links)
      if (linked === key) this.links.delete(chat);
    this.emit();
  }

  private patch(key: string, change: Partial<OpenFile>) {
    const file = this.files.get(key);
    if (file) this.set({ ...file, ...change });
  }

  private set(file: OpenFile) {
    this.files.set(file.key, file);
    this.emit();
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}
