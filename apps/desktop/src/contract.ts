export interface DesktopVersion {
  version: string;
  channel: 'development' | 'preview';
  platform: 'windows' | 'macos' | 'other';
  storage: 'ready' | 'unavailable';
}

export function readVersion(raw: unknown): DesktopVersion {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid version response');
  const v = raw as Record<string, unknown>;
  if (typeof v.version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.+-]+)?$/.test(v.version) ||
      !(v.channel === 'development' || v.channel === 'preview') ||
      !(v.platform === 'windows' || v.platform === 'macos' || v.platform === 'other') ||
      !(v.storage === 'ready' || v.storage === 'unavailable')) throw new Error('Invalid version response');
  return { version: v.version, channel: v.channel, platform: v.platform, storage: v.storage };
}
