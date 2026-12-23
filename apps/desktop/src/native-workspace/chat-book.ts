import { running, type Turn } from "./contracts.ts";

// Renderer memory only. No Account identifiers, disk, IPC, or cloud restore.
export const CHAT_BOOK_LIMIT = 8;
export type ChatScene = Readonly<{ draft: string; turns: readonly Turn[] }>;
export type ChatBook = Readonly<{ slots: readonly ChatScene[]; index: number }>;
const blank: ChatScene = Object.freeze({ draft: "", turns: Object.freeze([]) });
export const emptyChatBook = (): ChatBook => ({ slots: [blank], index: 0 });
export const dirtyScene = (scene: ChatScene) =>
  !!scene.draft || scene.turns.length > 0;

function switchTo(book: ChatBook, current: ChatScene, next: number) {
  if (
    next < 0 ||
    next >= book.slots.length ||
    next === book.index ||
    current.turns.some(running)
  )
    return null;
  const slots = book.slots.slice();
  slots[book.index] = current;
  return { book: { slots, index: next }, scene: slots[next] };
}
export function adjacentChat(
  book: ChatBook,
  current: ChatScene,
  direction: -1 | 1,
) {
  return switchTo(book, current, book.index + direction);
}

export function appendChat(
  book: ChatBook,
  current: ChatScene,
  removeOldest = false,
) {
  if (current.turns.some(running)) return null;
  if (!dirtyScene(current)) {
    if (!dirtyScene(book.slots[book.index])) return null;
    const slots = book.slots.slice();
    slots[book.index] = blank;
    return { book: { slots, index: book.index }, scene: blank };
  }
  const filled = book.slots.slice();
  filled[book.index] = current;
  if (filled.length >= CHAT_BOOK_LIMIT) {
    if (!removeOldest) return null;
    filled.splice(book.index === 0 ? 1 : 0, 1);
  }
  const slots = [...filled, blank];
  return { book: { slots, index: slots.length - 1 }, scene: blank };
}
