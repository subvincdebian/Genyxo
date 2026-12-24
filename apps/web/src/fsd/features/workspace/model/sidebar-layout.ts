export const SIDEBAR_SECTIONS = ["scheduled", "projects", "library", "plugins", "agents"] as const;
export type SidebarSection = (typeof SIDEBAR_SECTIONS)[number];
export type SidebarLayout = { order: string[]; hidden: string[] };

const isSection = (id: string): id is SidebarSection => SIDEBAR_SECTIONS.some((section) => section === id);

export function sidebarSections(layout?: SidebarLayout | null) {
  const saved = (layout?.order ?? []).filter(isSection);
  const order = [...new Set([...saved, ...SIDEBAR_SECTIONS])];
  const hidden = new Set(layout?.hidden ?? []);
  return { order, shown: order.filter((id) => !hidden.has(id)), hidden: order.filter((id) => hidden.has(id)) };
}

const isText = (value: unknown): value is string => typeof value === "string";
export function parseLayout(raw: string | null): SidebarLayout | null {
  try {
    const value: unknown = JSON.parse(raw ?? "null");
    if (!value || typeof value !== "object") return null;
    const { order, hidden } = value as { order?: unknown; hidden?: unknown };
    return Array.isArray(order) && Array.isArray(hidden) ? { order: order.filter(isText), hidden: hidden.filter(isText) } : null;
  } catch {
    return null;
  }
}
