const REPOSITORY = "https://github.com/subvincdebian/Genyxo/releases";
const FEED = `${REPOSITORY}/download/desktop-latest/latest.json`;

export const RELEASES_URL = REPOSITORY;

export interface DesktopRelease {
  readonly version: string;
  readonly publishedAt: string | null;
  readonly windowsUrl: string;
  readonly macUrl: string;
}

export function parseDesktopRelease(value: unknown): DesktopRelease | null {
  if (value === null || typeof value !== "object") return null;
  const version: unknown = Reflect.get(value, "version");
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) return null;
  const published: unknown = Reflect.get(value, "pub_date");
  const publishedAt =
    typeof published === "string" && !Number.isNaN(Date.parse(published)) ? published : null;
  const folder = `${REPOSITORY}/download/desktop-v${version}`;
  return {
    version,
    publishedAt,
    windowsUrl: `${folder}/Genyxo-Desktop_${version}_x64-setup.exe`,
    macUrl: `${folder}/Genyxo-Desktop_${version}_universal.dmg`,
  };
}

export async function latestDesktopRelease(): Promise<DesktopRelease | null> {
  try {
    const response = await fetch(FEED, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(4000),
    });
    return response.ok ? parseDesktopRelease(await response.json()) : null;
  } catch {
    return null;
  }
}
