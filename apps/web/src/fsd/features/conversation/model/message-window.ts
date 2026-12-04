// Rendering a long chat without freezing the page.
//
// The latest messages paint at once; everything above them is built in small
// slices that yield to the browser between slices (scheduler.yield where the
// browser has it), so typing, scrolling and clicks stay responsive while the
// rest of the history arrives. Older pages are fetched as the reader scrolls
// up. Off-screen messages are skipped by the browser itself through
// `content-visibility: auto` (see chat.css), so nothing is ever removed from
// the DOM: find-in-page, selection, copy and screen readers see every loaded
// message.

/** Messages fetched per history page. */
export const HISTORY_PAGE = 80;
/** Messages painted synchronously when a chat opens. */
export const FIRST_PAINT = 14;
/** Most messages built per slice before yielding to the browser. */
export const SLICE = 10;
/** Main-thread time a slice may use, so a frame still fits in 16 ms. */
export const FRAME_BUDGET_MS = 8;

type HistoryMessage = { id?: number | null; alternativeToMessageId?: number | null };

/**
 * Reading order for a page: alternative answers follow the answer they
 * replace, in the order they were made.
 */
export function displayOrder<T extends HistoryMessage>(messages: T[]): T[] {
  const ids = new Set(messages.map((message) => message.id));
  const variants = new Map<number, T[]>();
  const main: T[] = [];
  for (const message of messages) {
    const original = message.alternativeToMessageId;
    if (original && ids.has(original)) {
      const list = variants.get(original) || [];
      list.push(message);
      variants.set(original, list);
    } else main.push(message);
  }
  const ordered: T[] = [];
  for (const message of main) {
    ordered.push(message);
    if (message.id != null) ordered.push(...(variants.get(message.id) || []));
  }
  return ordered;
}

/** Lets the browser paint and handle input before the next slice. */
export function yieldToMain(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (typeof scheduler?.yield === "function") return scheduler.yield();
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Inserts nodes above everything in the box without moving what the reader
 * is looking at: the distance from the bottom is restored after the insert.
 */
export function prependKeepingView(box: HTMLElement, nodes: Node[], after: Element | null) {
  if (!nodes.length) return;
  const fromBottom = box.scrollHeight - box.scrollTop;
  const fragment = document.createDocumentFragment();
  fragment.append(...nodes);
  if (after) after.after(fragment);
  else box.prepend(fragment);
  // Instant: the chat scrolls smoothly by CSS, which would make the view drift.
  box.scrollTo({ top: box.scrollHeight - fromBottom, behavior: "instant" });
}
