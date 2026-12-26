import { commandKey, isMac } from "./platform.ts";
import { commandOf, type AppCommand, type KeyPress } from "./shortcuts.ts";

const shared: readonly AppCommand[] = [
  "terminal",
  "side-panel",
  "side-chat",
  "fullscreen",
  "shortcuts",
  "settings",
];

export function belongsToApp(press: KeyPress): boolean {
  const command = commandOf(press);
  return (
    command !== undefined &&
    ((commandKey(press) && (isMac || press.shiftKey)) || shared.includes(command))
  );
}

const chunk = 32_768;
export function takeChunk(text: string): readonly [string, string] {
  if (text.length <= chunk) return [text, ""];
  const last = text.charCodeAt(chunk - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? chunk + 1 : chunk;
  return [text.slice(0, end), text.slice(end)];
}
