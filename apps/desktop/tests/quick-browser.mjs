import assert from "node:assert/strict";
import { finish, open, problems, safari, shot } from "./browser-kit.mjs";

const quick = async (scheme) => {
  const page = await open(
    scheme,
    { width: 640, height: 220 },
    { label: "quick", live: true },
  );
  page.shots = `quick-${scheme}-`;
  await page.waitForFunction(() => window.qa?.heard["desktop:quick"]);
  await page.waitForTimeout(100);
  return page;
};
const say = (page, mode) =>
  page.evaluate((value) => window.qa.tell("desktop:quick", value), mode);
const sent = (page, name) =>
  page.waitForFunction(
    (id) => window.qa.quick.find(([kind]) => kind === id)?.[1],
    name,
  );

async function ask() {
  const page = await quick("dark");
  await say(page, "ask");
  const field = page.getByRole("textbox", { name: "Быстрый вопрос" });
  await field.fill("Сколько дней до лета?");
  await shot(page, "ask");
  await field.press("Enter");
  assert.equal(
    await (await sent(page, "send")).jsonValue(),
    "Сколько дней до лета?",
  );
  await say(page, "ask");
  assert.equal(await field.inputValue(), "");
  await field.press("Escape");
  await page.waitForFunction(() =>
    window.qa.quick.some(([kind]) => kind === "hide"),
  );
}
async function dictate() {
  const page = await quick("light");
  await say(page, "listen");
  await page.locator(".gx-spot-dot").waitFor();
  await page.waitForTimeout(2_600);
  await shot(page, "listen");
  await say(page, "finish");
  assert.equal(await (await sent(page, "type")).jsonValue(), "Проверь меню");
  await page.locator(".gx-spot").waitFor({ state: "detached" });
  await page.evaluate(() => (window.qa.typed = "moved"));
  await say(page, "listen");
  await page.locator(".gx-spot-dot").waitFor();
  await page.waitForTimeout(2_600);
  await say(page, "finish");
  const field = page.getByRole("textbox", { name: "Быстрый вопрос" });
  await field.waitFor();
  assert.equal(await field.inputValue(), "Проверь меню");
  await shot(page, "moved");
  await say(page, "secret");
  await page.getByText(/Это поле пароля/).waitFor();
  await shot(page, "secret");
}
await Promise.all([ask(), !safari && dictate()]);
assert.deepEqual(problems, []);
await finish();
