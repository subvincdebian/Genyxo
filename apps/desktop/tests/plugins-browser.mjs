import assert from "node:assert/strict";
import { button, finish, fits, open, problems, shot } from "./browser-kit.mjs";

try {
  const page = await open("dark");
  await shot(page, "catalog");
  assert.ok(await fits(page));
  assert.equal(await page.locator(".px-strip .px-tile").count(), 2);
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".px-row .px-logo")]
      .filter((image) => image.checkVisibility())
      .every((image) => image.complete && image.naturalWidth > 0),
  );
  assert.ok(!(await page.locator("body").innerText()).includes("_KEY"));

  const search = page.getByRole("searchbox", { name: "Поиск плагинов" });
  await search.fill("google");
  await page.getByRole("heading", { name: "Результаты" }).waitFor();
  assert.ok((await page.locator(".px-row").count()) >= 2);
  await search.fill("zzzz");
  await page.getByText("Ничего не найдено").waitFor();
  await search.fill("");

  await button(page, "Разработка").click();
  await page.getByRole("heading", { level: 1, name: "Разработка" }).waitFor();
  assert.ok(await page.locator(".px-row").count());
  await shot(page, "category");
  await page.locator(".gx-back").click();

  await page
    .locator(".px-strip")
    .getByRole("button", { name: "Notion" })
    .click();
  await page.getByText("Подключён как qa@example.test").waitFor();
  await shot(page, "plugin");
  assert.ok(await fits(page));
  assert.equal(await page.locator(".px-allow").count(), 0);
  await button(page, "Настройки").last().click();
  await page.locator(".px-account", { hasText: "qa@example.test" }).waitFor();
  assert.ok((await page.locator("dl.px-card > div").count()) >= 6);
  await shot(page, "plugin-settings");
  assert.ok(await fits(page));
  await button(page, "Действия с аккаунтом").click();
  await page
    .getByRole("menuitem", { name: "Переподключить или сменить аккаунт" })
    .waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".px-allow button").first().click();
  await page.getByRole("menuitemradio", { name: /безопасные/ }).click();
  await page
    .locator(".px-allow", { hasText: "Разрешить безопасные" })
    .waitFor();
  await button(page, "О плагине").click();
  const prompt = await page.locator(".px-prompt").nth(1).innerText();
  await page.locator(".px-prompt").nth(1).click();
  const draft = await page.locator("textarea").inputValue();
  assert.ok(draft.length > 10 && prompt.includes(draft));
  assert.equal(await page.evaluate(() => window.qa.turns.length), 0);
  await page.locator("textarea").fill("");

  await button(page, "Плагины").click();
  await search.fill("zoom");
  const zoom = page.locator('.px-row[data-status="unconfigured"]', {
    hasText: "Zoom",
  });
  await zoom.getByText("Скоро", { exact: true }).waitFor();
  assert.equal(await button(page, "Подключить Zoom").count(), 0);
  await button(page, "О плагине Zoom").click();
  await page.getByText("В разработке", { exact: true }).waitFor();
  assert.ok(await button(page, "Скоро").isDisabled());
  assert.ok(await page.locator(".px-prompt").first().isDisabled());
  await shot(page, "soon");
  await page.locator(".gx-back").click();
  await search.fill("render");
  await button(page, "Подключить Render").click();
  const key = page.locator('.px-token input[type="password"]').first();
  await key.fill("wrong");
  await page.locator(".px-token footer .gx-button").click();
  await page.getByText("Render rejected these credentials").waitFor();
  await key.fill("synthetic");
  await page.locator(".px-token footer .gx-button").click();
  await page.getByText("Подключён как QA team").waitFor();
  assert.equal(await key.count(), 0);
  await button(page, "Ещё действия").click();
  await page.getByRole("menuitem", { name: "Отключить" }).click();
  await page
    .locator("dialog")
    .getByRole("button", { name: "Отключить" })
    .click();
  await page.getByText("Подключить своим ключом").waitFor();

  await page.locator(".gx-back").click();
  await page.getByRole("tab", { name: "Коннекторы" }).click();
  await page.getByRole("tab", { name: "Личные", exact: true }).click();
  await page.getByRole("button", { name: /Свой API/ }).click();
  await page.getByLabel("Название").fill("Мой API");
  await page.getByLabel("Адрес HTTPS").fill("http://example.test");
  assert.ok(await button(page, "Сохранить").isDisabled());
  await page.getByLabel("Адрес HTTPS").fill("https://example.test/api");
  await button(page, "Сохранить").click();
  await page.getByText("https://example.test/api").waitFor();
  await shot(page, "personal");

  await page.getByRole("tab", { name: "Навыки" }).click();
  await page.locator(".px-row").nth(23).waitFor();
  await shot(page, "skills");
  await button(page, "Показать ещё").click();
  await page.locator(".px-row").nth(47).waitFor();
  await page.locator(".px-row-main").nth(1).click();
  await page.getByText("признали навык опасным").waitFor();
  assert.equal(
    await page
      .locator("dialog")
      .getByRole("button", { name: /обавить/ })
      .count(),
    0,
  );
  await page
    .locator("dialog")
    .getByRole("button", { name: "Закрыть" })
    .last()
    .click();
  await page.locator("dialog").waitFor({ state: "detached" });
  await page.locator(".px-row-main").first().click();
  await page.getByText("Проверки безопасности пройдены").waitFor();
  await shot(page, "skill");
  await page
    .locator("dialog")
    .getByRole("button", { name: "Добавить" })
    .click();
  await page.locator(".px-skill-state[data-added]").waitFor();
  await page.getByRole("searchbox").fill("design");
  await page.waitForFunction(
    () => document.querySelectorAll(".px-row").length === 2,
  );
  await page.getByRole("searchbox").fill("");
  await button(page, "Добавить").first().click();
  await page.getByRole("menuitem", { name: "Добавить с GitHub" }).click();
  await page.locator("dialog input").fill("github.com/acme/skills");
  await button(page, "Найти").click();
  await page.locator("dialog").getByRole("button", { name: "two" }).click();
  await page.getByText("Работает частично").waitFor();
  await shot(page, "skill-github");
  await button(page, "Доверяю, добавить").click();
  await page.getByRole("tab", { name: "Мои", exact: true }).click();
  await page.getByText("Clear writing").waitFor();
  const use = page.getByRole("switch", { name: /two/ });
  await use.click();
  assert.equal(await use.getAttribute("aria-checked"), "false");
  assert.equal(
    await page.evaluate(() => window.qa.installed[0].enabled),
    false,
  );
  await button(page, "Добавить").first().click();
  await page.getByRole("menuitem", { name: "Новый навык" }).click();
  await page.getByLabel("Название").fill("Редактор");
  await page.getByLabel("Инструкции").fill("Правь текст");
  await button(page, "Сохранить").click();
  await page.locator(".px-row-main", { hasText: "Редактор" }).waitFor();
  await shot(page, "skills-mine");
  await page.locator(".px-row-main", { hasText: "Редактор" }).click();
  await page
    .locator("dialog")
    .getByRole("button", { name: "Новый чат" })
    .click();
  await page.locator(".gx-mode", { hasText: "Редактор" }).waitFor();
  await shot(page, "skill-chat");
  await page.locator("textarea").fill("Привет");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.qa.turns.length === 1);
  assert.equal(await page.evaluate(() => window.qa.turns[0].presetId), 51);

  const filters = await open("dark");
  const pick = async (name) => {
    await button(filters, "Фильтр и сортировка").click();
    await filters.getByRole("menuitemradio", { name, exact: true }).click();
  };
  const tab = async (name) => {
    await button(filters, name).first().click();
    await filters.getByRole("heading", { level: 1, name }).waitFor();
  };
  const names = () => filters.locator(".gx-list strong").allInnerTexts();
  await pick("Подключённые");
  await filters.waitForFunction(
    () => document.querySelectorAll(".px-row").length === 2,
  );
  await pick("Все");
  await pick("По названию");
  const sorted = await filters.locator(".px-row strong > span").allInnerTexts();
  assert.equal(sorted.length, 69);
  assert.deepEqual(
    sorted,
    [...sorted].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
    ),
  );
  await button(filters, "Фильтр и сортировка").click();
  await shot(filters, "filter-plugins");
  await filters.keyboard.press("Escape");

  await tab("По расписанию");
  assert.deepEqual(await names(), [
    "Дайджест",
    "Погода утром",
    "Старый отчёт",
    "Счета",
  ]);
  await pick("На паузе");
  assert.deepEqual(await names(), ["Счета"]);
  await filters.keyboard.press("Control+f");
  assert.ok(
    await filters
      .getByRole("searchbox")
      .evaluate((item) => item === document.activeElement),
  );
  await filters.getByRole("searchbox").fill("zzz");
  await button(filters, "Сбросить").click();
  assert.equal((await names()).length, 4);
  await button(filters, "Фильтр и сортировка").click();
  await shot(filters, "filter-scheduled");
  await filters.keyboard.press("Escape");
  await tab("Проекты");
  const cards = () => filters.locator(".gx-card strong > span").allInnerTexts();
  assert.deepEqual(await cards(), ["Сайт", "Альфа"]);
  await pick("Названию");
  assert.deepEqual(await cards(), ["Альфа", "Сайт"]);
  const actions = async (name) => {
    await filters.locator(".gx-card", { hasText: name }).hover();
    await button(filters, `Действия: ${name}`).click();
    await filters
      .getByRole("menuitem", { name: /Скопировать ссылку/ })
      .waitFor();
    await filters.waitForFunction(() =>
      document.activeElement?.closest('[role="menu"]'),
    );
  };
  await actions("Сайт");
  await shot(filters, "project-menu");
  await filters.keyboard.press("p");
  await filters.getByRole("heading", { name: "Закреплённые" }).waitFor();
  assert.deepEqual(await cards(), ["Сайт", "Альфа"]);
  await filters.locator(".gx-sidebar .gx-row", { hasText: /^Сайт$/ }).waitFor();
  await actions("Альфа");
  await filters.keyboard.press("u");
  await filters.locator(".gx-card i").waitFor();
  await shot(filters, "projects");
  await actions("Альфа");
  await filters.keyboard.press("a");
  await filters.getByText("Проект в архиве").waitFor();
  assert.deepEqual(await cards(), ["Сайт"]);
  await pick("Архив");
  assert.deepEqual(await cards(), ["Альфа"]);
  await actions("Альфа");
  await filters.keyboard.press("Backspace");
  await filters.getByText("Проект удалён").waitFor();
  await button(filters, "Отменить").click();
  await filters.locator(".gx-card", { hasText: "Альфа" }).waitFor();
  assert.deepEqual(await cards(), ["Альфа"]);
  await pick("Активные");

  await button(filters, "Новый проект").click();
  await filters.getByLabel("Название").fill("Запуск");
  await button(filters, "Значок и цвет").click();
  await filters.getByRole("radio", { name: "Синий" }).click();
  await filters.getByRole("radio", { name: "Идея" }).click();
  await shot(filters, "project-icons");
  await filters.keyboard.press("Escape");
  const context = async (name) => {
    await button(filters, "Добавить контекст").click();
    await filters.getByRole("menuitem", { name }).click();
  };
  await button(filters, "Добавить контекст").click();
  await shot(filters, "project-context");
  await filters.keyboard.press("Escape");
  await context(/репозиторий/);
  await filters.getByLabel("Ссылка").fill("https://github.com/acme/site.git");
  await filters
    .locator("dialog")
    .last()
    .getByRole("button", { name: "Добавить", exact: true })
    .click();
  await filters.getByText("acme/site").waitFor();
  await context(/Добавить чаты/);
  await filters.getByRole("checkbox", { name: "Идеи для сайта" }).click();
  await shot(filters, "project-chats");
  await button(filters, "Добавить · 1").click();
  await context(/локальную папку/);
  await context(/из библиотеки/);
  await filters.getByRole("checkbox", { name: "Заметки" }).click();
  await button(filters, "Добавить · 1").click();
  await filters
    .locator('input[type="file"]')
    .first()
    .setInputFiles([
      {
        name: "план.md",
        mimeType: "text/markdown",
        buffer: Buffer.from("# План"),
      },
      {
        name: ".env",
        mimeType: "text/plain",
        buffer: Buffer.from("KEY=synthetic"),
      },
    ]);
  await filters.getByText("Добавлено 1 из 2.").waitFor();
  assert.equal(await filters.locator(".gx-context .gx-chips li").count(), 5);
  await shot(filters, "project-new");
  await button(filters.locator("dialog"), "Создать проект").click();
  await filters.getByRole("heading", { level: 1, name: "Запуск" }).waitFor();
  await filters
    .locator(".gx-context .gx-chips li", { hasText: "план.md" })
    .waitFor();
  await filters
    .locator(".gx-context .gx-chips li", { hasText: "site" })
    .first()
    .waitFor();
  await shot(filters, "project");
  const saves = await filters.evaluate(() =>
    window.qa.calls
      .filter(
        ([name]) => name === "projects-save" || name === "conversations-update",
      )
      .slice(-4)
      .map(([, input]) => input),
  );
  assert.deepEqual(
    [saves[0].icon, saves[0].color, saves[0].id],
    ["bulb", "blue", undefined],
  );
  assert.deepEqual(
    [saves[1].repository, saves[1].libraryIds],
    ["acme/site", [1]],
  );
  assert.deepEqual(
    saves[2].files.map((file) => file.name),
    ["план.md"],
  );
  assert.deepEqual(saves[3], { id: 9, projectId: 3 });
  assert.ok(!JSON.stringify(saves).includes("C:\\"));
  await tab("Библиотека");
  await pick("По названию");
  await filters.waitForFunction(() =>
    window.qa.calls.some(
      ([name, input]) => name === "library-list" && input.sort === "name",
    ),
  );
  await filters.locator(".gx-grid li").first().hover();
  await filters.getByRole("checkbox", { name: "Выбрать Заметки" }).click();
  await filters.getByText("Выбрано: 1").waitFor();
  await shot(filters, "filter-library");
  await button(filters, "Добавить в проект").click();
  await filters.getByRole("menuitem", { name: "Запуск" }).click();
  await filters.getByText("Добавлено в «Запуск»").waitFor();
  await button(filters, "Показать списком").click();
  await filters.locator(".gx-grid.is-list").waitFor();
  await shot(filters, "library-list");

  await tab("По расписанию");
  await button(filters, "Действия: Счета").click();
  await filters.getByRole("menuitem", { name: "Закрепить" }).click();
  await filters.waitForFunction(
    () =>
      document.querySelector(".gx-list strong").innerText.trim() === "Счета",
  );
  await shot(filters, "scheduled");
  await button(filters, "Действия: Дайджест").click();
  await filters
    .getByRole("menu", { name: "Действия: Дайджест" })
    .getByRole("menuitem", { name: "Дублировать", exact: true })
    .click();
  assert.equal(
    await filters.getByLabel("Название").inputValue(),
    "Дайджест копия",
  );
  await button(filters, "Отмена").click();
  await filters.locator(".gx-card", { hasText: "Обзор ИИ" }).click();
  assert.equal(await filters.getByLabel("Время").inputValue(), "09:00");
  await button(filters, "Отмена").click();
  await filters.locator("dialog").waitFor({ state: "detached" });

  await tab("Проекты");
  await filters.setViewportSize({ width: 720, height: 700 });
  assert.ok(await fits(filters));

  const old = await open("light");
  assert.equal(await old.locator("html").getAttribute("data-theme"), "light");
  await shot(old, "catalog-light");
  await old.evaluate(() => (window.qa.off = true));
  await old.getByRole("tab", { name: "Навыки" }).click();
  await old.getByText("Каталог навыков пока не подключён").waitFor();
  await old.getByRole("tab", { name: "Все", exact: true }).click();
  await old.evaluate(() => (window.qa.old = true));
  await old.getByRole("tab", { name: "Навыки" }).click();
  await button(old, "Открыть на сайте").click();
  assert.deepEqual(await old.evaluate(() => window.qa.links), [
    "https://genyxo.com/plugins?tab=skills",
  ]);
  await old.getByRole("tab", { name: "Все", exact: true }).click();
  await old
    .locator(".px-strip")
    .getByRole("button", { name: "GitHub" })
    .click();
  await old.getByText("Доступ истёк").waitFor();
  await shot(old, "plugin-light");

  const shell = await open("dark");
  const rows = () =>
    shell.locator(".gx-nav[aria-current], .gx-nav").allInnerTexts();
  const editor = shell.getByRole("dialog", { name: "Настройка панели" });
  const more = async (name) => {
    await button(shell, "Ещё").click();
    await shell.getByRole("menuitem", { name }).click();
  };
  await more("Настроить панель…");
  await editor.getByRole("checkbox", { name: "Библиотека" }).click();
  const handle = editor.getByRole("button", { name: "Переместить: Плагины" });
  const box = await handle.boundingBox();
  await shell.mouse.move(box.x + 10, box.y + 10);
  await shell.mouse.down();
  await shell.mouse.move(box.x + 10, box.y - 60, { steps: 6 });
  await shot(shell, "sidebar-editor");
  await shell.mouse.move(box.x + 10, box.y - 130, { steps: 6 });
  await shell.mouse.up();
  await shell.waitForTimeout(300);
  await button(shell, "Готово").click();
  await editor.waitFor({ state: "detached" });
  const listed = (await rows()).map((item) => item.trim());
  assert.ok(!listed.includes("Библиотека"));
  assert.ok(listed.indexOf("Плагины") < listed.indexOf("По расписанию"));
  assert.deepEqual(
    await shell.evaluate(
      () =>
        window.qa.calls.findLast(([name]) => name === "preferences-save")[1],
    ),
    {
      sidebar: {
        order: ["plugins", "scheduled", "projects", "library"],
        hidden: ["library"],
      },
    },
  );
  await button(shell, "Ещё").click();
  await shot(shell, "sidebar-more");
  await shell.getByRole("menuitem", { name: "Библиотека" }).click();
  await shell.getByRole("heading", { level: 1, name: "Библиотека" }).waitFor();

  await shell.keyboard.press("Control+k");
  const field = shell.getByRole("combobox");
  await shell.getByRole("option", { name: /Идеи для сайта/ }).waitFor();
  await shot(shell, "search");
  await field.press("ArrowRight");
  await field.press("ArrowRight");
  await field.press("ArrowRight");
  await shell.getByRole("option", { name: /Альфа/ }).waitFor();
  await field.press("ArrowLeft");
  await field.press("ArrowLeft");
  await field.press("ArrowLeft");
  await field.fill("notion");
  await shell.locator(".gx-palette-group", { hasText: "Плагины" }).waitFor();
  await shot(shell, "search-results");
  await field.fill("дайджест");
  await shell.getByRole("option", { name: /Дайджест/ }).click();
  await shell
    .getByRole("heading", { level: 1, name: "По расписанию" })
    .waitFor();
  assert.deepEqual(await shell.locator(".gx-list strong").allInnerTexts(), [
    "Дайджест",
  ]);

  await button(shell, "Новая задача").click();
  await shot(shell, "task-create");
  await shell.getByRole("menuitem", { name: "Начать с шаблона" }).click();
  await shell.getByRole("heading", { name: "Шаблоны" }).waitFor();
  await shell.waitForFunction(() =>
    document.activeElement?.matches(".gx-card-main"),
  );
  await shell.locator(".gx-nav-with", { hasText: "Проекты" }).hover();
  await button(shell, "Создать проект").click();
  await shell.getByRole("heading", { level: 1, name: "Проекты" }).waitFor();
  await shell.locator("dialog").getByLabel("Название").waitFor();
  await shell.keyboard.press("Escape");
  await shell.locator("dialog").waitFor({ state: "detached" });
  const tasks = shell.locator(".gx-nav-with", { hasText: "По расписанию" });
  await tasks.hover();
  await button(shell, "Создать задачу").click();
  await shot(shell, "task-plus");
  await shell.getByRole("menuitem", { name: "Создать с Genyxo" }).click();
  await shell.waitForFunction(() =>
    [...document.querySelectorAll("textarea")].some((area) =>
      area.value.startsWith("Создай задачу по расписанию"),
    ),
  );
  await tasks.hover();
  await button(shell, "Создать задачу").click();
  await shell.getByRole("menuitem", { name: "Настроить вручную" }).click();
  await shell.getByLabel("Что сделать").fill("Собери новости\nкоротко");
  await button(shell, "Дополнительно").click();
  await shell.getByRole("switch", { name: /Новый чат/ }).click();
  await shell.getByRole("button", { name: /^Уведомления/ }).click();
  await shell.getByRole("menuitemradio", { name: "Только об ошибках" }).click();
  await shot(shell, "task-dialog");
  await shell.locator('dialog button[type="submit"]').click();
  await shell.locator("dialog").waitFor({ state: "detached" });
  const saved = await shell.evaluate(
    () => window.qa.calls.findLast(([name]) => name === "scheduled-save")[1],
  );
  assert.deepEqual(
    [saved.title, saved.newChat, saved.notify, saved.projectId],
    ["Собери новости", true, "errors", null],
  );

  await shell.evaluate(() =>
    localStorage.setItem(
      "genyxo.desktop.code-tasks.v1",
      JSON.stringify([{ conversationId: 9, projectId: "site" }]),
    ),
  );
  await shell.reload();
  await button(shell, "Code").click();
  await shell
    .locator(".gx-history section", { hasText: "site" })
    .getByText("Идеи для сайта")
    .waitFor();
  await shot(shell, "code-tasks");
  await button(shell, "Genyxo").click();
  await shell.evaluate(() => (window.qa.slow = true));
  for (const name of ["По расписанию", "Плагины"]) {
    await button(shell, name).click();
    await shell.locator(".gx-main .gx-bones").first().waitFor();
    await shot(
      shell,
      `skeleton-${name === "Плагины" ? "plugins" : "scheduled"}`,
    );
  }
  await more("Библиотека");
  await shell.locator(".gx-main .gx-bones.is-grid").waitFor();
  await shot(shell, "skeleton-library");
  assert.ok(await fits(shell));

  const small = await open("dark", { width: 720, height: 700 });
  assert.ok(await fits(small));
  await shot(small, "catalog-small");
  assert.deepEqual(problems, []);
  console.log("PASS");
} finally {
  await finish();
}
