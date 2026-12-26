import { arrange, type SidebarLayout } from "./sidebar-layout.ts";

export const activityParts = [
  "place",
  "connectors",
  "changes",
  "tasks",
  "agents",
  "results",
  "sources",
] as const;
export type ActivityPart = (typeof activityParts)[number];

export const arrangeActivity = (layout: SidebarLayout | null) =>
  arrange(activityParts, layout);

export function movePart(
  order: readonly ActivityPart[],
  id: ActivityPart,
  before: ActivityPart | null,
): readonly ActivityPart[] {
  if (id === before) return order;
  const rest = order.filter((item) => item !== id);
  const at = before === null ? rest.length : rest.indexOf(before);
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

export function shiftPart(
  order: readonly ActivityPart[],
  shown: readonly ActivityPart[],
  id: ActivityPart,
  step: 1 | -1,
): readonly ActivityPart[] {
  const at = shown.indexOf(id);
  const other = shown[at + step];
  if (at < 0 || !other) return order;
  return order.map((item) =>
    item === id ? other : item === other ? id : item,
  );
}
