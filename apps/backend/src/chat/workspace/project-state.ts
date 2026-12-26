export const MAX_PROJECT_FILES = 20;
export const MAX_PROJECT_DATA = 27_500_000;
export const PIN_KINDS = ["task", "plugin", "skill"] as const;
export type PinKind = (typeof PIN_KINDS)[number];
export const MAX_PINS = 100;

export type ProjectState = Readonly<{
  archivedAt: string | null;
  unread: boolean;
  muted: boolean;
  repository: string | null;
}>;

export const isPinKind = (value: unknown): value is PinKind =>
  PIN_KINDS.some((kind) => kind === value);

export function projectState(data?: Record<string, unknown>): ProjectState {
  return {
    archivedAt: typeof data?.archivedAt === "string" ? data.archivedAt : null,
    unread: data?.unread === true,
    muted: data?.muted === true,
    repository: typeof data?.repository === "string" ? data.repository : null,
  };
}

export function repositoryName(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 300) return null;
  const match = value
    .trim()
    .match(
      /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)?([a-z\d](?:[a-z\d-]{0,38}))\/([\w.-]{1,100})(?:[/?#].*)?$/i,
    );
  if (!match) return null;
  const name = match[2].replace(/\.git$/i, "");
  return /^\.*$/.test(name) ? null : `${match[1]}/${name}`;
}
