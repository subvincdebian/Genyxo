export const FREE_CONTEXT = 100_000;
export const PAID_CONTEXT = 20_000;
export const SMALL_CONTEXT = 18_000;

const roomy = [
  /^google\/gemini-3(?:\.\d+)?-(?:pro|flash|flash-lite)(?:-preview)?$/,
  /^(?:z-ai\/glm-5|prime-intellect\/intellect-4|particle-ai\/particle-1)[\w.-]*:free$/,
  /^nvidia\/nemotron-3[\w.-]*:free$/,
  /^nim\/nvidia\/nemotron-3-ultra-550b-a55b$/,
];

export function contextBudget(model: string, cost: number): number {
  if (cost > 0) return PAID_CONTEXT;
  return roomy.some((pattern) => pattern.test(model))
    ? FREE_CONTEXT
    : SMALL_CONTEXT;
}

export interface ContextUsage {
  used: number;
  limit: number;
  parts: { messages: number; files: number; summary: number; project: number };
  compacted: boolean;
  sent?: number;
}

export function keepRecent<T>(
  items: readonly T[],
  size: (item: T) => number,
  room: number,
): { older: T[]; recent: T[] } {
  let start = Math.max(0, items.length - 1);
  let total = items.length ? size(items[start]) : 0;
  while (start > 0 && total + size(items[start - 1]) <= room) {
    start -= 1;
    total += size(items[start]);
  }
  return { older: items.slice(0, start), recent: items.slice(start) };
}
