import { allCommands, type Command } from "../native-workspace/menu-items.ts";
import { isMac, keySign, keyText } from "./platform.ts";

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
  metaKey?: boolean;
}>;

export function pressOf(shortcut: string): KeyPress {
  const plus = shortcut.endsWith("++");
  const parts = (plus ? shortcut.slice(0, -2) : shortcut).split("+");
  const key = plus ? "+" : (parts.pop() ?? "");
  const code =
    codes[key] ??
    (/^[A-Z]$/.test(key)
      ? `Key${key}`
      : /^\d$/.test(key)
        ? `Digit${key}`
        : key);
  return {
    code: parts.includes("Control") ? `⌃${code}` : code,
    ctrlKey: parts.includes("Ctrl"),
    altKey: parts.includes("Alt"),
    shiftKey: parts.includes("Shift"),
  };
}

const signature = (press: KeyPress) =>
  [press.ctrlKey, press.altKey, press.shiftKey, press.code].join();
export type AppCommand =
  | Command
  | "wide"
  | "side-panel"
  | "go-file"
  | "file-tree"
  | "dictate"
  | "talk"
  | "model"
  | "focus"
  | "regenerate"
  | "copy-answer"
  | "copy-code"
  | "delete-chat"
  | "instructions"
  | `recent-${number}`;
export type Keys = Readonly<
  Record<
    string,
    Readonly<{ binding: string; enabled: boolean; more?: readonly string[] }>
  >
>;
export const goFileKey = keyText("Ctrl+P");
export const fileTreeKey = keyText("Ctrl+Shift+Y");
export const sidePanelKey = keyText("Ctrl+.");
export const activityKey = keyText("Ctrl+Shift+A");
export const wideKey = keyText("Ctrl+Shift+\\");
const extra: readonly (readonly [string, AppCommand])[] = [
  ["Ctrl+.", "side-panel"],
  ["Ctrl+Shift+\\", "wide"],
  ["Ctrl+P", "go-file"],
  ["Ctrl+Shift+Y", "file-tree"],
  ["Ctrl+R", "reload"],
  ["Ctrl+Shift++", "zoom-in"],
  ["Ctrl+NumpadAdd", "zoom-in"],
  ["Ctrl+NumpadSubtract", "zoom-out"],
  ["Ctrl+Numpad0", "zoom-reset"],
];
const chosen: Readonly<Record<string, AppCommand>> = {
  attach: "open-file",
  effort: "model",
  dictate: "dictate",
  voice: "talk",
  focus: "focus",
  regenerate: "regenerate",
  copyLast: "copy-answer",
  copyCode: "copy-code",
  delete: "delete-chat",
  search: "palette",
  new: "new-chat",
  sidebar: "sidebar",
  settings: "settings",
  instructions: "instructions",
  help: "shortcuts",
  prevChat: "prev-chat",
  nextChat: "next-chat",
  ...Object.fromEntries(
    Array.from({ length: 9 }, (_, index) => [
      `recent${index + 1}`,
      `recent-${index + 1}` as const,
    ]),
  ),
};
const own: Readonly<Record<string, readonly [site: string, desktop: string]>> =
  {
    new: ["Ctrl+Shift+KeyO", "Ctrl+KeyN"],
    sidebar: ["Ctrl+Shift+KeyS", "Ctrl+KeyB"],
    regenerate: ["Ctrl+Shift+KeyG", "Ctrl+Shift+KeyR"],
  };
export const bindingHere = (id: string, binding: string) =>
  own[id]?.[0] === binding ? own[id][1] : binding;
export const bindingToSave = (id: string, binding: string) =>
  own[id]?.[1] === binding ? own[id][0] : binding;

export const bindingsHere = (id: string, key: Keys[string]) =>
  [key.binding, ...(key.more ?? [])].map((binding) => bindingHere(id, binding));

const kept: readonly AppCommand[] = ["prev-chat", "next-chat", "open-file"];
const fixed = new Map<string, AppCommand>([
  ...allCommands().flatMap(({ id, key }) =>
    key &&
    !native.includes(id) &&
    (kept.includes(id) || !Object.values(chosen).includes(id))
      ? [[signature(pressOf(key)), id] as const]
      : [],
  ),
  ...extra.map(([key, id]) => [signature(pressOf(key)), id] as const),
]);
const nativeKeys = new Set(
  allCommands().flatMap(({ id, key }) =>
    key && native.includes(id) ? [signature(pressOf(key))] : [],
  ),
);

let current: Keys = {};
let custom = new Map<string, AppCommand>([
  ...allCommands().flatMap(({ id, key }) =>
    key && Object.values(chosen).includes(id)
      ? [[signature(pressOf(key)), id] as const]
      : [],
  ),
  [signature(pressOf("Ctrl+U")), "open-file"],
  [signature(pressOf("Ctrl+Shift+D")), "dictate"],
]);
export function bindKeys(keys: Keys) {
  current = keys;
  custom = new Map(
    Object.entries(chosen).flatMap(([id, command]) => {
      const key = keys[id];
      return key?.enabled
        ? bindingsHere(id, key).map(
            (binding) => [signature(pressOf(binding)), command] as const,
          )
        : [];
    }),
  );
}

const plain = ({
  code: name,
  ctrlKey,
  altKey,
  shiftKey,
  metaKey,
}: KeyPress) => {
  const code = name === "NumpadEnter" ? "Enter" : name;
  return isMac && metaKey !== undefined
    ? {
        code: ctrlKey ? `⌃${code}` : code,
        ctrlKey: metaKey,
        altKey,
        shiftKey,
      }
    : { code, ctrlKey, altKey, shiftKey };
};
export const commandOf = (press: KeyPress): AppCommand | undefined => {
  const mark = signature(plain(press));
  return custom.get(mark) ?? fixed.get(mark);
};
export const fixedCommand = (
  binding: string,
): AppCommand | "edit" | undefined => {
  const mark = signature(pressOf(binding));
  return nativeKeys.has(mark) ? "edit" : fixed.get(mark);
};
export const isKey = (
  id: string,
  press: KeyPress & { isComposing?: boolean },
) => {
  const key = current[id];
  return (
    !press.isComposing &&
    Boolean(key?.enabled) &&
    bindingsHere(id, key).some(
      (binding) => signature(pressOf(binding)) === signature(plain(press)),
    )
  );
};

const signs = Object.fromEntries(
  Object.entries(codes).map(([sign, code]) => [
    code,
    code === "Equal" ? "=" : sign,
  ]),
);
const names: Readonly<Record<string, string>> = {
  ...signs,
  Escape: "Esc",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Quote: "'",
};
const macOrder = ["Control", "Alt", "Shift", "Ctrl"];
const rank = (part: string) =>
  macOrder.includes(part) ? macOrder.indexOf(part) : macOrder.length;
const ordered = (parts: readonly string[]) =>
  isMac ? [...parts].sort((left, right) => rank(left) - rank(right)) : parts;
export const keyCaps = (binding: string): readonly string[] =>
  ordered(binding.split("+")).map(
    (part) => names[part] ?? keySign(part.replace(/^(Key|Digit)/, "")),
  );
export function keyOf(command: AppCommand, fallback = ""): string {
  const id = Object.keys(chosen).find((name) => chosen[name] === command);
  const key = id ? current[id] : undefined;
  if (!id || !key) return keyText(fallback);
  return key.enabled
    ? keyCaps(bindingHere(id, key.binding)).join(isMac ? "" : "+")
    : "";
}
export function acceleratorOf(command: AppCommand, fallback = ""): string {
  const id = Object.keys(chosen).find((name) => chosen[name] === command);
  const key = id ? current[id] : undefined;
  const text =
    !id || !key ? fallback : key.enabled ? bindingHere(id, key.binding) : "";
  if (!text) return "";
  const press = pressOf(text);
  const control = press.code.startsWith("⌃");
  return [
    control && "Ctrl",
    press.ctrlKey && "Cmd",
    press.altKey && "Alt",
    press.shiftKey && "Shift",
    control ? press.code.slice(1) : press.code,
  ]
    .filter(Boolean)
    .join("+");
}
export const withKey = (label: string, command: AppCommand) => {
  const key = keyOf(command);
  return key ? `${label} (${key})` : label;
};
