import type { Conversation } from "./contracts.ts";
import { isRow } from "./values.ts";

export const statuses = ["active", "archived"] as const;
export const periods = ["all", "day", "week", "month"] as const;
export const groupings = ["none", "date", "project"] as const;
export const orders = ["activity", "created", "name"] as const;
export type ListView = Readonly<{
  status: (typeof statuses)[number];
  period: (typeof periods)[number];
  scheduled: "shown" | "hidden";
  group: (typeof groupings)[number];
  order: (typeof orders)[number];
}>;
export const plainView: ListView = {
  status: "active",
  period: "all",
  scheduled: "shown",
  group: "none",
  order: "activity",
};

const oneOf = <T extends string>(
  options: readonly T[],
  value: unknown,
  fallback: T,
) => options.find((item) => item === value) ?? fallback;

export function readListView(value: unknown): ListView {
  const row = isRow(value) ? value : {};
  return {
    status: oneOf(statuses, row.status, "active"),
    period: oneOf(periods, row.period, "all"),
    scheduled: oneOf(["shown", "hidden"], row.scheduled, "shown"),
    group: oneOf(groupings, row.group, "none"),
    order: oneOf(orders, row.order, "activity"),
  };
}

const DAY = 86_400_000;
const spans = { day: DAY, week: 7 * DAY, month: 30 * DAY } as const;
const time = (item: Conversation) => Date.parse(item.lastActivityAt) || 0;

export function viewChats(
  items: readonly Conversation[],
  view: ListView,
  scheduled: ReadonlySet<number>,
  now: number,
): readonly Conversation[] {
  const { period } = view;
  return items
    .filter(
      (item) =>
        (view.scheduled === "shown" || !scheduled.has(item.id)) &&
        (period === "all" || now - time(item) <= spans[period]),
    )
    .sort((left, right) =>
      view.order === "name"
        ? left.title.localeCompare(right.title) || right.id - left.id
        : view.order === "created"
          ? right.id - left.id
          : time(right) - time(left) || right.id - left.id,
    );
}

export type DateGroup = "today" | "yesterday" | "week" | "month" | "older";
export function dateGroup(item: Conversation, now: number): DateGroup {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const at = time(item);
  const today = start.getTime();
  if (at >= today) return "today";
  if (at >= today - DAY) return "yesterday";
  if (at >= today - 6 * DAY) return "week";
  return at >= today - 29 * DAY ? "month" : "older";
}

export function groupChats<K>(
  items: readonly Conversation[],
  keyOf: (item: Conversation) => K,
): readonly Readonly<{ key: K; items: readonly Conversation[] }>[] {
  const groups = new Map<K, Conversation[]>();
  for (const item of items) {
    const key = keyOf(item);
    const known = groups.get(key);
    if (known) known.push(item);
    else groups.set(key, [item]);
  }
  return [...groups].map(([key, found]) => ({ key, items: found }));
}

export function nestForks(
  items: readonly Conversation[],
): readonly Readonly<{ item: Conversation; fork: boolean }>[] {
  const known = new Map(items.map((item) => [item.id, item]));
  const rootOf = (item: Conversation) => {
    const seen = new Set<number>([item.id]);
    let root = item;
    for (;;) {
      const parent =
        root.forkedFrom === null ? undefined : known.get(root.forkedFrom);
      if (!parent) return root;
      if (seen.has(parent.id)) return item;
      seen.add(parent.id);
      root = parent;
    }
  };
  const roots = groupChats(items, rootOf);
  return roots.flatMap(({ key, items: family }) => [
    { item: key, fork: false },
    ...family
      .filter((item) => item !== key)
      .map((item) => ({ item, fork: true })),
  ]);
}
