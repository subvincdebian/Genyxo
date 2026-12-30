import assert from "node:assert/strict";
import { button, finish, open, problems, shot } from "./browser-kit.mjs";

const emit = (page, value) =>
  page.evaluate((item) => window.qa.emit(item), value);
const turns = (page) =>
  page.evaluate(() => window.qa.turns.map((turn) => turn.message));
const sent = (page, count) =>
  page.waitForFunction((size) => window.qa.turns.length === size, count);
const field = (page) => page.locator(".gx-main textarea");
const queue = (page) => page.getByRole("list", { name: "Сообщения в очереди" });
const item = (page, text) =>
  queue(page).locator("li.is-user", { hasText: text });

async function start(page) {
  await page
    .locator(".gx-row", { hasText: "Идеи для сайта" })
    .getByRole("button")
    .first()
    .click();
  await field(page).fill("Первый вопрос");
  await page.keyboard.press("Enter");
  await sent(page, 1);
  await emit(page, { token: "Думаю над ответом" });
}

async function wait(page) {
  await page.getByPlaceholder("Ctrl+Enter: добавить в очередь").waitFor();
  await field(page).fill("Второй вопрос");
  await button(page, "Добавить в очередь").waitFor();
  await page.keyboard.press("Control+Enter");
  await field(page).fill("Третий вопрос");
  await page.keyboard.press("Enter");
  await item(page, "Второй вопрос").waitFor();
  await item(page, "Третий вопрос").waitFor();
  await field(page).fill("Лишний вопрос");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  assert.equal((await turns(page)).length, 1);
  await button(page, "Остановить").waitFor();
  await shot(page, "queue");
}

async function cancel(page) {
  await button(item(page, "Лишний вопрос"), "Отменить и изменить").click();
  await item(page, "Лишний вопрос").waitFor({ state: "detached" });
  assert.equal(await field(page).inputValue(), "Лишний вопрос");
  await field(page).fill("");
}

async function next(page) {
  await emit(page, { status: "done", messageId: 71 });
  await sent(page, 2);
  assert.equal((await turns(page))[1], "Второй вопрос");
  await item(page, "Второй вопрос").waitFor({ state: "detached" });
  await page.waitForTimeout(400);
  assert.equal((await turns(page)).length, 2);
}

async function now(page) {
  await button(item(page, "Третий вопрос"), "Отправить сейчас").click();
  await item(page, "Третий вопрос").getByText("Отправляю").waitFor();
  assert.equal((await turns(page)).length, 2);
  await emit(page, { status: "stopped" });
  await sent(page, 3);
  assert.equal((await turns(page))[2], "Третий вопрос");
  await emit(page, { token: "Готово." });
  await emit(page, { status: "done", messageId: 73 });
  await queue(page).waitFor({ state: "detached" });
}

async function own(page) {
  const mine = page.locator(".gx-message.is-user", { hasText: "А дальше?" });
  await shot(page, "own-buttons");
  await button(mine, "Изменить в поле ввода").click();
  assert.equal(await field(page).inputValue(), "А дальше?");
  await field(page).fill("");
  await button(mine, "Отправить ещё раз").click();
  await sent(page, 4);
  assert.equal((await turns(page))[3], "А дальше?");
  await emit(page, { token: "Дальше макет." });
  await emit(page, { status: "done", messageId: 75 });
  await button(mine.first(), "Новая ветка отсюда").click();
  await page.getByText("Ветка чата").waitFor();
  assert.equal(await field(page).inputValue(), "А дальше?");
}

try {
  await Promise.all(
    ["dark", "light"].map(async (scheme) => {
      const page = await open(
        scheme,
        { width: 1280, height: 860 },
        { live: true },
      );
      page.shots = `${scheme}-`;
      try {
        for (const run of [start, wait, cancel, next, now, own])
          await run(page);
      } catch (error) {
        await shot(page, "failed");
        throw error;
      }
    }),
  );
  assert.deepEqual(problems, []);
  console.log("PASS");
} finally {
  await finish();
}
