export type Page = 'home' | 'desktop' | 'code';
export type Action = Page | 'back' | 'forward';
export interface History { readonly pages: readonly Page[]; readonly index: number }

export const initial: History = { pages: ['home'], index: 0 };

export function navigate(history: History, action: Action): History {
  const { pages, index } = history;
  if (action === 'back') return index ? { pages, index: index - 1 } : history;
  if (action === 'forward') return index + 1 < pages.length ? { pages, index: index + 1 } : history;
  if (action === pages[index]) return history;
  const next = [...pages.slice(0, index + 1), action].slice(-100);
  return { pages: next, index: next.length - 1 };
}

export function isAction(value: unknown): value is Action {
  return value === 'home' || value === 'desktop' || value === 'back' || value === 'forward';
}
