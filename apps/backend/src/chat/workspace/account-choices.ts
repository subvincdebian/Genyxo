import { BadRequestException } from "@nestjs/common";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const TOOL_IDS = [
  "web",
  "code",
  "media",
  "recall",
  "live",
  "tasks",
  "browser",
] as const;
export type ToolId = (typeof TOOL_IDS)[number];
export type ToolChoices = Readonly<Record<ToolId, boolean>>;

export function readTools(value: unknown): ToolChoices {
  const row = isRow(value) ? value : {};
  return Object.fromEntries(
    TOOL_IDS.map((id) => [id, row[id] !== false]),
  ) as Record<ToolId, boolean>;
}
export function checkedTools(value: unknown, before: unknown): ToolChoices {
  if (
    !isRow(value) ||
    Object.entries(value).some(
      ([id, on]) =>
        !(TOOL_IDS as readonly string[]).includes(id) ||
        typeof on !== "boolean",
    )
  )
    throw new BadRequestException("Invalid tools");
  return readTools({ ...readTools(before), ...value });
}

export type SiteRule = Readonly<{ host: string; allow: boolean }>;
export type SiteRules = Readonly<{
  only: boolean;
  list: readonly SiteRule[];
}>;
const MAX_SITES = 200;
const HOST =
  /^(?=.{1,253}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z\d-]{2,63}$/;

export function siteHost(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2_000) return null;
  const text = value.trim().toLowerCase();
  try {
    const { hostname } = new URL(
      /^https?:\/\//.test(text) ? text : `https://${text}`,
    );
    const host = hostname.replace(/^www\./, "").replace(/\.$/, "");
    return HOST.test(host) ? host : null;
  } catch {
    return null;
  }
}
export function readSites(value: unknown): SiteRules {
  const row = isRow(value) ? value : {};
  const list = new Map<string, boolean>();
  for (const item of Array.isArray(row.list) ? row.list : []) {
    const host = isRow(item) ? siteHost(item.host) : null;
    if (host && list.size < MAX_SITES)
      list.set(host, (item as Row).allow === true);
  }
  return {
    only: row.only === true,
    list: [...list].map(([host, allow]) => ({ host, allow })),
  };
}
export function checkedSites(value: unknown): SiteRules {
  if (
    !isRow(value) ||
    typeof value.only !== "boolean" ||
    !Array.isArray(value.list) ||
    value.list.length > MAX_SITES ||
    value.list.some(
      (item) =>
        !isRow(item) || !siteHost(item.host) || typeof item.allow !== "boolean",
    )
  )
    throw new BadRequestException("Invalid sites");
  return readSites(value);
}
export function siteAllowed(rules: SiteRules, url: string): boolean {
  const host = siteHost(url);
  if (!host) return !rules.only;
  let best: SiteRule | null = null;
  for (const rule of rules.list)
    if (
      (host === rule.host || host.endsWith(`.${rule.host}`)) &&
      rule.host.length > (best?.host.length ?? 0)
    )
      best = rule;
  return best ? best.allow : !rules.only;
}

export type InstructionSet = Readonly<{
  id: string;
  name: string;
  text: string;
}>;
export const MAX_INSTRUCTIONS = 1_500;
const MAX_SETS = 20;
export function checkedSets(value: unknown): readonly InstructionSet[] {
  if (!Array.isArray(value) || value.length > MAX_SETS)
    throw new BadRequestException("Invalid instruction sets");
  const sets = value.map((item: unknown) => {
    const { id, name, text } = isRow(item) ? item : {};
    if (
      typeof id !== "string" ||
      !/^[\w-]{1,40}$/.test(id) ||
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 60 ||
      typeof text !== "string" ||
      text.length > MAX_INSTRUCTIONS
    )
      throw new BadRequestException("Invalid instruction sets");
    return { id, name: name.trim(), text: text.trim() };
  });
  if (new Set(sets.map(({ id }) => id)).size !== sets.length)
    throw new BadRequestException("Invalid instruction sets");
  return sets;
}
