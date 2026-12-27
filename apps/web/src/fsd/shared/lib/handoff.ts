export type Device = "windows" | "mac" | "browser" | "phone";
export type HandoffFile = Readonly<{
  name: string;
  mimeType: string;
  size: number;
  data: string;
}>;
export type OpenChat = Readonly<{
  id: number;
  title: string;
  projectId: number | null;
  device: Device;
  at: string;
}>;
export type RemoteDraft = Readonly<{
  place: string;
  text: string;
  files: readonly string[];
  deviceId: string;
  device: Device;
  at: number;
}>;
export type LocalDraft = Readonly<{ text: string; files: readonly string[] }>;
type Edit = LocalDraft &
  Readonly<{ key: string; read: () => Promise<readonly HandoffFile[]> }>;
type Saved = LocalDraft & Readonly<{ at: number; key?: string }>;
export type HandoffTransport = Readonly<{
  get: () => Promise<unknown>;
  open: (body: object) => Promise<unknown>;
  save: (body: object) => Promise<unknown>;
  files: (place: string) => Promise<unknown>;
  clear: () => Promise<unknown>;
}>;

export type HandoffMemory = Readonly<{
  read: () => string | null;
  write: (value: string) => void;
}>;

const WAIT = 1_200;
const PAUSE = 5_000;
const TRIES = 3;
const KEPT = 50;
const MAX_DATA = 1_900_000;
const MAX_TEXT = 20_000;
export const RECENT = 2 * 24 * 60 * 60_000;
const nothing: Saved = { text: "", files: [], at: 0 };
const devices: readonly string[] = ["windows", "mac", "browser", "phone"];
const isRow = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const deviceOf = (value: unknown): Device =>
  devices.includes(String(value)) ? (value as Device) : "browser";
const same = (left: LocalDraft, right: LocalDraft) =>
  left.text === right.text && left.files.join("\n") === right.files.join("\n");
const sameFiles = (saved: Saved, draft: Edit) =>
  saved.files.join("\n") === draft.files.join("\n") &&
  (saved.key === undefined || saved.key === draft.key);
const isEmpty = (draft: LocalDraft) => !draft.text && !draft.files.length;

export function readDrafts(value: unknown): RemoteDraft[] {
  if (!isRow(value) || !Array.isArray(value.drafts)) return [];
  return value.drafts.filter(isRow).map((row) => ({
    place: String(row.place),
    text: typeof row.text === "string" ? row.text : "",
    files: Array.isArray(row.files)
      ? row.files.filter(isRow).map((file) => String(file.name))
      : [],
    deviceId: String(row.deviceId),
    device: deviceOf(row.device),
    at: Date.parse(String(row.at)) || 0,
  }));
}

export function readOpenChat(value: unknown, deviceId: string) {
  const row = isRow(value) ? value.chat : null;
  if (!isRow(row) || typeof row.id !== "number") return null;
  const at = String(row.at);
  if (row.deviceId === deviceId || !(Date.parse(at) > Date.now() - RECENT))
    return null;
  const chat: OpenChat = {
    id: row.id,
    title: typeof row.title === "string" ? row.title : "",
    projectId: typeof row.projectId === "number" ? row.projectId : null,
    device: deviceOf(row.device),
    at,
  };
  return chat;
}

function readSaved(raw: string | null): [string, Saved][] {
  try {
    const rows: unknown = JSON.parse(raw || "[]");
    if (!Array.isArray(rows)) return [];
    return rows
      .filter(isRow)
      .map((row) => [
        String(row.place),
        { text: String(row.text), files: [], at: Number(row.at) || 0 },
      ]);
  } catch {
    return [];
  }
}

export class Handoff {
  private readonly transport: HandoffTransport;
  private readonly origin: Readonly<{ deviceId: string; device: Device }>;
  private readonly memory: HandoffMemory | null;
  private readonly wait: number;
  private readonly remote = new Map<string, RemoteDraft>();
  private readonly saved = new Map<string, Saved>();
  private readonly edits = new Map<string, Edit>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly sending = new Set<string>();
  private readonly failures = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private last = "";
  private pulled = 0;
  private enabled = false;
  private life = 0;
  chat: OpenChat | null = null;

  constructor(
    transport: HandoffTransport,
    origin: Readonly<{ deviceId: string; device: Device }>,
    wait = WAIT,
    memory: HandoffMemory | null = null,
  ) {
    this.memory = memory;
    this.transport = transport;
    this.origin = origin;
    this.wait = wait;
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  start() {
    if (this.enabled) return;
    this.enabled = true;
    for (const [place, draft] of readSaved(this.memory?.read() ?? null))
      this.saved.set(place, draft);
    void this.pull(true);
  }

  stop() {
    this.enabled = false;
    this.life += 1;
    for (const timer of this.timers.values()) clearTimeout(timer);
    for (const map of [this.remote, this.saved, this.edits, this.timers])
      map.clear();
    this.failures.clear();
    this.last = "";
    this.pulled = 0;
    this.chat = null;
    this.tell();
  }

  async forget() {
    this.stop();
    this.memory?.write("");
    await this.transport.clear();
  }

  dismiss() {
    this.chat = null;
    this.tell();
  }

  opened(id: number) {
    if (!this.enabled || this.last === String(id)) return;
    this.last = String(id);
    void this.transport
      .open({ ...this.origin, conversationId: id })
      .catch(() => {
        this.last = "";
      });
  }

  edit(place: string, draft: Edit) {
    if (!this.enabled || draft.text.length > MAX_TEXT) return;
    const known = this.saved.get(place) ?? nothing;
    if (
      known.text === draft.text &&
      sameFiles(known, draft) &&
      !this.sending.has(place)
    ) {
      this.edits.delete(place);
      clearTimeout(this.timers.get(place));
      this.timers.delete(place);
      return;
    }
    this.edits.set(place, draft);
    this.plan(place, this.wait);
  }

  async pull(now = false) {
    if (!this.enabled || (!now && Date.now() - this.pulled < PAUSE)) return;
    this.pulled = Date.now();
    const life = this.life;
    for (const place of this.edits.keys())
      if (!this.timers.has(place)) {
        this.failures.delete(place);
        this.plan(place, this.wait);
      }
    try {
      const answer = await this.transport.get();
      if (life !== this.life) return;
      this.remote.clear();
      for (const draft of readDrafts(answer))
        this.remote.set(draft.place, draft);
      this.chat = readOpenChat(answer, this.origin.deviceId);
      this.tell();
    } catch {
      this.pulled = 0;
    }
  }

  async bring(
    place: string,
    local: () => LocalDraft,
    apply: (
      draft: Readonly<{
        text: string;
        files: readonly HandoffFile[];
        from: Device | null;
      }>,
    ) => void,
  ) {
    const draft = this.remote.get(place);
    if (!draft || !this.wanted(draft, local())) return;
    const life = this.life;
    let files: readonly HandoffFile[] = [];
    if (draft.files.length)
      try {
        const answer = await this.transport.files(place);
        files =
          isRow(answer) && Array.isArray(answer.items)
            ? answer.items.filter(isRow).map((file) => ({
                name: String(file.name),
                mimeType: String(file.mimeType),
                size: Number(file.size),
                data: String(file.data),
              }))
            : [];
      } catch {
        return;
      }
    if (
      life !== this.life ||
      this.remote.get(place) !== draft ||
      !this.wanted(draft, local())
    )
      return;
    this.keep(place, { text: draft.text, files: draft.files, at: draft.at });
    apply({
      text: draft.text,
      files,
      from:
        draft.deviceId === this.origin.deviceId || isEmpty(draft)
          ? null
          : draft.device,
    });
  }

  private keep(place: string, draft: Saved) {
    this.saved.delete(place);
    this.saved.set(place, draft);
    this.memory?.write(
      JSON.stringify(
        [...this.saved].slice(-KEPT).map(([name, { text, files, at }]) => ({
          place: name,
          text,
          at: files.length ? at - 1 : at,
        })),
      ),
    );
  }

  private wanted(draft: RemoteDraft, local: LocalDraft) {
    const known = this.saved.get(draft.place);
    if (this.edits.has(draft.place) || this.sending.has(draft.place))
      return false;
    if (same(draft, local) || (known && known.at >= draft.at)) return false;
    return isEmpty(local) || (known !== undefined && same(known, local));
  }

  private plan(place: string, wait: number) {
    clearTimeout(this.timers.get(place));
    this.timers.set(
      place,
      setTimeout(() => {
        this.timers.delete(place);
        void this.send(place);
      }, wait),
    );
  }

  private async send(place: string) {
    const draft = this.edits.get(place);
    if (!draft || this.sending.has(place)) return;
    const life = this.life;
    this.sending.add(place);
    this.edits.delete(place);
    try {
      const changed = !sameFiles(this.saved.get(place) ?? nothing, draft);
      const files = changed
        ? await draft.read().catch(() => [] as HandoffFile[])
        : [];
      const fits =
        files.reduce((sum, file) => sum + file.data.length, 0) <= MAX_DATA;
      const answer = await this.transport.save({
        ...this.origin,
        place,
        text: draft.text,
        ...(changed ? { files: fits ? files : [] } : {}),
      });
      if (life !== this.life) return;
      this.failures.delete(place);
      this.keep(place, {
        text: draft.text,
        files: draft.files,
        key: draft.key,
        at: (isRow(answer) && Date.parse(String(answer.at))) || Date.now(),
      });
    } catch {
      if (life !== this.life) return;
      const failed = (this.failures.get(place) ?? 0) + 1;
      this.failures.set(place, failed);
      if (!this.edits.has(place)) this.edits.set(place, draft);
      if (failed < TRIES) this.plan(place, this.wait * 2 ** failed);
    } finally {
      this.sending.delete(place);
      if (this.edits.has(place) && !this.timers.has(place)) {
        if ((this.failures.get(place) ?? 0) < TRIES)
          this.plan(place, this.wait);
      }
    }
  }

  private tell() {
    for (const listener of this.listeners) listener();
  }
}

export function deviceId(key: string) {
  try {
    const saved = localStorage.getItem(key);
    if (saved) return saved;
    const made = crypto.randomUUID();
    localStorage.setItem(key, made);
    return made;
  } catch {
    return crypto.randomUUID();
  }
}
