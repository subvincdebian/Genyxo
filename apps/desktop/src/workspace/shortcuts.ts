import { allCommands, type Command } from "../native-workspace/menu-items.ts";

const native: readonly Command[] = [
  "undo",
  "redo",
  "cut",
  "copy",
  "paste",
  "select-all",
];
const codes: Readonly<Record<string, string>> = {
  ",": "Comma",
  ";": "Semicolon",
  ".": "Period",
  "/": "Slash",
  "\\": "Backslash",
  "`": "Backquote",
  "[": "BracketLeft",
  "]": "BracketRight",
  "-": "Minus",
  "+": "Equal",
  "←": "ArrowLeft",
  "→": "ArrowRight",
};

export type KeyPress = Readonly<{
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}>;

export function pressOf(shortcut: string): KeyPress {
  const plus = shortcut.endsWith("++");
  const parts = (plus ? shortcut.slice(0, -2) : shortcut).split("+");
  const key = plus ? "+" : (parts.pop() ?? "");
  return {
    code:
      codes[key] ??
      (/^[A-Z]$/.test(key)
        ? `Key${key}`
        : /^\d$/.test(key)
          ? `Digit${key}`
          : key),
    ctrlKey: parts.includes("Ctrl"),
    altKey: parts.includes("Alt"),
    shiftKey: parts.includes("Shift"),
  };
}

const signature = (press: KeyPress) =>
  [press.ctrlKey, press.altKey, press.shiftKey, press.code].join();
export type AppCommand = Command | "side-panel" | "go-file" | "file-tree" | "dictate";
export const goFileKey = "Ctrl+P";
export const fileTreeKey = "Ctrl+Shift+Y";
export const dictateKey = "Ctrl+Shift+D";
export const sidePanelKey = "Ctrl+.";
const extra: readonly (readonly [string, AppCommand])[] = [
  [sidePanelKey, "side-panel"],
  [dictateKey, "dictate"],
  [goFileKey, "go-file"],
  [fileTreeKey, "file-tree"],
  ["Ctrl+R", "reload"],
  ["Ctrl+Shift++", "zoom-in"],
  ["Ctrl+NumpadAdd", "zoom-in"],
  ["Ctrl+NumpadSubtract", "zoom-out"],
  ["Ctrl+Numpad0", "zoom-reset"],
];
const known = new Map<string, AppCommand>([
  ...allCommands().flatMap(({ id, key }) =>
    key && !native.includes(id)
      ? [[signature(pressOf(key)), id] as const]
      : [],
  ),
  ...extra.map(([key, id]) => [signature(pressOf(key)), id] as const),
]);

export const commandOf = (press: KeyPress): AppCommand | undefined =>
  known.get(signature(press));
