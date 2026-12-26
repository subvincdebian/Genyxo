import {
  createPatchReview, type PatchHunk, type RepositorySnapshot, type SnapshotVersion,
} from "../patch-review/index.ts";

export const MAX_TEXT_BYTES = 65_536;
export const MAX_TEXT_LINES = 512;
export const COPY_PATH = "pasted-text.txt";
const LOCAL_VERSION: SnapshotVersion = Object.freeze({
  repositoryId: "pasted-text", branch: "comparison", revision: "local-text", snapshotId: "explicit-comparison",
});

export class TextComparisonError extends Error {
  readonly code: "size" | "lines" | "format" | "stale";
  constructor(code: TextComparisonError["code"]) {
    super(code);
    this.code = code;
  }
}

export function withinTextLimit(text: string): boolean {
  return typeof text === "string" && text.length <= MAX_TEXT_BYTES &&
    new TextEncoder().encode(text).byteLength <= MAX_TEXT_BYTES;
}

function check(text: string) {
  if (!withinTextLimit(text)) throw new TextComparisonError("size");
  let lines = text.length ? 1 : 0;
  // Count logical lines, not a phantom line after a final newline.
  for (let i = 0; i < text.length - 1; i++) {
    if (text.charCodeAt(i) === 10 && ++lines > MAX_TEXT_LINES)
      throw new TextComparisonError("lines");
  }
}

function snapshot(before: string): RepositorySnapshot {
  return { version: LOCAL_VERSION, files: [{ path: COPY_PATH, kind: "text", text: before }] };
}

/** Capture only the two explicit drafts. Never open a repository or an actual file path. */
export function compareLocalText(before: string, after: string) {
  check(before);
  check(after);
  const original = snapshot(before);
  try {
    const review = createPatchReview(original, {
      base: LOCAL_VERSION, files: [{ path: COPY_PATH, before, after }],
    });
    return Object.freeze({
      hunks: review.files[0]?.hunks ?? Object.freeze([] as PatchHunk[]),
      copySelected(currentBefore: string, currentAfter: string, chosen: readonly PatchHunk[]) {
        if (before !== currentBefore || after !== currentAfter) throw new TextComparisonError("stale");
        return review.exportSelected(snapshot(currentBefore), chosen);
      },
    });
  } catch {
    // Don't expose raw diff/parser errors or imported content to the interface.
    throw new TextComparisonError("format");
  }
}

export type LocalComparison = ReturnType<typeof compareLocalText>;

export function visibleDiffText(text: string): string {
  return text.replace(/\p{Cf}/gu, char => "\\u{" + char.codePointAt(0)?.toString(16).toUpperCase() + "}");
}
