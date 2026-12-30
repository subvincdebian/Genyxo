import assert from "node:assert/strict";
import {
  button,
  finish,
  open,
  problems,
  safari,
  shot,
} from "./browser-kit.mjs";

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
  await page.getByRole("menuitem", { name: /SSH-сервер/ }).click();
  await page.getByRole("menuitemradio", { name: /build-server/ }).waitFor();
  await page.getByPlaceholder("Найти сервер").fill("10.0");
  await shot(page, "code-ssh-menu");
  assert.equal(
    await page.getByRole("menuitemradio", { name: /staging/ }).count(),
    0,
  );
  await page.getByRole("menuitem", { name: /Подключить сервер/ }).click();
  await shot(page, "server-window");
  await button(page, "Выбрать файл…").click();
  await page.getByText("D:\\keys\\config").waitFor();
  await button(page, "Обычный файл").click();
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
  await button(page, "Папка: site").click();
  await page.getByRole("menuitem", { name: /Новый проект/ }).click();
  await shot(page, "project-new");
  const choose = async (id) => {
    await page.evaluate((next) => (window.qa.choice = next), id);
    await page
      .getByRole("button", {
        name: id === "site" ? /^Выбрать папку/ : /^Добавить папку/,
      })
      .click();
  };
  await choose("site");
  await choose("api");
  await shot(page, "project-parts");
  await button(page, "Создать").click();
  await page.evaluate(() => (window.qa.choice = null));
  await page.getByText("site +1").waitFor();
  await button(page, "Доверять папке").click();
  await button(page, "Папка: site").click();
  await page.getByRole("menuitem", { name: /И ещё api/ }).click();
  await page.getByText("Открыть репозиторий на GitHub").waitFor();
  await shot(page, "folder-actions");
  await button(page, "Убрать api из проекта").click();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Escape");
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
  await page
    .getByRole("menuitemradio", { name: /Правки без вопросов/ })
    .click();
  await button(page, "Права агента: Правки без вопросов").waitFor();
}

async function writing(page) {
  const area = page.locator("textarea");
  await area.fill("");
  const voice = button(page, "Голосовой чат");
  if (!safari) await voice.waitFor();
  await area.pressSequentially("Почини @men");
  await button(page, "Отправить").waitFor();
  assert.equal(await voice.count(), 0);
  await page.getByRole("option", { name: /Menu\.tsx/ }).waitFor();
  await shot(page, "menu-at");
  await page.keyboard.press("Enter");
  assert.equal(await area.inputValue(), "Почини @src/menu/Menu.tsx ");
  await page.waitForTimeout(100);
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
  const canvas = page.locator(".gx-sketch");
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + 220, { steps: 12 });
  await page.mouse.move(box.x + 420, box.y + 90, { steps: 12 });
  await page.mouse.up();
  await shot(page, "sketch");
  await page
    .locator("dialog")
    .getByRole("button", { name: "Добавить" })
    .click();
  await page.getByText("Рисунок.png").waitFor();
  await button(page, "Убрать Рисунок.png").click();

  await area.fill("Измени меню");
  await page.keyboard.press("Enter");
  await button(page, "Остановить").waitFor();
  const emit = (value) => page.evaluate((item) => window.qa.emit(item), value);
  await emit({ status: "conversation", conversationId: 12 });
  await emit({
    token:
      'Исправлю меню.\n\n```genyxo-plan\n{"steps": ["Открыть меню", "Исправить отступ", "Проверить тестами"]}\n```',
  });
  await emit({ status: "done" });
  await button(page, "Начать по плану").waitFor();
  assert.equal(await page.locator(".gx-plan li").count(), 3);
  await button(page, "Изменить план").click();
  assert.equal((await area.inputValue()).trim(), "Измени план:");
  await area.fill("");
  await shot(page, "plan-ready");
  await button(page, "Начать по плану").click();
  await page.waitForFunction(() => window.qa.turns.length === 2);
  assert.equal(await page.locator(".gx-mode", { hasText: "План" }).count(), 0);
  await emit({
    token: `Проверяю.\n\n\`\`\`genyxo-plan\n{"done": 2}\n\`\`\`\n\n${block({ tool: "run", command: "npm test" })}`,
  });
  await emit({ status: "done" });
  await button(page, "Выполнить").waitFor();
  assert.equal(await page.locator('.gx-plan li[data-state="done"]').count(), 2);
  assert.equal(await button(page, "Начать по плану").count(), 0);
  await shot(page, "ask-command");
  await button(page, "Выполнить").click();
  await page.waitForFunction(() => window.qa.turns.length === 3);
  await emit({ token: "Готово." });
  await emit({ status: "done" });
  if (!safari) await button(page, "Голосовой чат").waitFor();
}

async function context(page) {
  const emit = (value) => page.evaluate((item) => window.qa.emit(item), value);
  await page.locator("textarea").fill("Продолжай");
  await page.keyboard.press("Enter");
  await button(page, "Остановить").waitFor();
  await emit({ status: "activity", step: "Summarizing earlier messages" });
  await page.getByText("Сжимаю начало чата").waitFor();
  await emit({
    status: "context",
    context: {
      used: 74_300,
      limit: 100_000,
      parts: { messages: 38_000, files: 24_300, project: 0, summary: 12_000 },
      sent: 71_904,
      compacted: true,
    },
  });
  await emit({ token: "Готово." });
  await emit({ status: "done" });
  await button(page, "Контекст: заполнен на 74%").click();
  await page.getByText("Посчитала модель").waitFor();
  await shot(page, "context");
  await button(page, "Сжать сейчас").click();
  await button(page, "Контекст: заполнен на 6%").waitFor();
  await page.keyboard.press("Escape");
}

async function talking(page) {
  await button(page, "Голосовой чат").click();
  const picker = page.getByRole("dialog", { name: "Выберите голос" });
  await picker.waitFor();
  await picker.getByText("Звучит пример").waitFor();
  await shot(page, "voice-pick");
  const track = await page.locator(".gx-voices").boundingBox();
  const middle = track.y + track.height / 2;
  await page.mouse.move(track.x + 300, middle);
  await page.mouse.down();
  await page.mouse.move(track.x + 215, middle, { steps: 6 });
  await shot(page, "voice-drag");
  await page.mouse.move(track.x + 180, middle, { steps: 4 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await button(page, "Выбрать Sulafat").waitFor();
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const { prototype } = AnalyserNode;
    const read = prototype.getFloatTimeDomainData;
    prototype.getFloatTimeDomainData = (samples) => samples.fill(0);
    window.qa.listen = () => {
      prototype.getFloatTimeDomainData = read;
    };
  });
  await button(page, "Выбрать Sulafat").click();
  const stage = page.getByRole("dialog", { name: "Голосовой чат" });
  await stage.waitFor();
  await page.waitForTimeout(140);
  await shot(page, "voice-grow");
  await stage.getByText(/Пока вас не слышу/).waitFor({ timeout: 15_000 });
  await shot(page, "voice-deaf");
  await button(page, "Настройки голоса").click();
  const other = page
    .getByRole("radiogroup", { name: "Микрофон" })
    .getByRole("radio", { checked: false })
    .last();
  const label = await other.getAttribute("title");
  await other.click();
  await page.getByRole("radio", { name: label, checked: true }).waitFor();
  await shot(page, "voice-microphones");
  await page.keyboard.press("Escape");
  await stage.getByText(/Перебить можно/).waitFor();
  const before = await page.evaluate(() => {
    window.qa.listen();
    window.qa.pause = 2_600;
    return window.qa.turns.length;
  });
  await page.waitForFunction(
    (count) => window.qa.turns.length > count,
    before,
    {
      timeout: 15_000,
    },
  );
  await stage.getByText("И ещё Проверь меню").waitFor();
  const [said, ...others] = await page.evaluate(
    (count) => window.qa.turns.slice(count).map((turn) => turn.message),
    before,
  );
  assert.match(said, /И ещё Проверь меню/);
  assert.equal(others.length, 0);
  await button(page, "Выключить микрофон").click();
  await shot(page, "voice-think");
  const emit = (value) => page.evaluate((item) => window.qa.emit(item), value);
  await emit({ status: "conversation", conversationId: 12 });
  await emit({ token: "Меню в порядке. Всё работает." });
  await emit({ status: "done" });
  await stage.getByText("Говорю").waitFor();
  await stage.getByText(/порядке/).waitFor();
  await page.waitForTimeout(700);
  await shot(page, "voice-talk");
  await stage.getByText("Микрофон выключен").waitFor();
  await button(page, "Выключить звук").click();
  await button(page, "Настройки голоса").click();
  await shot(page, "voice-settings");
  await page.getByRole("slider").fill("4");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await stage.waitFor({ state: "detached" });
  const panel = page.getByRole("region", { name: "Голосовой чат" });
  await panel.waitFor();
  await shot(page, "voice-small");
  const edge = await page.locator(".gx-composer").boundingBox();
  assert.ok(edge.y + edge.height <= size.height, "composer is cut off");
  await button(page, "На весь экран").click();
  await stage.waitFor();
  await button(page, "Завершить").click();
  await stage.waitFor({ state: "detached" });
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
        await context(page);
        if (!safari) await talking(page);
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
  await button(chat, "Папка: не выбрана")
    .or(chat.getByText("Без папки"))
    .first()
    .waitFor();
  await button(chat, "Права агента: Спрашивать всегда").click();
  await chat.getByText("Права действуют на папку").waitFor();
  await shot(chat, "access-no-folder");
  await chat
    .getByRole("menuitemradio", { name: /Правки без вопросов/ })
    .click();
  await button(chat, "Права агента: Правки без вопросов").waitFor();
  await button(chat, "Папка: site").waitFor();
  assert.deepEqual(problems, []);
  console.log("PASS");
} finally {
  await finish();
}
