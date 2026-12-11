// The follow-ups a model suggests at the end of an answer (```genyxo-next)
// are offered in the composer, never shown in the answer itself.

const FENCE = /\n*```genyxo-next[^\n]*\n[\s\S]*?(?:\n```|$)/g;
const MARKER = "```genyxo-next";

/**
 * The answer without its suggestions block. While it streams, a fence that
 * could still turn into one ("```gen…") is held back, so it never flashes
 * as a code block.
 */
export function withoutNext(markdown: string, streaming = false) {
  let text = markdown.replace(FENCE, "\n\n");
  if (streaming) {
    const tail = /(?:^|\n)(`{1,3}[\w-]*)$/.exec(text);
    if (tail && MARKER.startsWith(tail[1])) text = text.slice(0, tail.index);
  }
  return text.replace(/\n{3,}/g, "\n\n").trimEnd();
}

/** Suggestions as offered: short, unique, at most three. */
export function cleanSuggestions(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const clean: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const value = item.replace(/\s+/g, " ").trim().slice(0, 120);
    if (value && !clean.includes(value)) clean.push(value);
  }
  return clean.slice(0, 3);
}
