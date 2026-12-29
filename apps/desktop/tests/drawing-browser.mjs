import assert from "node:assert/strict";
import { button, finish, open, problems, shot } from "./browser-kit.mjs";

const content = (page) =>
  page.evaluate(() => window.qa.artifacts.at(-1)?.content ?? "");
const saved = (page, part) =>
  page.waitForFunction(
    (text) => window.qa.artifacts.at(-1)?.content.includes(text),
    part,
  );
const gone = (page, part) =>
  page.waitForFunction(
    (text) => !window.qa.artifacts.at(-1)?.content.includes(text),
    part,
  );
const stage = (page) => page.locator(".gx-canvas:visible");
const item = (page, name) =>
  stage(page).getByRole("img", { name, exact: true });
const pick = async (page, menu, entry) => {
  await button(page, menu).click();
  await page.getByRole("menuitem", { name: entry }).click();
};
const place = async (node) => {
  const { x, y, width, height } = await node.boundingBox();
  return { x: x + width / 2, y: y + height / 2, width, height };
};
async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}
async function create(page, name) {
  await page.locator(".gx-nav-with", { hasText: "Библиотека" }).hover();
  await button(page, "Создать файл").click();
  if (name.test("График")) await shot(page, "menu");
  await page.getByRole("menuitem", { name }).click();
}
async function png(page, name) {
  const waiting = page.waitForEvent("download").catch(() => null);
  await button(page, "Скачать").click();
  await page.getByRole("menuitem", { name: "PNG" }).click();
  await page
    .getByText(/Скачано: .*png/)
    .first()
    .waitFor();
  const file = await waiting;
  if (file && process.argv[2])
    await file.saveAs(`${process.argv[2]}/${page.shots}${name}.png`);
}

async function chart(page) {
  await create(page, /График/);
  await page.getByText("Начните с графика").waitFor();
  await page.waitForTimeout(400);
  await shot(page, "chart-start");
  await page.getByRole("button", { name: /Столбцы/ }).click();
  await page.getByLabel("Заголовок").fill("Выручка кофейни");
  await page.getByLabel("Единица").fill("₴");
  const first = page.locator('[data-cell="0.0"]');
  await first.click();
  await first.evaluate((node) => {
    const data = new DataTransfer();
    data.setData(
      "text/plain",
      "1200\t900\n1800\t1100\n1500\t1700\n2400\t2100\n2100\t2600",
    );
    node.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await saved(page, "2100,2600");
  await page.locator('[data-cell="4.-1"]').fill("Квартал 5");
  await saved(page, "Квартал 5,2100,2600");
  assert.match(await content(page), /^%% chart columns\n%% title Выручка/);
  await page.waitForTimeout(400);
  const box = await page.locator(".gx-plot-stage").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.locator(".gx-plot-tip").waitFor();
  await shot(page, "chart-columns");
  for (const [name, file] of [
    ["Линия", "line"],
    ["Область", "area"],
    ["Полосы", "bars"],
    ["С накоплением", "stacked"],
    ["Кольцо", "donut"],
    ["Точки", "scatter"],
  ]) {
    await button(page, "Вид графика").click();
    await page
      .getByRole("menuitemradio", { name, exact: true })
      .or(page.getByRole("menuitem", { name, exact: true }))
      .first()
      .click();
    await saved(page, `%% chart ${file}`);
    await page.waitForTimeout(250);
    await shot(page, `chart-${file}`);
  }
  await button(page, "Отменить (Ctrl+Z)").click();
  await saved(page, "%% chart donut");
  await png(page, "chart-saved");
}

async function board(page) {
  await create(page, /Доска/);
  await page.getByText("Пустая доска").waitFor();
  await page.waitForTimeout(400);
  await shot(page, "board-start");
  const { x, y, width } = await place(stage(page));
  await page.mouse.dblclick(x - width / 4, y - 120);
  await page.keyboard.type("Идея");
  await page.keyboard.press("Escape");
  await saved(page, ": Идея");
  await page.keyboard.press("r");
  await page.mouse.click(x + width / 5, y + 60);
  await page.keyboard.type("Проверка спроса");
  await page.keyboard.press("Escape");
  await saved(page, ": Проверка спроса");
  await page.keyboard.press("a");
  await drag(
    page,
    await place(item(page, "Идея")),
    await place(item(page, "Проверка спроса")),
  );
  await saved(page, "arrow ");
  await page.keyboard.press("Enter");
  await page.keyboard.type("да");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await shot(page, "board-arrow");
  const before = await place(item(page, "Идея"));
  await drag(page, before, { x: before.x + 20, y: before.y + 170 });
  const after = await place(item(page, "Идея"));
  assert.ok(after.y - before.y > 120, "the note moved");
  await page.keyboard.press("Control+z");
  await page.waitForFunction(
    (top) =>
      Math.abs(
        document
          .querySelector('.gx-canvas [aria-label="Идея"]')
          .getBoundingClientRect().y - top,
      ) < 3,
    before.y - before.height / 2,
  );
  await item(page, "Идея").click();
  await button(page, "Заливка").click();
  await page.waitForTimeout(250);
  await shot(page, "board-colours");
  await page.getByRole("button", { name: "Синий" }).click();
  await saved(page, "fill=blue");
  await page.keyboard.press("Escape");
  await stage(page).focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+d");
  await page.waitForFunction(
    () => window.qa.artifacts.at(-1).content.match(/^arrow /gm)?.length === 2,
  );
  await page.waitForTimeout(200);
  await shot(page, "board-copies");
  await page.keyboard.press("Delete");
  await page.waitForFunction(
    () => window.qa.artifacts.at(-1).content.match(/^arrow /gm)?.length === 1,
  );
  await page.keyboard.press("p");
  await drag(page, { x: x - 60, y: y + 90 }, { x: x + 80, y: y + 130 });
  await saved(page, "pen ");
  await page.keyboard.press("Escape");
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 200);
  await page.keyboard.up("Control");
  await page.waitForTimeout(100);
  assert.notEqual(
    await page.locator(".gx-canvas-zoom > button").nth(1).textContent(),
    "100%",
  );
  await page.keyboard.press("Control+0");
  await png(page, "board-saved");
}

async function design(page) {
  await create(page, /Макет/);
  await page.getByText("Выберите размер").waitFor();
  await page.waitForTimeout(400);
  await shot(page, "design-start");
  await page.getByRole("button", { name: /Экран телефона/ }).click();
  await saved(page, "%% page 390x844");
  await page.waitForTimeout(200);
  const { x, y } = await place(stage(page));
  await page.keyboard.press("t");
  await page.mouse.click(x - 80, y - 100);
  await page.keyboard.type("Доброе утро");
  await page.keyboard.press("Escape");
  await saved(page, ": Доброе утро");
  await pick(page, "Добавить страницу", /История/);
  await saved(page, "%% page 1080x1920");
  await page.waitForTimeout(300);
  await shot(page, "design-pages");
  await page.locator('[data-page="1"]').click();
  await button(page, "Удалить страницу").click();
  await gone(page, "1080x1920");
  await png(page, "design-saved");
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
    file: { phase: "start", action: "create", kind, title: "Схема" },
  });
  for (const text of parts) {
    await emit({ status: "file", file: { phase: "part", text } });
    await page.waitForTimeout(120);
  }
  await page.locator(".gx-scene:visible", { hasText: look }).last().waitFor();
  await page.waitForTimeout(300);
  await shot(page, `${kind}-written`);
}

const schemes = process.argv[3] ? [process.argv[3]] : ["light", "dark"];
for (const scheme of schemes) {
  const page = await open(scheme, { width: 1440, height: 900 });
  page.shots = `${scheme}-`;
  await chart(page);
  await board(page);
  await design(page);
  await written(
    page,
    "board",
    [
      "oval start : Заявка\ndiamond check : Есть товар?\n",
      "box pack : Собрать заказ\nbox order fill=orange : Заказать у поставщика\noval end fill=green : Доставка\n",
      "arrow start > check\narrow check > pack : да\narrow check > order : нет\narrow order > pack\narrow pack > end\n",
    ],
    "нет",
  );
  await written(
    page,
    "design",
    [
      "%% page 390x844 #ffffff Главная\n",
      "text hi x=24 y=72 w=342 size=32 weight=heavy : Доброе утро\ntext sub x=24 y=120 w=342 size=16 ink=gray : Ваш кофе будет готов через 5 минут\n",
      "box card x=24 y=176 w=342 h=180 radius=24 fill=#1f4d3a ink=white size=24 weight=bold : Флэт уайт\nbox go x=24 y=748 w=342 h=56 radius=28 fill=black ink=white size=17 weight=bold : Повторить заказ\n",
    ],
    "Повторить заказ",
  );
  for (const width of [960]) {
    await page.setViewportSize({ width, height: 700 });
    await page.waitForTimeout(400);
    await shot(page, `narrow-${width}`);
  }
  assert.deepEqual(problems, []);
}
await finish();
