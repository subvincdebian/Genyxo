import type { View } from "./app-context";

export type Visit = Readonly<{ view: View; code: boolean }>;
export type Visits = Readonly<{ list: readonly Visit[]; index: number }>;
export type Going = Readonly<{ code?: boolean; replace?: boolean }>;

const KEPT = 50;
const same = (left: Visit | undefined, right: Visit) =>
  left?.code === right.code &&
  JSON.stringify(left.view) === JSON.stringify(right.view);

export const firstVisit = (view: View): Visits => ({
  list: [{ view, code: view.page === "code" }],
  index: 0,
});

export function visit(
  { list, index }: Visits,
  view: View,
  { code, replace = false }: Going = {},
): Visits {
  const now = list[index];
  const next: Visit = {
    view,
    code:
      view.page === "code" ||
      (view.page !== "chat" && (code ?? now?.code ?? false)),
  };
  if (same(now, next)) return { list, index };
  const kept = [...list.slice(0, replace ? index : index + 1), next].slice(
    -KEPT,
  );
  return replace
    ? { list: [...kept, ...list.slice(index + 1)], index: kept.length - 1 }
    : { list: kept, index: kept.length - 1 };
}

export function change(
  { list, index }: Visits,
  edit: (view: View) => View | null,
  instead: () => View,
): Visits {
  const next: Visit[] = [];
  let at = -1;
  list.forEach((item, position) => {
    const edited = edit(item.view);
    const view = edited ?? (position === index ? instead() : null);
    if (view) {
      const moved: Visit = view === item.view ? item : { ...item, view };
      if (!same(next.at(-1), moved)) next.push(moved);
    }
    if (position === index) at = next.length - 1;
  });
  return { list: next, index: at };
}
