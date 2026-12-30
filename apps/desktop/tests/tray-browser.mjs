import assert from "node:assert/strict";
import { finish, open, problems } from "./browser-kit.mjs";

const page = await open("dark", undefined, { lang: "en" });
const composer = page.locator(".gx-composer textarea").first();
await composer.waitFor();
const tray = (id) =>
  page.evaluate((value) => window.qa.tell("desktop:tray", value), id);
const face = (check, value) =>
  page.waitForFunction(
    ([text, wanted]) =>
      window.qa.face?.here &&
      JSON.stringify(window.qa.face[text]).includes(wanted),
    [check, value],
  );
const steps = () => page.evaluate(() => window.qa.leave ?? []);

await face("facts", "Balance: 1,284 credits");
await face("facts", "Spent today: 0");
await face("words", "Reset window position");

await tray("task");
await page.locator(".gx-code-view").first().waitFor();
await tray("new");
await composer.waitFor();

await tray("settings");
const settings = page.locator(".gx-dialog.is-settings");
await settings.waitFor();
const language = settings.locator("#language select, select").first();
await language.selectOption("uk");
await face("words", "Новий чат");
await language.selectOption("en");
await face("words", "New chat");
await page.keyboard.press("Escape");
await settings.waitFor({ state: "detached" });

await tray("quit");
await page.waitForFunction(() => window.qa.leave?.includes("quit"));
assert.deepEqual(await steps(), ["heard", "quit"]);

await composer.fill("not sent yet");
await tray("quit");
await page.getByText("Leave now?").waitFor();
assert.deepEqual((await steps()).slice(2), ["heard", "show"]);
await page.keyboard.press("Escape");
await page.getByText("Leave now?").waitFor({ state: "detached" });
assert.equal((await steps()).length, 4);

await finish();
assert.deepEqual(problems, []);
console.log("PASS");
