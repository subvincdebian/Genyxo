import assert from "node:assert/strict";
import { button, finish, open, problems, shot } from "./browser-kit.mjs";

const block = (value) =>
  `\`\`\`genyxo-action\n${JSON.stringify(value)}\n\`\`\``;
const calls = (page, name, from = "calls") =>
  page.evaluate(
    ([operation, list]) =>
      window.qa[list]
        .filter(([id]) => id === operation)
        .map(([, input]) => input),
    [name, from],
  );
const emit = (page, value) =>
  page.evaluate((item) => window.qa.emit(item), value);
const row = (page, title) => page.locator(".gx-row", { hasText: title });
const part = (page, name) =>
  page.locator(".gx-activity").getByRole("region", { name, exact: true });
const sections = (page) =>
  page
    .locator(".gx-activity section")
    .evaluateAll((items) =>
      items.map((item) => item.getAttribute("aria-label")),
    );
const closeDialog = async (page) => {
  await page.keyboard.press("Escape");
  await page.locator("dialog[open]").waitFor({ state: "detached" });
};

async function start(page) {
  await row(page, "Идеи для сайта").getByRole("button").first().click();
  await button(page, "Проект или папка: не выбраны").click();
  await page.getByRole("menuitemradio", { name: /site/ }).click();
  await button(page, "Доверять папке").click();
  const trust = page.locator("dialog[open]");
  if (await trust.count()) {
    await trust.getByRole("button", { name: /Доверять/ }).click();
    await trust.waitFor({ state: "detached" });
  }
  await page.keyboard.press("Control+Shift+KeyA");
  await part(page, "Окружение").getByText("Этот компьютер").waitFor();
  await part(page, "Коннекторы").getByText("Notion").waitFor();
  const connectors = part(page, "Коннекторы");
  await connectors.getByRole("button", { name: "Переподключить" }).waitFor();
  assert.equal(await connectors.locator(".gx-line").count(), 2);
  await part(page, "Источники").getByText("бриф.pdf").waitFor();
  await part(page, "Источники").getByText("example.com").waitFor();
  await part(page, "Изменения").getByText("+128").waitFor();
  assert.deepEqual(await sections(page), [
    "Окружение",
    "Коннекторы",
    "Изменения",
    "Источники",
  ]);
  await page.locator('.gx-main[data-pane="column"]').waitFor();
  assert.equal(await page.locator(".gx-side").isVisible(), false);
  await shot(page, "activity");
  await page.getByRole("button", { name: /Показать боковую панель/ }).click();
  await page.locator('.gx-main[data-pane="card"]').waitFor();
  await shot(page, "activity-card");
  await page.getByRole("button", { name: /Скрыть боковую панель/ }).click();
}

async function layout(page) {
  assert.deepEqual((await sections(page)).slice(0, 3), [
    "Окружение",
    "Коннекторы",
    "Изменения",
  ]);
  await part(page, "Изменения")
    .locator("header")
    .dragTo(part(page, "Окружение").locator("header"));
  assert.equal((await sections(page))[0], "Изменения");
  await part(page, "Источники").hover();
  await button(page, "Раздел Источники").click();
  await shot(page, "activity-section");
  await page.getByRole("menuitem", { name: "Скрыть" }).click();
  assert.ok(!(await sections(page)).includes("Источники"));
  await button(page, "Скрытые разделы: 1").click();
  await shot(page, "activity-arrange");
  await page
    .locator("dialog[open]")
    .getByText("Источники", { exact: true })
    .click();
  await page
    .locator("dialog[open]")
    .getByRole("button", { name: /Готово|Сохранить/ })
    .click();
  await part(page, "Источники").waitFor();
  await part(page, "Коннекторы")
    .getByRole("button", { name: "Коннекторы", exact: true })
    .click();
  assert.deepEqual(
    JSON.parse(
      await page.evaluate(() =>
        localStorage.getItem("genyxo.desktop.activity-folded.v1"),
      ),
    ),
    ["connectors"],
  );
  await part(page, "Коннекторы")
    .getByRole("button", { name: "Коннекторы", exact: true })
    .click();
}

async function reopened(page) {
  await page.getByRole("button", { name: "Code", exact: true }).click();
  const code = page.locator(".gx-code-view");
  await code.locator(".gx-pill", { hasText: "Без папки" }).click();
  await page.getByRole("menuitemradio", { name: /site/ }).click();
  assert.equal(await page.locator(".gx-side").isVisible(), false);
  await page.keyboard.press("Control+Shift+KeyA");
  await shot(page, "code-activity");
  await part(page, "Окружение")
    .getByRole("button", { name: /^Папка site/ })
    .waitFor();
}

async function guide(page) {
  const place = part(page, "Окружение");
  await place.getByRole("button", { name: /^Папка site/ }).click();
  await shot(page, "activity-folder");
  await page.keyboard.press("Escape");
  await place.getByRole("button", { name: /^Ветка / }).click();
  await page.getByRole("menuitem", { name: "Скопировать имя ветки" }).waitFor();
  await shot(page, "activity-branch");
  await page.keyboard.press("Escape");

  await place.getByRole("button", { name: "Инструкции" }).click();
  const text = page.getByLabel("Инструкции проекта");
  await text.waitFor();
  assert.equal(await text.inputValue(), "Use pnpm");
  await text.fill("Use pnpm\nRun tests");
  await page.keyboard.press("Control+KeyS");
  await page.getByText("Сохранено").first().waitFor();
  assert.equal((await calls(page, "write", "code"))[0].expected, "1");
  await shot(page, "instructions");
  await page.getByRole("radio", { name: "Только для меня" }).click();
  await page.locator("dialog[open] textarea").fill("Объясняй просто");
  await button(page, "Сохранить").click();
  await page.getByRole("radio", { name: "Везде" }).click();
  await page.locator("dialog[open] textarea").waitFor();
  await closeDialog(page);

  await place.getByRole("button", { name: "Память" }).click();
  await page.getByRole("textbox", { name: "Запомнить факт" }).fill("Порт 3001");
  await page.keyboard.press("Enter");
  await page.locator(".gx-memories").getByText("Порт 3001").waitFor();
  await shot(page, "memory");
  await page.getByRole("radio", { name: "Все чаты" }).click();
  await page.getByRole("switch", { name: "Память всех чатов" }).waitFor();
  await closeDialog(page);
}

async function pull(page) {
  const changes = part(page, "Изменения");
  await button(changes, "Как создать PR").click();
  await shot(page, "pull-menu");
  await page.getByRole("menuitemradio", { name: /черновик/ }).click();
  const dialog = page.locator("dialog[open]");
  await dialog.getByLabel("Название").fill("Новое меню");
  await shot(page, "pull");
  await dialog.getByRole("button", { name: "Создать черновик" }).click();
  await changes.getByText("#7 Новое меню").waitFor();
  const [{ request }] = await calls(page, "pull_create", "code");
  assert.deepEqual(request, {
    branch: "новое-меню",
    title: "Новое меню",
    body: "",
    commit: true,
    way: "draft",
  });
  await dialog.waitFor({ state: "detached" });
  await changes.getByText("Черновик", { exact: true }).waitFor();
}

async function tasks(page) {
  await page.evaluate(() => window.qa.fillTasks());
  await page.getByRole("button", { name: /Показать боковую панель/ }).click();
  await page
    .locator(".gx-side-home")
    .getByRole("button", { name: /Фоновые задачи/ })
    .click();
  await part(page, "Фоновые задачи").getByText("Запуск сайта").waitFor();
  await page.getByRole("heading", { name: "Выполняются 1" }).waitFor();
  await page
    .locator(".gx-side")
    .getByRole("button", { name: "Запуск сайта" })
    .click();
  await page.getByText("ready on port 30013").waitFor();
  await shot(page, "tasks");
  await button(page, "Показать ещё").click();
  await page.getByText("Сборка 10", { exact: true }).waitFor();
  await button(page, "Остановить").click();
  await page.getByText("Остановлена", { exact: true }).waitFor();
  await button(page, "Очистить завершённые").click();
  await page.locator(".gx-side-empty").waitFor();
}

async function work(page) {
  const input = page.locator(".gx-composer textarea");
  await input.fill("Собери отчёт");
  await input.press("Enter");
  await page.waitForFunction(() => window.qa.turns.length === 1);
  await emit(page, { status: "thought", text: "Сначала изучу папку." });
  await emit(page, { status: "activity", step: "Notion · Поиск страниц" });
  const log = page.locator(".gx-work").last();
  await log.getByText("Сначала изучу папку.").waitFor();
  await shot(page, "work-live");
  const helper = (title) => block({ tool: "agent", title, task: title });
  await emit(page, {
    token: `Поручу поиск помощникам.\n\n${helper("Найти данные")}\n\n${helper("Найти шаблон")}`,
  });
  await emit(page, { status: "done", messageId: 60 });
  await page.waitForFunction(() => window.qa.turns.length === 3);
  const agents = part(page, "Субагенты");
  await agents.getByRole("button", { name: /Найти данные/ }).waitFor();
  await shot(page, "agents-live");
  for (const at of [1, 2]) {
    const say = (value) =>
      page.evaluate(
        ([item, index]) => window.qa.emit(item, index),
        [value, at],
      );
    await say({ status: "conversation", conversationId: 70 + at });
    await say({ token: `Отчёт ${at}: всё лежит в data.csv` });
    await say({ status: "done", messageId: 70 + at });
  }
  await page.waitForFunction(() => window.qa.turns.length === 4);
  await agents.getByRole("button", { name: /Найти данные/ }).click();
  await page
    .locator("dialog[open]")
    .getByText(/всё лежит в data.csv/)
    .waitFor();
  await shot(page, "agent-report");
  await closeDialog(page);
  await page.evaluate(() => (window.qa.made = ["out/Отчёт.pdf", "big.pdf"]));
  await emit(page, {
    token: `Данные найдены, собираю.\n\n${block({ tool: "run", command: "node build.js" })}`,
  });
  await emit(page, { status: "done", messageId: 61 });
  await log.getByRole("button", { name: "Выполнить" }).waitFor();
  assert.ok(await log.getByText("Жду вашего решения").isVisible());
  await shot(page, "work-asking");
  await log.getByRole("button", { name: "Выполнить" }).click();
  await page.waitForFunction(() => window.qa.turns.length === 5);
  await emit(page, { token: "Отчёт готов." });
  await emit(page, { status: "done", messageId: 62 });
  const head = log.locator(".gx-work-head");
  await head.getByText(/4 шага/).waitFor();
  assert.equal(await head.getAttribute("aria-expanded"), "false");
  await page.getByText("Отчёт готов.", { exact: true }).waitFor();
  const results = part(page, "Результаты");
  await results
    .getByRole("button", { name: "Отчёт.pdf", exact: true })
    .waitFor();
  await results
    .getByRole("button", { name: /big.pdf/ })
    .getByText("на компьютере")
    .waitFor();
  assert.deepEqual(
    (await calls(page, "library-create")).map(({ name, conversationId }) => [
      name,
      conversationId,
    ]),
    [["Отчёт.pdf", 9]],
  );
  await shot(page, "work-done");
  await head.click();
  await log.getByText("Данные найдены, собираю.").waitFor();
  await page.waitForTimeout(260);
  await shot(page, "work-open");
  await head.click();
  const archived = (await calls(page, "conversations-update")).filter(
    ({ archived }) => archived,
  );
  assert.deepEqual(archived.map(({ id }) => id).toSorted(), [71, 72]);
  await page.evaluate(() => (window.qa.made = []));
}

async function placement(page) {
  const box = async (selector) => page.locator(selector).boundingBox();
  for (const [name, at] of [
    ["Слева", "left"],
    ["Сверху", "top"],
    ["Снизу", "bottom"],
    ["Справа", "right"],
  ]) {
    await button(page, "Переместить панель").click();
    if (at === "left") await shot(page, "place-menu");
    await page.getByRole("radio", { name, exact: true }).click();
    await page.locator(`.gx-stage[data-at=${at}]`).waitFor();
    await page.waitForTimeout(260);
    const [main, side] = [await box(".gx-main"), await box(".gx-side")];
    assert.ok(
      {
        left: side.x + side.width <= main.x + 1,
        right: main.x + main.width <= side.x + 1,
        top: side.y + side.height <= main.y + 1,
        bottom: main.y + main.height <= side.y + 1,
      }[at],
      at,
    );
    const handle = page.locator(".gx-side-resizer");
    const upright = at === "left" || at === "right";
    const before = upright ? side.width : side.height;
    await handle.press(
      {
        left: "ArrowRight",
        right: "ArrowLeft",
        top: "ArrowDown",
        bottom: "ArrowUp",
      }[at],
    );
    const after = await box(".gx-side");
    assert.ok((upright ? after.width : after.height) > before, `${at} resize`);
    await shot(page, `place-${at}`);
  }
  await page.keyboard.press("Control+Shift+Backslash");
  await button(page, "Показать чат").waitFor();
  assert.equal(await page.locator(".gx-main").isVisible(), false);
  await shot(page, "place-wide");
  await button(page, "Показать чат").click();
  await page.locator(".gx-main").waitFor();
}

async function phone(page) {
  await part(page, "Окружение")
    .getByRole("switch", { name: "Управление с телефона" })
    .click();
  await page.locator(".gx-qr").waitFor();
  await shot(page, "phone");
  await page.evaluate(() => (window.qa.paired = true));
  await page.getByText("Телефон подключён").first().waitFor();
  await shot(page, "phone-on");
  await closeDialog(page);

  const turns = await page.evaluate(() => window.qa.turns.length);
  await page.evaluate(() =>
    window.qa.phone.push({ id: "1", type: "message", text: "Проверь тесты" }),
  );
  await page.waitForFunction((n) => window.qa.turns.length === n + 1, turns);
  await emit(page, {
    token: `Запускаю.\n\n${block({ tool: "run", command: "npm test" })}`,
  });
  await emit(page, { status: "done", messageId: 50 });
  await button(page, "Выполнить").waitFor();
  await page.waitForFunction(() =>
    window.qa.calls.some(
      ([name, input]) =>
        name === "remote-sync" && input.view?.state === "waiting",
    ),
  );
  const { view } = (await calls(page, "remote-sync"))
    .filter((input) => input.view?.state === "waiting")
    .at(-1);
  const step = view.messages.at(-1).steps[0];
  assert.deepEqual([step.label, step.asking], ["npm test", true]);
  assert.ok(!JSON.stringify(view).includes("genyxo-action"));
  await page.evaluate(() =>
    window.qa.phone.push({ id: "2", type: "approve", step: "wrong:0" }),
  );
  await page.waitForTimeout(1_800);
  assert.equal((await calls(page, "run", "code")).length, 1);
  await page.evaluate(
    (id) => window.qa.phone.push({ id: "3", type: "approve", step: id }),
    step.id,
  );
  await page.waitForFunction(
    () => window.qa.code.filter(([name]) => name === "run").length === 2,
  );
  await part(page, "Окружение")
    .getByRole("switch", { name: "Управление с телефона" })
    .click();
  await page.waitForFunction(() =>
    window.qa.calls.some(([name]) => name === "remote-close"),
  );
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
        for (const run of [
          start,
          layout,
          guide,
          work,
          pull,
          tasks,
          placement,
          phone,
          reopened,
        ])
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
