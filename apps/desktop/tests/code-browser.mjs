import assert from "node:assert/strict";
import { button, finish, open, problems, shot } from "./browser-kit.mjs";

const size = { width: 1440, height: 900 };
const block = (value) =>
  `\`\`\`genyxo-action\n${JSON.stringify(value)}\n\`\`\``;

async function strip(page) {
  await button(page, "Code").click();
  await page.getByRole("heading", { name: "Что нужно сделать?" }).waitFor();
  await shot(page, "code-empty");
  for (const name of ["По расписанию", "Проекты", "Библиотека", "Плагины"]) {
    await button(page, name).click();
    assert.equal(
      await button(page, "Code").getAttribute("aria-pressed"),
      "true",
      name,
    );
  }
  await shot(page, "code-section");
  await button(page, "Новая задача").first().click();

  await button(page, "Место: этот компьютер").click();
  await page.getByRole("menuitemradio", { name: /Этот компьютер/ }).waitFor();
  await page.getByText("В разработке", { exact: true }).waitFor();
  await shot(page, "code-place");
  await page.getByRole("menuitem", { name: /Подключить сервер/ }).click();
  await page.getByLabel("Адрес сервера").fill("new-server");
  await page.keyboard.press("Enter");
  await page.getByText("ssh new-server").waitFor();
  await shot(page, "server-key");
  await button(page, "Другой сервер").click();
  await page.getByLabel("Адрес сервера").fill("build-server");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "app", exact: true }).click();
  await page.getByText("/home/qa/app").waitFor();
  await shot(page, "server-folder");
  await button(page, "Работать здесь").click();
  await button(page, "Место: build-server").waitFor();
  await button(page, "Место: build-server").click();
  await page.getByRole("menuitemradio", { name: /Этот компьютер/ }).click();

  await button(page, "Папка: site").waitFor();
  await button(page, "Папка: site").click();
  await page.locator(".gx-item-pair", { hasText: "api" }).hover();
  await button(page, "Закрепить api").click();
  await shot(page, "code-folder");
  await page.keyboard.press("Escape");
  await button(page, "Доверять папке").click();
  await button(page, "Ветка: main").click();
  await page.getByText("Незакоммиченных файлов: 1").waitFor();
  await page.getByLabel("Найти или создать ветку").fill("fix menu");
  await page.getByRole("menuitem", { name: /отдельной копии/ }).waitFor();
  await shot(page, "code-branch");
  await page.getByRole("menuitem", { name: /В этой папке/ }).click();
  await button(page, "Ветка: fix-menu").waitFor();

  await page.evaluate(() => (window.qa.refuse = true));
  await button(page, "Права агента: Спрашивать всегда").click();
  await shot(page, "code-access");
  await page.getByRole("menuitemradio", { name: /Полный доступ/ }).click();
  await page.waitForTimeout(150);
  await button(page, "Права агента: Спрашивать всегда").waitFor();
  await page.evaluate(() => (window.qa.refuse = false));
  await button(page, "Права агента: Спрашивать всегда").click();
  await page.getByRole("menuitemradio", { name: /Правки без вопросов/ }).click();
  await button(page, "Права агента: Правки без вопросов").waitFor();
}

async function writing(page) {
  const area = page.locator("textarea");
  await area.fill("");
  const voice = button(page, "Голосовой чат");
  await voice.waitFor();
  await area.pressSequentially("Почини @men");
  await button(page, "Отправить").waitFor();
  assert.equal(await voice.count(), 0);
  await page.getByRole("option", { name: /Menu\.tsx/ }).waitFor();
  await shot(page, "menu-at");
  await page.keyboard.press("Enter");
  assert.equal(await area.inputValue(), "Почини @src/menu/Menu.tsx ");
  await area.fill("");
  await area.pressSequentially("/пла");
  await page.getByRole("option", { name: /Режим плана/ }).waitFor();
  await page.keyboard.press("Enter");
  await page.locator(".gx-mode", { hasText: "План" }).waitFor();
  assert.equal(await area.inputValue(), "");
  await area.pressSequentially("/xyz");
  await page.waitForTimeout(80);
  assert.equal(await page.locator(".gx-quick").count(), 0);
  await area.fill("");

  await button(page, "Добавить").click();
  await page.getByRole("combobox", { name: "Поиск по меню" }).waitFor();
  await shot(page, "menu-plus");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".gx-quick").count(), 0);
  await button(page, "Добавить").click();
  await page.getByRole("option", { name: /Рисунок/ }).click();
  const canvas = page.locator("canvas");
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + 220, { steps: 12 });
  await page.mouse.move(box.x + 420, box.y + 90, { steps: 12 });
  await page.mouse.up();
  await shot(page, "sketch");
  await page.locator("dialog").getByRole("button", { name: "Добавить" }).click();
  await page.getByText("Рисунок.png").waitFor();
  await button(page, "Убрать Рисунок.png").click();

  await area.fill("Измени меню");
  await page.keyboard.press("Enter");
  await button(page, "Остановить").waitFor();
  const emit = (value) => page.evaluate((item) => window.qa.emit(item), value);
  await emit({ status: "conversation", conversationId: 12 });
  await emit({ token: "1. Открыть меню\n2. Исправить отступ" });
  await emit({ status: "done" });
  await button(page, "Начать по плану").waitFor();
  await shot(page, "plan-ready");
  await button(page, "Начать по плану").click();
  await page.waitForFunction(() => window.qa.turns.length === 2);
  assert.equal(await page.locator(".gx-mode", { hasText: "План" }).count(), 0);
  await emit({ token: `Проверяю.\n\n${block({ tool: "run", command: "npm test" })}` });
  await emit({ status: "done" });
  await button(page, "Выполнить").waitFor();
  await shot(page, "ask-command");
  await button(page, "Выполнить").click();
  await page.waitForFunction(() => window.qa.turns.length === 3);
  await emit({ token: "Готово." });
  await emit({ status: "done" });
  await button(page, "Голосовой чат").waitFor();
}

async function talking(page) {
  await button(page, "Голосовой чат").click();
  await page.getByRole("dialog", { name: "Выберите голос" }).waitFor();
  await shot(page, "voice-pick");
  await button(page, "Следующий голос").click();
  await button(page, "Выбрать Sulafat").click();
  const panel = page.getByRole("region", { name: "Голосовой чат" });
  await panel.waitFor();
  const before = await page.evaluate(() => window.qa.turns.length);
  await page.waitForFunction((count) => window.qa.turns.length > count, before, {
    timeout: 15_000,
  });
  await panel.getByText("Проверь меню").waitFor();
  await button(page, "Выключить микрофон").click();
  const emit = (value) => page.evaluate((item) => window.qa.emit(item), value);
  await emit({ status: "conversation", conversationId: 12 });
  await emit({ token: "Меню в порядке. Всё работает." });
  await emit({ status: "done" });
  await panel.getByText("Говорю").waitFor();
  await panel.getByText(/Меню в порядке/).waitFor();
  await shot(page, "voice-talk");
  await panel.getByText("Микрофон выключен").waitFor();
  await button(page, "Выключить звук").click();
  await button(page, "Голос и скорость").click();
  await shot(page, "voice-settings");
  await page.getByRole("slider").fill("4");
  await page.keyboard.press("Escape");
  await button(page, "Свернуть").click();
  await shot(page, "voice-small");
  await button(page, "Завершить").click();
  await panel.waitFor({ state: "detached" });
  await button(page, "Голосовой чат").waitFor();
  await page.keyboard.press("Control+Shift+D");
  await page.getByRole("group", { name: "Диктовка" }).waitFor();
  await page.keyboard.press("Escape");
}

try {
  await Promise.all(
    ["dark", "light"].map(async (scheme) => {
      const page = await open(scheme, size, { live: true });
      if (scheme === "light") page.shots = "light-";
      try {
        await strip(page);
        await writing(page);
        await talking(page);
      } catch (error) {
        await shot(page, "failed");
        throw error;
      }
    }),
  );
  const chat = await open("dark", { width: 800, height: 720 }, { live: true });
  await button(chat, "Добавить").click();
  await chat.getByRole("option", { name: /Поиск в интернете/ }).waitFor();
  await shot(chat, "chat-plus");
  assert.ok((await chat.locator(".gx-quick").boundingBox()).y >= 0);
  await chat.keyboard.press("Escape");
  await button(chat, "Code").click();
  await shot(chat, "code-small");
  assert.deepEqual(problems, []);
  console.log("PASS");
} finally {
  await finish();
}
