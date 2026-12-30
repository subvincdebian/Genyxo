import { ask } from "./wire.ts";

export const isTauri = () => true;

export async function invoke<T>(name: string, input?: unknown): Promise<T> {
  const value = await ask(name, input);
  if (name === "desktop_browser_picture") {
    const bytes = Uint8Array.from(atob(String(value)), (sign) =>
      sign.charCodeAt(0),
    );
    return bytes.buffer as T;
  }
  return value as T;
}
