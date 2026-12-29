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
async function selected(scheme) {
  const page = await open(
    scheme,
    { width: 440, height: 440 },
    { label: "quick", live: true },
  );
  page.shots = `select-${scheme}-`;
  await page.waitForFunction(() => window.qa?.heard["desktop:quick"]);
  await page.waitForTimeout(100);
  const show = (selection) =>
    page.evaluate((value) => {
      window.qa.selection = value;
      window.qa.tell("desktop:quick", "select");
    }, selection);
  const words =
    "  Доброе утро отчет готов, отправлю севодня после обеда если нужны правки пишите до пятницы\n";
  await show({ text: words, problem: "", above: false });
  const wish = page.getByRole("textbox", { name: "Что сделать с текстом" });
  await wish.waitFor();
  await page.waitForTimeout(250);
  await shot(page, "choose");
  assert.equal(await page.evaluate(() => window.qa.helped), undefined);
  await wish.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.evaluate(() => (window.qa.helpDelay = 700));
  await page.keyboard.press("Enter");
  await page.getByText("Работаю с текстом").waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await shot(page, "working");
  const replace = page.getByRole("button", { name: "Заменить" });
  await replace.waitFor();
  await page.waitForTimeout(250);
  await shot(page, "ready");
  assert.deepEqual(await page.evaluate(() => window.qa.helped), [
    { text: words, action: "fix", language: "ru" },
  ]);
  await page.evaluate(() => (window.qa.replaced = "moved"));
  await page.keyboard.press("Enter");
  await page.getByText(/Окно сменилось/).waitFor();
  await shot(page, "moved");
  await page.evaluate(() => {
    window.qa.replaced = "typed";
    window.qa.quick = [];
  });
  await replace.click();
  const put = await (await sent(page, "replace")).jsonValue();
  assert.match(put, /^ {2}Доброе утро![^]+пятницы\.\n$/);
  await page.locator(".gx-mark").waitFor({ state: "detached" });
  await page.evaluate(() => {
    window.qa.helpFails = true;
    window.qa.helpDelay = 0;
  });
  await show({ text: "Привет", problem: "", above: true });
  await wish.fill("Сделай вежливее");
  await wish.press("Enter");
  await page.getByText(/Не хватает кредитов/).waitFor();
  assert.equal(await wish.inputValue(), "Сделай вежливее");
  await shot(page, "refused");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.locator(".gx-mark").waitFor({ state: "detached" });
  await show({ text: "", problem: "none", above: false });
  await page.getByText(/Выделите текст в любой программе/).waitFor();
  await shot(page, "none");
  await page.keyboard.press("Escape");
  await page.locator(".gx-mark").waitFor({ state: "detached" });
}
await Promise.all([
  ask(),
  !safari && dictate(),
  selected("dark"),
  selected("light"),
]);
assert.deepEqual(problems, []);
await finish();
