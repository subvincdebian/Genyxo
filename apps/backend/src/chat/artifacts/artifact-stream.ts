import {
  cleanTitle,
  isArtifactKind,
  type ArtifactKind,
} from "./artifact-kinds";

export type ArtifactTarget =
  | Readonly<{ action: "create"; kind: ArtifactKind; title: string }>
  | Readonly<{ action: "rewrite" | "patch"; id: string; title: string }>;
export type ArtifactSink = Readonly<{
  text: (token: string) => Promise<boolean>;
  open: (target: ArtifactTarget) => Promise<void>;
  part: (text: string) => Promise<void>;
  close: (
    target: ArtifactTarget,
    content: string,
    whole: boolean,
  ) => Promise<void>;
}>;

const OPENING = "<genyxo-file";
const CLOSING = "</genyxo-file>";
const MAX_HEAD = 600;
const attribute = (head: string, name: string) =>
  new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i")
    .exec(head)
    ?.slice(1)
    .find((value) => value !== undefined) ?? "";

export function readTarget(head: string): ArtifactTarget | null {
  const title = cleanTitle(attribute(head, "title"));
  const id = attribute(head, "id").toLowerCase();
  if (id)
    return /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(id)
      ? {
          action: attribute(head, "mode") === "patch" ? "patch" : "rewrite",
          id,
          title,
        }
      : null;
  const kind = attribute(head, "kind") || "doc";
  return isArtifactKind(kind) ? { action: "create", kind, title } : null;
}

const heldBack = (text: string, mark: string) => {
  for (let size = Math.min(mark.length - 1, text.length); size > 0; size -= 1)
    if (mark.startsWith(text.slice(-size))) return size;
  return 0;
};

export class ArtifactStream {
  private waiting = "";
  private target: ArtifactTarget | null = null;
  private body = "";
  started = false;

  constructor(private readonly sink: ArtifactSink) {}

  get writing() {
    return this.target !== null;
  }

  async push(token: string): Promise<boolean> {
    this.waiting += token;
    for (;;) {
      if (this.target) {
        const end = this.waiting.indexOf(CLOSING);
        const ready =
          end < 0 ? this.waiting.length - heldBack(this.waiting, CLOSING) : end;
        await this.take(this.waiting.slice(0, ready));
        if (end < 0) {
          this.waiting = this.waiting.slice(ready);
          return true;
        }
        this.waiting = this.waiting.slice(end + CLOSING.length);
        await this.finish(true);
        continue;
      }
      const start = this.waiting.indexOf(OPENING);
      if (start < 0) {
        const ready = this.waiting.length - heldBack(this.waiting, OPENING);
        const text = this.waiting.slice(0, ready);
        this.waiting = this.waiting.slice(ready);
        return text ? this.sink.text(text) : true;
      }
      if (start > 0) {
        const text = this.waiting.slice(0, start);
        this.waiting = this.waiting.slice(start);
        if (!(await this.sink.text(text))) return false;
      }
      const end = this.waiting.indexOf(">");
      if (end < 0) {
        if (this.waiting.length <= MAX_HEAD) return true;
        const text = this.waiting;
        this.waiting = "";
        return this.sink.text(text);
      }
      const target = readTarget(this.waiting.slice(0, end));
      if (!target) {
        const text = this.waiting.slice(0, end + 1);
        this.waiting = this.waiting.slice(end + 1);
        if (!(await this.sink.text(text))) return false;
        continue;
      }
      this.waiting = this.waiting.slice(end + 1);
      this.target = target;
      this.started = true;
      this.body = "";
      await this.sink.open(target);
    }
  }

  async end(): Promise<void> {
    if (this.target) {
      await this.take(this.waiting);
      this.waiting = "";
      await this.finish(false);
    } else if (this.waiting) {
      const text = this.waiting;
      this.waiting = "";
      await this.sink.text(text);
    }
  }

  private async take(text: string) {
    if (!text) return;
    this.body += text;
    await this.sink.part(text);
  }

  private async finish(whole: boolean) {
    const { target } = this;
    this.target = null;
    if (target) await this.sink.close(target, this.body, whole);
    this.body = "";
  }
}

const PATCH =
  /<{5,} ?SEARCH[^\n]*\n([\s\S]*?)\n?={5,}[^\n]*\n([\s\S]*?)\n?>{5,} ?REPLACE/g;

export function applyPatch(content: string, patch: string): string | null {
  let next = content;
  let used = 0;
  for (const [, search, replace] of patch.matchAll(PATCH)) {
    const wanted = search.trim();
    if (!wanted) return null;
    let at = next.indexOf(wanted);
    let size = wanted.length;
    if (at < 0) {
      const loose = new RegExp(
        wanted
          .split(/\s+/)
          .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join("\\s+"),
      ).exec(next);
      if (!loose) return null;
      at = loose.index;
      size = loose[0].length;
    }
    next = next.slice(0, at) + replace.trim() + next.slice(at + size);
    used += 1;
  }
  return used ? next : null;
}

export function unwrap(content: string): string {
  const text = content.trim();
  const fence = /^```(?:markdown|md|csv|tsv|text)?\n([\s\S]*)\n```$/.exec(text);
  return (fence?.[1] ?? text).trim();
}
