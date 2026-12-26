import assert from "node:assert/strict";
import { button, finish, open, problems, shot } from "./browser-kit.mjs";

const source = (page) =>
  page.evaluate(() => window.qa.artifacts[0]?.content ?? "");
const saved = (page, part) =>
  page.waitForFunction(
    (text) => window.qa.artifacts[0]?.content.includes(text),
    part,
  );
const stage = (page, part) =>
  page.locator(`.gx-deck-stage [data-part="${part}"] [contenteditable]`);
const slides = (page) => page.getByRole("listbox", { name: "Слайды" });
const add = async (page, name) => {
  await button(page, "Добавить слайд").click();
  await page.getByRole("menuitem", { name, exact: true }).click();
};

async function create(page) {
  await page.locator(".gx-nav-with", { hasText: "Библиотека" }).hover();
  await button(page, "Создать файл").click();
  await page.getByRole("menuitem", { name: /Презентация/ }).click();
  await page.getByPlaceholder("О чём должна быть эта презентация?").waitFor();
  await page.waitForTimeout(450);
  await shot(page, "slides-start");
  await page.getByRole("button", { name: /Титульный/ }).click();
  await stage(page, "title").click();
  await page.keyboard.type("Кофейня у парка");
  await page.keyboard.press("Enter");
  await page.keyboard.type("План открытия на весну");
  await saved(page, "План открытия на весну");
  assert.match(
    await source(page),
    /^%% theme paper\n\n%% layout title\n\n# Кофейня у парка\n\nПлан/,
  );
}

async function write(page) {
  await add(page, "Заголовок и текст");
  await stage(page, "title").click();
  await page.keyboard.type("Что сделать");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- Найти место");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Собрать команду");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+b");
  await page.keyboard.type("Открыться в мае");
  await saved(page, "**Открыться в мае**");
  assert.match(await source(page), /- Найти место\n- Собрать команду\n- \*\*/);
  await page.waitForTimeout(400);
  await shot(page, "slides-text");
  await page.keyboard.press("Control+z");
  await page.waitForFunction(
    () => !window.qa.artifacts[0].content.includes("Открыться в мае**"),
  );
  await page.keyboard.press("Control+y");
  await saved(page, "**Открыться в мае**");
  await add(page, "Картинка и подпись");
  page.shooting = true;
  const picture = await page.screenshot({
    clip: { x: 0, y: 0, width: 260, height: 180 },
  });
  page.shooting = false;
  await page.locator('.gx-deck input[type="file"]').setInputFiles({
    name: "Зал.png",
    mimeType: "image/png",
    buffer: picture,
  });
  await saved(page, "![Зал](");
  await page.locator('.gx-deck-stage img[data-state="ready"]').waitFor();
  await add(page, "Крупное число");
  await stage(page, "title").click();
  await page.keyboard.type("48");
  await page.keyboard.press("Enter");
  await page.keyboard.type("мест в зале и на террасе");
  await button(page, "Заметки докладчика").click();
  await page
    .getByRole("textbox", { name: "Заметки докладчика" })
    .fill("Рассказать про террасу");
  await saved(page, "%% notes Рассказать про террасу");
}

async function fitting(page) {
  await add(page, "Заголовок и текст");
  await stage(page, "body").click();
  await page.keyboard.type("- ");
  for (let line = 0; line < 22; line += 1) {
    await page.keyboard.type(`Пункт ${line}`);
    await page.keyboard.press("Enter");
  }
  const [inner, outer] = await stage(page, "body").evaluate((node) => [
    node.scrollHeight,
    node.parentElement.clientHeight,
  ]);
  assert.ok(inner <= outer + 1, `${inner} > ${outer}`);
  await slides(page).getByRole("option").nth(4).focus();
  await page.keyboard.press("Delete");
  await page.waitForFunction(
    () => !window.qa.artifacts[0].content.includes("Пункт 3"),
  );
}

async function order(page) {
  const options = slides(page).getByRole("option");
  assert.equal(await options.count(), 4);
  const from = await options.nth(3).boundingBox();
  const to = await options.nth(1).boundingBox();
  await page.mouse.move(from.x + 60, from.y + 30);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 30, { steps: 3 });
  await page.mouse.move(to.x + 50, to.y + 30, { steps: 6 });
  await shot(page, "slides-drag");
  await page.mouse.up();
  await page.waitForFunction(() =>
    /# 48[\s\S]*# Что сделать/.test(window.qa.artifacts[0].content),
  );
  await options.nth(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Дублировать/ }).click();
  await page.waitForFunction(
    () => window.qa.artifacts[0].content.split("# 48").length === 3,
  );
  await options.nth(2).focus();
  await page.keyboard.press("Delete");
  assert.equal(await options.count(), 4);
}

async function style(page) {
  await button(page, "Стиль презентации").click();
  await page.getByRole("button", { name: /Лес/ }).click();
  await saved(page, "%% theme forest");
  await page.getByLabel("Акцент").fill("#ffb46b");
  await page.getByPlaceholder("Название стиля").fill("Кофейня");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await page.getByText("Мои стили").waitFor();
  await saved(page, "accent=#ffb46b weight=heavy");
  await page.waitForTimeout(250);
  await shot(page, "slides-style");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  await shot(page, "slides-look");
}

async function present(page) {
  await slides(page).getByRole("option").nth(0).click();
  await page.getByRole("button", { name: "Показать", exact: true }).click();
  const show = page.getByRole("dialog", { name: "Показ слайдов" });
  await show.getByText("1 / 4").waitFor();
  await page.keyboard.press("ArrowRight");
  await show.getByText("2 / 4").waitFor();
  await page.keyboard.press("n");
  await show.getByText("Рассказать про террасу").waitFor();
  await page.waitForTimeout(350);
  await shot(page, "slides-show");
  await page.mouse.click(300, 300);
  await show.getByText("3 / 4").waitFor();
  await show.getByRole("button", { name: /Закончить/ }).click();
  await show.waitFor({ state: "detached" });
  assert.equal(
    await slides(page).getByRole("option").nth(2).getAttribute("aria-selected"),
    "true",
  );
  await button(page, "Скачать").click();
  await page.getByRole("menuitem", { name: "PowerPoint" }).click();
  await page.getByText(/Скачано: .*pptx/).waitFor();
}

async function written(page, kind, parts, look) {
  const turn = await page.evaluate(() => window.qa.turns.length);
  await button(page, "Новый чат").first().click();
  if (await page.locator(".gx-mode").count())
    await page.locator(".gx-mode").click();
  await page.getByPlaceholder("Спросите что угодно").fill("сделай файл");
  await page.keyboard.press("Enter");
  await page.waitForFunction((at) => window.qa.turns.length > at, turn);
  const emit = (value) => page.evaluate((data) => window.qa.emit(data), value);
  await emit({ status: "conversation", conversationId: 50 + turn });
  await emit({
    status: "file",
    file: { phase: "start", action: "create", kind, title: "Отчёт" },
  });
  for (const text of parts) {
    await emit({ status: "file", file: { phase: "part", text } });
    await page.waitForTimeout(120);
  }
  await look.last().waitFor();
  await page.getByText("Genyxo пишет…").last().waitFor();
  await page.waitForTimeout(300);
  await shot(page, `${kind}-written`);
}

async function narrow(page) {
  for (const width of [1180, 960]) {
    await page.setViewportSize({ width, height: 760 });
    await page.waitForTimeout(350);
    await shot(page, `slides-narrow-${width}`);
    const [file, view] = await page
      .locator(".gx-artifact")
      .evaluate((node) => [
        node.getBoundingClientRect().right,
        window.innerWidth,
      ]);
    assert.ok(file <= view + 1);
    const save = await button(page, "Скачать").boundingBox();
    assert.ok(save.x + save.width <= view);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

const schemes = process.argv[3] ? [process.argv[3]] : ["light", "dark"];
for (const scheme of schemes) {
  const page = await open(scheme, { width: 1440, height: 900 });
  page.shots = `${scheme}-`;
  await create(page);
  await write(page);
  await fitting(page);
  await order(page);
  await style(page);
  await present(page);
  await narrow(page);
  await written(
    page,
    "slides",
    [
      "%% theme ocean\n\n# Отчёт\n\nЗа весну",
      "\n\n---\n\n# Итоги\n\n| Месяц | Выручка |\n|---|---|\n| Март | 12 |",
      "\n| Апрель | 18 |\n\n$E = mc^2$",
    ],
    page.locator(".gx-deck-stage td", { hasText: "18" }),
  );
  await written(
    page,
    "sheet",
    [
      "## Весна\n%% style A1:B1 bold fill=blue\nМесяц,Выручка\nМарт,12\n",
      "Апрель,18\nВсего,=SUM(B2:B3)\n",
    ],
    page.locator(".gx-sheet-cell", { hasText: "30" }),
  );
  assert.deepEqual(problems, []);
}
await finish();
