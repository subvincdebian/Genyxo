export const sidebarPages = [
  "scheduled",
  "projects",
  "library",
  "plugins",
] as const;
export type SidebarPage = (typeof sidebarPages)[number];
export type SidebarLayout = Readonly<{
  order: readonly string[];
  hidden: readonly string[];
}>;

export const arrangeSidebar = (layout: SidebarLayout | null) =>
  arrange(sidebarPages, layout);

export function arrange<T extends string>(
  all: readonly T[],
  layout: SidebarLayout | null,
) {
  const known = (id: string): id is T => all.some((item) => item === id);
  const order = [...new Set([...(layout?.order ?? []).filter(known), ...all])];
  const off = new Set(layout?.hidden);
  return {
    order,
    shown: order.filter((id) => !off.has(id)),
    hidden: order.filter((id) => off.has(id)),
  };
}

export function mergeSidebar(
  previous: SidebarLayout | null,
  order: readonly SidebarPage[],
  hidden: ReadonlySet<SidebarPage>,
): SidebarLayout {
  const known = new Set<string>(sidebarPages);
  const queue = [...order];
  const merged = (previous?.order ?? []).map((id) =>
    known.has(id) ? (queue.shift() ?? id) : id,
  );
  return {
    order: [...new Set([...merged, ...queue])],
    hidden: [
      ...(previous?.hidden ?? []).filter((id) => !known.has(id)),
      ...order.filter((id) => hidden.has(id)),
    ],
  };
}
