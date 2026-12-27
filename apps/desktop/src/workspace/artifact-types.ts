import { identity, isRow, rows, text, type Row } from "./values.ts";

export const artifactKinds = [
  "doc",
  "slides",
  "sheet",
  "chart",
  "board",
  "design",
] as const;
export type ArtifactKind = (typeof artifactKinds)[number];
export const artifactFormats = {
  doc: ["pdf", "docx", "md"],
  slides: ["pptx", "pdf"],
  sheet: ["xlsx", "csv"],
  chart: ["pdf", "svg", "csv"],
  board: ["pdf", "svg"],
  design: ["pdf", "svg"],
} as const satisfies Readonly<Record<ArtifactKind, readonly string[]>>;
export type ArtifactFormat = (typeof artifactFormats)[ArtifactKind][number];
export const drawnKinds = ["chart", "board", "design"] as const;
export type DrawnKind = (typeof drawnKinds)[number];
export const isDrawn = (kind: ArtifactKind): kind is DrawnKind =>
  drawnKinds.some((own) => own === kind);
export const MAX_ARTIFACT = 600_000;

export type Artifact = Readonly<{
  id: string;
  kind: ArtifactKind;
  title: string;
  content: string;
  revision: number;
  conversationId: number | null;
}>;
export type ArtifactCard = Readonly<{
  id: string;
  kind: ArtifactKind;
  title: string;
  whole: boolean;
}>;
export type ArtifactVersion = Readonly<{
  revision: number;
  title: string;
  author: "user" | "agent";
  createdAt: string;
}>;

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
export const readKind = (value: unknown): ArtifactKind | null =>
  artifactKinds.find((kind) => kind === value) ?? null;
export const readArtifactId = (value: unknown): string | null =>
  typeof value === "string" && uuid.test(value) ? value : null;

export const kindOf = (url: string | null): ArtifactKind =>
  readKind(/\/chat\/artifacts\/([a-z\d]+)\//.exec(url ?? "")?.[1]) ?? "doc";

export function readArtifact(row: Row): Artifact | null {
  const id = readArtifactId(row.id);
  const kind = readKind(row.kind);
  const revision = identity(row.revision);
  return id && kind && revision !== null && typeof row.content === "string"
    ? {
        id,
        kind,
        title: text(row.title),
        content: row.content,
        revision,
        conversationId: identity(row.conversationId),
      }
    : null;
}

export function readCard(value: unknown): ArtifactCard | null {
  if (!isRow(value)) return null;
  const id = readArtifactId(value.id);
  const kind = readKind(value.kind);
  return id && kind
    ? { id, kind, title: text(value.title), whole: value.whole !== false }
    : null;
}

export const readVersions = (value: unknown): readonly ArtifactVersion[] =>
  rows(isRow(value) ? value.items : [], (row) => {
    const revision = identity(row.revision);
    return revision === null
      ? null
      : {
          revision,
          title: text(row.title),
          author: row.author === "agent" ? "agent" : "user",
          createdAt: text(row.createdAt),
        };
  });

export function titleOf(content: string, kind: ArtifactKind = "doc"): string {
  if (kind === "chart")
    return (/^%%\s*title\s+(.+)$/m.exec(content)?.[1] ?? "").slice(0, 90);
  if (kind === "sheet" || kind === "board" || kind === "design") return "";
  const heading = /^\s*(?:#{1,3}\s+|<h\d align="\w+">)(.+)$/m.exec(content);
  const line =
    heading?.[1] ??
    content.split("\n").find((row) => row.trim() && !row.startsWith("%%"));
  return (line ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/\\([^\w\s])/g, "$1")
    .replace(/[*_`#$]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
}
