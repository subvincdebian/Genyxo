import assert from "node:assert/strict";
import test from "node:test";
import { commandKey, keyText, systemText } from "../src/workspace/platform.ts";
import { splitTip } from "../src/workspace/tooltip-text.ts";

test("keys are written the Mac way only on a Mac", () => {
  assert.equal(keyText("Ctrl+Shift+K", true), "⇧⌘K");
  assert.equal(keyText("Control+Ctrl+F", true), "⌃⌘F");
  assert.equal(keyText("Alt+Ctrl+Shift+N", true), "⌥⇧⌘N");
  assert.equal(keyText("Ctrl++", true), "⌘+");
  assert.equal(keyText("Control+`", true), "⌃`");
  assert.equal(keyText("Bold (Ctrl+B)", true), "Bold (⌘B)");
  assert.equal(keyText("Add Ctrl, Alt or Shift", true), "Add ⌘, ⌥ or ⇧");
  assert.equal(keyText("Ctrl+Shift+K", false), "Ctrl+Shift+K");
  assert.deepEqual(splitTip("Bold (⇧⌘B)"), { text: "Bold", keys: "⇧⌘B" });
});
test("texts about Windows name macOS, but windows stay windows", () => {
  assert.equal(
    systemText("Mit Windows starten", "Запускать вместе с Windows", true),
    "Mit macOS starten",
  );
  assert.equal(systemText("Windows", "Окна", true), "Windows");
  for (const [from, to] of [
    ["Show in Explorer", "Show in Finder"],
    ["Показать в Проводнике", "Показать в Finder"],
    ["Показати у Провіднику", "Показати у Finder"],
    ["Mostrar en el Explorador", "Mostrar en el Finder"],
    ["Afficher dans l’Explorateur", "Afficher dans le Finder"],
  ])
    assert.equal(systemText(from, "Показать в Проводнике", true), to);
  assert.equal(
    systemText("Show in Explorer", "Показать в Проводнике", false),
    "Show in Explorer",
  );
});
test("the command key is ⌘ on a Mac and Ctrl elsewhere", () => {
  const press = { ctrlKey: true, metaKey: false };
  assert.equal(commandKey(press, true), false);
  assert.equal(commandKey(press, false), true);
  assert.equal(commandKey({ ctrlKey: false, metaKey: true }, true), true);
});
test("on a Mac shortcuts follow ⌘ and leave Control to the terminal", async () => {
  Object.defineProperty(globalThis, "navigator", {
    value: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" },
    configurable: true,
  });
  const { registerHooks } = await import("node:module");
  const hooks = registerHooks({
    resolve: (name, context, next) => {
      const found = next(name, context);
      return found.url.includes("/src/")
        ? { ...found, url: `${found.url}?mac` }
        : found;
    },
  });
  const { commandOf, acceleratorOf, keyCaps, keyOf } =
    await import("../src/workspace/shortcuts.ts");
  const { belongsToApp } = await import("../src/workspace/terminal-input.ts");
  hooks.deregister();
  const press = (code, held = {}) => ({
    code,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    ...held,
  });
  assert.equal(commandOf(press("KeyK", { metaKey: true })), "palette");
  assert.equal(commandOf(press("KeyK", { ctrlKey: true })), undefined);
  assert.equal(commandOf(press("Backquote", { ctrlKey: true })), "terminal");
  assert.equal(commandOf(press("BracketLeft", { metaKey: true })), "back");
  assert.equal(belongsToApp(press("KeyR", { ctrlKey: true })), false);
  assert.equal(belongsToApp(press("KeyK", { metaKey: true })), true);
  assert.equal(acceleratorOf("terminal", "Control+`"), "Ctrl+Backquote");
  assert.equal(acceleratorOf("fullscreen", "Control+Ctrl+F"), "Ctrl+Cmd+KeyF");
  assert.equal(acceleratorOf("palette", "Ctrl+K"), "Cmd+KeyK");
  assert.equal(keyOf("palette", "Ctrl+K"), "⌘K");
  assert.deepEqual(keyCaps("Ctrl+Shift+KeyD"), ["⇧", "⌘", "D"]);
});
