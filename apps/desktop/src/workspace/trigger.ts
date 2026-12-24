export type Trigger = Readonly<{ kind: "+" | "@" | "/"; at: number; query: string }>;

export function readTrigger(text: string, caret: number): Trigger | null {
  const before = text.slice(0, caret);
  const found = /(?:^|\s)([@/])([^\s@/][^\s]*)?$/u.exec(before);
  if (!found) return null;
  const query = found[2] ?? "";
  return {
    kind: found[1] as "@" | "/",
    at: caret - query.length - 1,
    query,
  };
}
