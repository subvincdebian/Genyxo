import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export interface StoredCredentials {
  apiKey: string;
  baseURL?: string;
}

export function getCredentialsPath(): string {
  const base = process.env['XDG_CONFIG_HOME'] ?? join(homedir(), '.config');
  return join(base, 'genyxo', 'credentials.json');
}

export async function saveCredentials(creds: StoredCredentials, filePath = getCredentialsPath()): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
  await writeFile(filePath, JSON.stringify(creds, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  try {
    await chmod(filePath, 0o600);
  } catch {
    // chmod is best-effort on Windows
  }
}

export async function loadCredentials(filePath = getCredentialsPath()): Promise<StoredCredentials | null> {
  try {
    const raw = await readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredCredentials>;
    if (typeof parsed.apiKey === 'string' && parsed.apiKey.length > 0) {
      return { apiKey: parsed.apiKey, ...(parsed.baseURL ? { baseURL: parsed.baseURL } : {}) };
    }
    return null;
  } catch {
    return null;
  }
}

export async function removeCredentials(filePath = getCredentialsPath()): Promise<void> {
  await rm(filePath, { force: true });
}
