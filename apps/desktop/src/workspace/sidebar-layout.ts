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

export function arrangeSidebar(layout: SidebarLayout | null) {
  const known = (id: string): id is SidebarPage =>
    sidebarPages.some((page) => page === id);
  const order = [
    ...new Set([...(layout?.order ?? []).filter(known), ...sidebarPages]),
  ];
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
