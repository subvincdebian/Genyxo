import assert from "node:assert/strict";
import {
  button,
  finish,
  open,
  problems,
  safari,
  shot,
} from "./browser-kit.mjs";

const block = (value) =>
  `\`\`\`genyxo-action\n${JSON.stringify(value)}\n\`\`\``;
const calls = (page, name) =>
  page.evaluate(
    (operation) =>
      window.qa.calls
        .filter(([id]) => id === operation)
        .map(([, input]) => input),
    name,
  );
const emit = (page, value) =>
  page.evaluate((item) => window.qa.emit(item), value);
const answer = (page, text) => page.locator(".is-answer", { hasText: text });
const row = (page, title) => page.locator(".gx-row", { hasText: title });

async function handoff(scheme) {
  const page = await open(scheme, undefined, {
    live: true,
    prepare: () => {
      const from = {
        deviceId: "0b5f0c1e-0000-4000-8000-000000000001",
        device: "browser",
        at: new Date(Date.now() - 5 * 60_000).toISOString(),
      };
      window.qa.handoff = {
        chat: {
          id: window.qa.chats[0].id,
          title: window.qa.chats[0].title,
          projectId: null,
          ...from,
        },
        drafts: [
          {
            place: "new",
            text: "Собери маршрут на выходные",
            files: [
              {
                name: "билеты.txt",
                mimeType: "text/plain",
                size: 2,
                data: "aGk=",
              },
            ],
            ...from,
          },
        ],
      };
    },
  });
  page.shots = `handoff-${scheme}-`;
  const area = page.locator(".gx-composer textarea");
  await page.waitForFunction(
    () =>
      document.querySelector(".gx-composer textarea")?.value ===
      "Собери маршрут на выходные",
  );
  await page.getByText("билеты.txt").waitFor();
  await page.getByText("Черновик: сайт").waitFor();
  await page.waitForTimeout(300);
  await shot(page, "card");
  await area.fill("Собери маршрут на субботу");
  await page.waitForFunction(() =>
    window.qa.calls.some(([id]) => id === "handoff-save"),
  );
  const saved = (await calls(page, "handoff-save")).at(-1);
  assert.equal(saved.place, "new");
  assert.equal(saved.text, "Собери маршрут на субботу");
  assert.equal("files" in saved, false);
  await page.locator(".gx-resume > button").first().click();
  await page.locator(".gx-resume").waitFor({ state: "detached" });
  await page.waitForFunction(() =>
    window.qa.calls.some(([id]) => id === "handoff-open"),
  );
}

async function welcome(scheme) {
  const page = await open(scheme, undefined, {
    live: true,
    prepare: () => {
      window.qa.chats = [];
      window.qa.preferences.customInstructions = "";
    },
  });
  page.shots = `welcome-${scheme}-`;
  await page
    .getByRole("heading", { name: "Что вам нужно чаще всего?" })
    .waitFor();
  await page.waitForTimeout(300);
  await shot(page, "first");
  await button(page, "Учёба").click();
  await button(page, "Коротко").click();
  const about = page.getByRole("textbox", { name: "О вас" });
  await about.fill("Преподаю математику");
  await page.waitForTimeout(300);
  await shot(page, "about");
  await about.press("Enter");
  const example = button(
    page,
    "Составь план подготовки к экзамену на две недели",
  );
  await example.waitFor();
  await page.waitForTimeout(300);
  await shot(page, "examples");
  assert.deepEqual((await calls(page, "preferences-save")).at(-1), {
    customInstructions:
      "Чаще всего мне нужны: учёба.\nОтвечай коротко и по делу.\nОбо мне: Преподаю математику",
  });
  await example.click();
  assert.equal(
    await page.locator(".gx-composer textarea").inputValue(),
    "Составь план подготовки к экзамену на две недели",
  );
  await button(page, "Скрыть примеры").click();
  await page.locator(".gx-hello").waitFor({ state: "detached" });
}

async function buttons(page) {
  await row(page, "Идеи для сайта").getByRole("button").first().click();
  const first = answer(page, "Определите цель");
  await first.waitFor();
  await button(first, "Закрепить главу").click();
  await button(first, "Открепить главу").waitFor();
  const rail = page.getByRole("navigation", { name: "Главы" });
  await rail.hover();
  await rail.getByRole("button", { name: "Начало чата" }).waitFor();
  await page.waitForTimeout(250);
  await shot(page, "chapters");
  await rail.getByRole("button", { name: "Первые шаги" }).click();
  const rate = async (name) => {
    await button(first, "Оценить ответ").click();
    await page.getByRole("menuitemradio", { name }).click();
  };
  assert.equal(await button(first, "Хороший ответ").count(), 0);
  await button(first, "Оценить ответ").click();
  await page.waitForTimeout(250);
  await shot(page, "rate");
  await page.keyboard.press("Escape");
  await rate("Хороший ответ");
  assert.deepEqual((await calls(page, "conversations-mark")).at(-1), {
    id: 9,
    messageId: 2,
    rating: "up",
  });
  await page.evaluate(() => (window.qa.refuseMark = true));
  await rate("Плохой ответ");
  await page.waitForFunction(
    () =>
      window.qa.calls.filter(([id]) => id === "conversations-mark").length ===
      3,
  );
  await first.locator('.gx-rate-icon[data-rating="up"]').waitFor();
  await page.evaluate(() => (window.qa.refuseMark = false));
  await button(first, "Новая ветка отсюда").hover();
  await shot(page, "answer-buttons");
  if (!safari) {
    await button(first, "Прочитать вслух").click();
    await button(first, "Остановить чтение").click();
    await button(first, "Прочитать вслух").waitFor();
  }
  await button(first, "Спросить в боковом чате").click();
  const side = page.getByRole("complementary", { name: "Боковая панель" });
  await side.locator(".gx-quote", { hasText: "Первые шаги" }).waitFor();
  await shot(page, "side-quote");
  await side.getByPlaceholder("Задайте быстрый вопрос").fill("Почему пяти?");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.qa.turns.length === 1);
  const turn = await page.evaluate(() => window.qa.turns[0]);
  assert.equal(turn.files[0].name, "Цитата ответа.txt");
  assert.equal(turn.conversationId, undefined);
  await emit(page, { status: "conversation", conversationId: 30 });
  await emit(page, { token: "Пять человек находят почти все ошибки." });
  await emit(page, { status: "done", messageId: 31 });
  await button(page, "Активность (Ctrl+Shift+A)").click();
  const pane = page.getByRole("complementary", { name: "Активность" });
  await pane.getByText("бриф.pdf").waitFor();
  await pane.getByText("example.com").waitFor();
  await page.locator('.gx-main[data-pane="card"]').waitFor();
  assert.ok(await side.isVisible());
  const log = page.locator(".gx-main .gx-work").first();
  await log.getByRole("button", { name: /1 шаг/ }).click();
  await log.getByText("Поиск в интернете").waitFor();
  assert.equal(await log.getByText("Чтение истории чата").count(), 0);
  assert.equal(await pane.getByText("Поиск в интернете").count(), 0);
  await shot(page, "summary");
  await button(page, "Активность (Ctrl+Shift+A)").click();
  await pane.waitFor({ state: "detached" });
  await page.getByRole("button", { name: /Скрыть боковую панель/ }).click();

  await button(first, "Новая ветка отсюда").click();
  await page.getByText("Ветка чата").waitFor();
  assert.deepEqual((await calls(page, "conversations-fork")).at(-1), {
    id: 9,
    title: "Идеи для сайта (ветка)",
    messageId: 2,
  });
  await page.locator(".gx-row.is-fork").waitFor();
  await shot(page, "forked");
  await page
    .locator(".gx-notice")
    .first()
    .waitFor({ state: "hidden", timeout: 15_000 });
  await page.locator(".gx-forked button").click();
  await page.locator(".gx-title", { hasText: /^Идеи для сайта$/ }).waitFor();
}

async function header(page) {
  await page.locator(".gx-title").click();
  await page.getByLabel("Название чата").fill("Сайт кофейни");
  await shot(page, "rename");
  await page.keyboard.press("Enter");
  await row(page, "Сайт кофейни").first().waitFor();
  await page.locator(".gx-title").click();
  await page.getByLabel("Название чата").fill("Не то");
  await page.keyboard.press("Escape");
  await page.locator(".gx-title", { hasText: "Сайт кофейни" }).waitFor();
  await button(page, "Устройство: Без доступа к компьютеру").click();
  await page.getByText("Чат не видит ваши файлы").waitFor();
  await shot(page, "device-off");
  await page.keyboard.press("Escape");
  await button(page, "Поделиться чатом").click();
  const personal = page.getByRole("radio", { name: /Личный/ });
  const open = page.getByRole("radio", { name: /Публичный/ });
  await page.getByLabel("Ссылка для вашего аккаунта").waitFor();
  assert.equal(await personal.getAttribute("aria-checked"), "true");
  await page.waitForTimeout(250);
  await shot(page, "share-private");
  await open.click();
  await page.getByLabel("Публичная ссылка").waitFor();
  assert.equal(await open.getAttribute("aria-checked"), "true");
  await page.waitForTimeout(250);
  await shot(page, "share");
  await personal.click();
  await page.getByLabel("Ссылка для вашего аккаунта").waitFor();
  assert.deepEqual(
    (await calls(page, "conversations-share"))
      .slice(-2)
      .map((item) => item.action),
    ["create", "delete"],
  );
  await page.keyboard.press("Escape");
  await button(page, "Действия с чатом").click();
  await shot(page, "chat-menu");
  await page.keyboard.press("u");
  assert.deepEqual((await calls(page, "conversations-update")).at(-1), {
    id: 9,
    unread: true,
  });
  await button(page, "Действия с чатом").click();
  await page.getByRole("menuitem", { name: "В проект" }).click();
  await page.getByRole("menuitemradio").first().waitFor();
  await shot(page, "chat-menu-project");
  await page.keyboard.press("Escape");
}

async function folder(page) {
  await button(page, "Проект или папка: не выбраны").click();
  await shot(page, "places");
  await page.getByRole("menuitemradio", { name: /site/ }).click();
  await button(page, "Права агента: Спрашивать всегда").waitFor();
  await button(page, "Устройство: Этот компьютер").waitFor();
  await page.locator(".gx-main textarea").fill("Проверь тесты");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.qa.turns.length === 2);
  assert.deepEqual(
    await page.evaluate(() => window.qa.turns[1].files.map(({ name }) => name)),
    ["genyxo-code.txt"],
  );
  await emit(page, {
    token: `Запускаю.\n\n${block({ tool: "run", command: "npm test" })}`,
  });
  await emit(page, { status: "done", messageId: 50 });
  await button(page, "Выполнить").waitFor();
  await shot(page, "chat-agent");
  assert.equal(
    await page.evaluate(
      () => window.qa.code.filter(([name]) => name === "run").length,
    ),
    0,
  );
  await button(page, "Выполнить").click();
  await page.waitForFunction(() => window.qa.turns.length === 3);
  await emit(page, { token: "Тесты прошли." });
  await emit(page, { status: "done", messageId: 52 });
  await answer(page, "Тесты прошли").waitFor();
  await button(page, "Genyxo").waitFor();
  await row(page, "Сайт кофейни").first().waitFor();
  await button(page, "Устройство: Этот компьютер").click();
  await shot(page, "device-on");
  await page.getByRole("menuitem", { name: "Отключить папку" }).click();
  await button(page, "Устройство: Без доступа к компьютеру").waitFor();
  assert.equal(
    await button(page, "Права агента: Спрашивать всегда").count(),
    0,
  );
}

const nativeMenu = (page, selector) =>
  page
    .locator(selector)
    .first()
    .evaluate((element) =>
      element.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      ),
    );

async function rightClick(page) {
  assert.equal(await nativeMenu(page, "main"), false);
  assert.equal(await nativeMenu(page, ".gx-row"), false);
  await page.keyboard.press("Escape");
  assert.equal(await nativeMenu(page, "textarea"), true);
  const history = await page.locator(".gx-history").boundingBox();
  const open = () =>
    page.mouse.click(history.x + 60, history.y + history.height - 4, {
      button: "right",
    });
  await open();
  await page.getByRole("menuitem", { name: "Новый раздел…" }).waitFor();
  await shot(page, "sidebar-menu");
  await page.getByRole("menuitem", { name: "Свернуть всё" }).click();
  await page.waitForFunction(
    () => !document.querySelector(".gx-group:not([data-folded])"),
  );
  await open();
  assert.ok(
    await page.getByRole("menuitem", { name: "Свернуть всё" }).isDisabled(),
  );
  await page.getByRole("menuitem", { name: "Развернуть всё" }).click();
  await page.waitForFunction(
    () => !document.querySelector(".gx-group[data-folded]"),
  );
  await open();
  await page.getByRole("menuitem", { name: /Группировка/ }).click();
  await page.getByRole("menuitemradio", { name: "По дате" }).click();
  await page.locator(".gx-group h3").first().waitFor();
  await open();
  await page.getByRole("menuitem", { name: /Группировка/ }).click();
  await page.getByRole("menuitemradio", { name: "Без групп" }).click();
  await page.locator(".gx-group h3").first().waitFor({ state: "detached" });
}

async function groups(page) {
  await page
    .locator(".gx-row[data-unread]", { hasText: "План запуска" })
    .waitFor();
  await row(page, "План запуска").click({ button: "right" });
  await page.getByRole("menuitem", { name: "В раздел" }).click();
  await page.getByRole("menuitem", { name: "Новый раздел…" }).click();
  await page.getByRole("textbox", { name: "Название" }).fill("Работа");
  await page.keyboard.press("Enter");
  const work = page.locator(".gx-group", { hasText: "Работа" });
  await work.locator(".gx-row", { hasText: "План запуска" }).waitFor();
  await row(page, "Отчёт за месяц").dragTo(work.locator("header"));
  await work.locator(".gx-row", { hasText: "Отчёт за месяц" }).waitFor();
  await shot(page, "sections");
  await work.locator("header").hover();
  await button(page, "Действия раздела: Работа").click();
  await page.getByRole("menuitem", { name: "Свернуть остальные" }).click();
  await page
    .locator(".gx-group[data-folded]", { hasText: "Недавние" })
    .waitFor();
  await shot(page, "folded");
  await page.getByRole("button", { name: "Недавние", exact: true }).click();
  await page
    .locator(".gx-group", { hasText: "Недавние" })
    .locator("header")
    .hover();
  await button(page, "Фильтр чатов").click();
  await shot(page, "filter");
  await page.getByRole("menuitemradio", { name: "В архиве" }).click();
  await row(page, "Старый черновик").waitFor();
  assert.equal(await row(page, "План запуска").count(), 0);
  await button(page, "Фильтр чатов").click();
  await page.getByRole("menuitemradio", { name: "За сутки" }).click();
  await button(page, "Сбросить фильтр").click();
  await row(page, "План запуска").waitFor();
}

async function plus(page) {
  await button(page.locator(".gx-main"), "Добавить").click();
  await page.getByRole("option", { name: /Google Drive/ }).waitFor();
  await shot(page, "plus");
  await page.getByRole("option", { name: "Из библиотеки" }).click();
  await page.getByRole("option", { name: "Заметки" }).waitFor();
  await shot(page, "plus-library");
  await page.keyboard.press("Escape");
  await page.getByRole("option", { name: /Файлы и фото/ }).waitFor();
  await page.keyboard.press("Escape");
}

async function meeting(scheme) {
  const page = await open(scheme, undefined, { live: true });
  const audible = await page.evaluate(async () => {
    const context = new AudioContext();
    void context.resume();
    await new Promise((done) => setTimeout(done, 600));
    const { state } = context;
    void context.close();
    return state === "running" && typeof MediaRecorder === "function";
  });
  if (!audible) return console.log("no sound recording here: meeting skipped");
  page.shots = `meeting-${scheme}-`;
  await button(page, "Ещё").first().click();
  await page.getByText("Записать встречу", { exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("1 кредит за минуту речи").waitFor();
  await page.waitForTimeout(300);
  await shot(page, "start");
  if (safari)
    await dialog.getByRole("switch", { name: "Ваш микрофон" }).click();
  await button(dialog, "Начать запись").click();
  const card = page.getByRole("region", { name: "Запись встречи" });
  await button(card, "Пауза").waitFor();
  await page.waitForTimeout(1_500);
  await shot(page, "live");
  await page.evaluate(() => (window.qa.partFails = "offline"));
  await button(card, "Пауза").click();
  await card.getByText("Нет связи.").waitFor();
  await page.evaluate(() => (window.qa.partFails = null));
  await card.getByRole("button", { expanded: false }).click();
  await card.getByText("Анна пришлёт смету").waitFor();
  await page.waitForTimeout(300);
  await shot(page, "text");
  const [part] = await page.evaluate(() => window.qa.parts);
  assert.equal(part.part, 0);
  assert.ok(part.audio.length > 1_000);
  await button(card, "Продолжить").click();
  await page.waitForTimeout(1_000);
  await page.evaluate(() => (window.qa.summaryDelay = 900));
  await button(card, "Завершить").click();
  await card.getByText("Составляю итог").waitFor();
  await page.getByText("Запуск переносится на июнь.").waitFor();
  await card.waitFor({ state: "detached" });
  await page.waitForTimeout(400);
  await shot(page, "document");
  const kept = await page.evaluate(() => ({
    file: window.qa.artifacts.find(({ title }) => title === "Смета и запуск"),
    sound: window.qa.sound,
    parts: window.qa.parts.map((item) => item.part),
    left: localStorage.getItem("genyxo.desktop.meeting.v1"),
  }));
  assert.match(kept.file.content, /- \[ \] Прислать смету \(Анна/);
  assert.deepEqual(kept.sound, ["start", "stop"]);
  assert.deepEqual(kept.parts, [0, 1]);
  assert.equal(kept.left, null);
}
async function disk(scheme) {
  const page = await open(scheme, undefined, { live: true });
  page.shots = `disk-${scheme}-`;
  const area = page.locator(".gx-composer textarea");
  await button(page, "Добавить").first().click();
  await page
    .getByRole("option", { name: /^Мои файлы/ })
    .scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await shot(page, "menu");
  await page.getByRole("option", { name: /^Мои файлы/ }).click();
  await page.locator(".gx-mode", { hasText: "Мои файлы" }).waitFor();
  await area.fill("Сколько стоит аренда по договору?");
  await area.press("Enter");
  await page.getByText("Договор аренды.docx · фрагменты.txt").waitFor();
  assert.equal(await area.inputValue(), "");
  const [turn] = await page.evaluate(() => window.qa.turns);
  assert.equal(turn.files.length, 1);
  const sent = Buffer.from(turn.files[0].data, "base64").toString();
  assert.match(sent, /Арендная плата 500 евро/);
  await page.waitForTimeout(300);
  await shot(page, "sent");
  await page.keyboard.press("Control+k");
  await page.locator("#gx-palette-input").fill("договор");
  await page.locator(".gx-palette").getByText("Договор аренды.docx").waitFor();
  await page.waitForTimeout(250);
  await shot(page, "palette");
  await page.locator(".gx-palette").getByText("Договор аренды.docx").click();
  const opened = await page.evaluate(() =>
    window.qa.disk.find(([kind]) => kind === "open"),
  );
  assert.equal(opened[1].id, 7);
  await page.keyboard.press("Control+,");
  await page.getByRole("tab", { name: "Возможности" }).click();
  await page
    .getByText("Файлы: 214, только по названию: 3")
    .scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await shot(page, "settings");
  await button(page, "Не искать в Документы").click();
  await page.getByText("Файлы: 214").waitFor({ state: "detached" });
}

try {
  await Promise.all(
    ["dark", "light"].map(async (scheme) => {
      const page = await open(
        scheme,
        { width: 1440, height: 900 },
        { live: true },
      );
      page.shots = `${scheme}-`;
      try {
        await handoff(scheme);
        await disk(scheme);
        await meeting(scheme);
        await welcome(scheme);
        await buttons(page);
        await header(page);
        await folder(page);
        await rightClick(page);
        await groups(page);
        await plus(page);
      } catch (error) {
        await shot(page, "failed");
        throw error;
      }
    }),
  );
  const small = await open("dark", { width: 620, height: 760 }, { live: true });
  await small.getByRole("button", { name: /^Показать панель/ }).click();
  await row(small, "Идеи для сайта").getByRole("button").first().click();
  await answer(small, "Определите цель").waitFor();
  await shot(small, "small");
  const bar = await small
    .locator(".gx-bar")
    .evaluate((item) => [item.scrollWidth, item.clientWidth]);
  assert.ok(bar[0] <= bar[1], "header does not fit");
  assert.deepEqual(problems, []);
  console.log("PASS");
} finally {
  await finish();
}
