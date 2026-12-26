import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";

export type DesktopMenuWindowAction =
  "new-code-window" | "main-window" | "full-screen" | "minimize" | "toggle-maximize" | "close-window" | "drag";
export type DesktopWindowState = "normal" | "maximized" | "fullscreen";
export type MenuFolder = {
  name: string;
  entries: string[];
  truncated: boolean;
};
export type MenuPreview = {
  view: "file" | "html";
  name: string;
  text: string;
  shortened: boolean;
};
export type ReceivedMenuPreview = { receipt: number; preview: MenuPreview };

// Do not echo raw IPC errors, which can contain implementation or parser details.
export function desktopMenuError(error: unknown):
  | "foreground"
  | "host"
  | "busy"
  | "conflict"
  | "preview"
  | "confirmation"
  | "timeout"
  | "elevated"
  | "failed" {
  const message = typeof error === "string" ? error : error instanceof Error ? error.message : "";
  if (message === "desktop-menu-background") return "foreground";
  if (message === "desktop-menu-untrusted" ||
      message === "Move preview: source unavailable" ||
      /^Command desktop_menu_(window|pick_folder|open_terminal|move_preview|receive_preview|confirm_preview) (not allowed by ACL|not found)$/.test(message)) return "host";
  if (message === "A desktop action is already open") return "busy";
  if (message === "Close the existing Code window before moving a preview" ||
      message === "Close the Code window first") return "conflict";
  if (message === "Move preview: invalid local preview" ||
      message === "Unable to move local preview") return "preview";
  if (message === "Move preview: confirmation unavailable") return "confirmation";
  if (message === "Move preview: Code window did not acknowledge") return "timeout";
  if (message === "Open Genyxo Desktop without administrator privileges to use Command Prompt") return "elevated";
  return "failed";
}

export function isDesktopMenuHost(): boolean {
  return (
    isTauri() && !import.meta.env.DEV && /Windows|Macintosh/i.test(navigator.userAgent)
  );
}
export function isCodeMenuWindow(): boolean {
  return (
    isDesktopMenuHost() && getCurrentWebviewWindow().label === "code-window"
  );
}
export async function desktopMenuWindow(
  action: DesktopMenuWindowAction,
): Promise<void> {
  if (!isDesktopMenuHost())
    throw new Error("Desktop window actions unavailable");
  await invoke("desktop_menu_window", { action });
}
export async function desktopWindowState(): Promise<DesktopWindowState> {
  if (!isDesktopMenuHost()) return "normal";
  const state = await invoke<unknown>("desktop_window_state");
  return state === "maximized" || state === "fullscreen" ? state : "normal";
}
export async function openManualTerminal(): Promise<boolean> {
  if (!isDesktopMenuHost())
    throw new Error("Windows Command Prompt unavailable");
  const opened = await invoke<unknown>("desktop_menu_open_terminal");
  if (typeof opened !== "boolean") throw new Error("Invalid terminal result");
  return opened;
}
const PREVIEW_UNITS = 48 * 1024;
function isMenuPreview(value: unknown): value is MenuPreview {
  return (
    typeof value === "object" && value !== null &&
    Object.keys(value).length === 4 &&
    "view" in value && (value.view === "file" || value.view === "html") &&
    "name" in value && typeof value.name === "string" &&
    value.name.length > 0 && value.name.length <= 255 &&
    value.name !== "." && value.name !== ".." &&
    Array.from(value.name).every((ch) => {
      const c = ch.charCodeAt(0);
      return c >= 32 && !(c >= 127 && c <= 159) && !"/\\:".includes(ch);
    }) &&
    !/[\u202a-\u202e\u2066-\u2069]/u.test(value.name) &&
    (value.view !== "html" || /\.html?$/i.test(value.name)) &&
    "text" in value && typeof value.text === "string" && value.text.length <= PREVIEW_UNITS &&
    new TextEncoder().encode(value.text).length <= 3 * PREVIEW_UNITS &&
    Array.from(value.text).every((ch) => ch.charCodeAt(0) >= 32 || "\t\r\n".includes(ch)) &&
    "shortened" in value && typeof value.shortened === "boolean"
  );
}
function isReceipt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 0xffffffff;
}
export async function moveMenuPreview(preview: MenuPreview): Promise<boolean> {
  if (!isDesktopMenuHost() || isCodeMenuWindow() || !isMenuPreview(preview))
    throw new Error("Unable to move local preview");
  const moved = await invoke<unknown>("desktop_menu_move_preview", { preview });
  if (typeof moved !== "boolean") throw new Error("Invalid move result");
  return moved;
}
export async function receiveMenuPreview(): Promise<ReceivedMenuPreview | null> {
  if (!isCodeMenuWindow()) throw new Error("Unable to receive local preview");
  const result = await invoke<unknown>("desktop_menu_receive_preview");
  if (result === null) return null;
  if (
    typeof result !== "object" || result === null || Object.keys(result).length !== 2 ||
    !("receipt" in result) || !isReceipt(result.receipt) ||
    !("preview" in result) || !isMenuPreview(result.preview)
  ) throw new Error("Invalid local preview transfer");
  return { receipt: result.receipt, preview: result.preview };
}
export async function confirmMenuPreview(receipt: number): Promise<void> {
  if (!isCodeMenuWindow() || !isReceipt(receipt))
    throw new Error("Unable to confirm local preview");
  await invoke("desktop_menu_confirm_preview", { receipt });
}
export async function pickMenuFolder(): Promise<MenuFolder | null> {
  if (!isDesktopMenuHost())
    throw new Error("Native folder chooser unavailable");
  const value = await invoke<unknown>("desktop_menu_pick_folder");
  if (value === null) return null;
  const okName = (s: unknown): s is string =>
    typeof s === "string" &&
    s.length > 0 &&
    s.length <= 1024 &&
    s !== "." &&
    s !== ".." &&
    Array.from(s).every(
      (c) =>
        c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127 && !"/\\:".includes(c),
    ) &&
    !/[\u202a-\u202e\u2066-\u2069]/u.test(s);
  if (
    typeof value === "object" &&
    value &&
    Object.keys(value).length === 3 &&
    "name" in value &&
    okName(value.name) &&
    "entries" in value &&
    Array.isArray(value.entries) &&
    value.entries.length <= 128 &&
    value.entries.every(okName) &&
    "truncated" in value &&
    typeof value.truncated === "boolean"
  )
    return {
      name: value.name,
      entries: value.entries,
      truncated: value.truncated,
    };
  throw new Error("Invalid folder summary");
}
