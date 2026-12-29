import { replaceTags } from "../../common/plain-text";
export const ARTIFACT_KINDS = [
  "doc",
  "slides",
  "sheet",
  "chart",
  "board",
  "design",
] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];
export type ArtifactAuthor = "user" | "agent";
export const ARTIFACT_FORMATS = {
  doc: ["pdf", "docx", "md"],
  slides: ["pptx", "pdf"],
  sheet: ["xlsx", "csv"],
  chart: ["pdf", "svg", "csv"],
  board: ["pdf", "svg"],
  design: ["pdf", "svg"],
} as const;
export type ArtifactFormat = (typeof ARTIFACT_FORMATS)[ArtifactKind][number];

export const MAX_ARTIFACT_CHARS = 600_000;
export const MAX_TITLE = 200;
export const ARTIFACT_URL = "/api/chat/artifacts/";

export const isArtifactKind = (value: unknown): value is ArtifactKind =>
  (ARTIFACT_KINDS as readonly unknown[]).includes(value);
export const isArtifactFormat = (
  kind: ArtifactKind,
  value: unknown,
): value is ArtifactFormat =>
  (ARTIFACT_FORMATS[kind] as readonly unknown[]).includes(value);

export const artifactUrl = (kind: ArtifactKind, id: string) =>
  `${ARTIFACT_URL}${kind}/${id}`;

export function artifactIdOf(url: string | null | undefined): string | null {
  const match =
    /^\/api\/chat\/artifacts\/[a-z\d]+\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/.exec(
      url ?? "",
    );
  return match?.[1] ?? null;
}

export const artifactName = (kind: ArtifactKind, title: string) =>
  `${title.replace(/[\\/:*?"<>|\s]+/g, " ").trim() || "Untitled"}.${ARTIFACT_FORMATS[kind][0]}`;

export const cleanTitle = (value: string) =>
  value
    .replace(/[\p{Cc}\p{Cf}<>]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TITLE);

export function titleFrom(source: string): string {
  const content = source.trimStart().slice(0, 4000);
  const heading = /^\s*(?:#{1,3}\s+|<h\d align="\w+">)(.+)$/m.exec(content);
  const line =
    heading?.[1] ??
    content.split("\n").find((row) => row.trim() && !row.startsWith("%%"));
  return cleanTitle(replaceTags(line ?? "", "").replace(/[*_`#$]/g, "")).slice(
    0,
    90,
  );
}
