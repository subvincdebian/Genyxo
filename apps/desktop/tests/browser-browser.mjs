import assert from "node:assert/strict";
import { button, finish, open, problems, shot } from "./browser-kit.mjs";

const web = (page, name) =>
  page.evaluate(
    (kind) =>
      (window.qa.web ?? [])
        .filter(([id]) => id === kind)
        .map(([, input]) => input),
    name,
  );
const reply = async (page, text) => {
  for (const event of [
    { status: "conversation", conversationId: 41 },
    { token: text },
    { status: "done", conversationId: 41 },
  ])
    await page.evaluate((value) => window.qa.emit(value), event);
};
const step = (value) =>
  `\`\`\`genyxo-browser\n${JSON.stringify(value)}\n\`\`\``;
const turns = (page, count) =>
  page.waitForFunction((want) => window.qa.turns.length === want, count);

const ready = async (page) => {
  await page.locator(".gx-main textarea").waitFor();
  await page.waitForTimeout(300);
};

async function browse(page) {
  await ready(page);
  await page.keyboard.press("Control+Shift+KeyB");
  const address = page.getByRole("combobox", { name: "Адрес или поиск" });
  await address.waitFor();
  await page.getByText("Куда идём?").waitFor();
  await shot(page, "start");
  await address.fill("shop.example");
  await address.press("Enter");
  await page.waitForFunction(() =>
    window.qa.web.some(([, input]) =>
      (input.url ?? input.go?.url)?.startsWith("https://shop.example"),
    ),
  );
  await page.getByRole("tab", { name: /Магазин/ }).waitFor();
  await shot(page, "page");
  await button(page, "О сайте").click();
  await page.getByText("Соединение защищено").waitFor();
  await page.getByText("Файлы cookie: 3").waitFor();
  await shot(page, "site");
  await page.keyboard.press("Escape");
  await button(page, "Меню браузера").click();
  await shot(page, "menu");
  await page.getByRole("menuitem", { name: "Найти на странице" }).click();
  await page.getByPlaceholder("Найти на странице").fill("чай");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() =>
    window.qa.web.some(([kind]) => kind === "find"),
  );
  await shot(page, "find");
  await page.keyboard.press("Escape");
  await button(page, "Меню браузера").click();
  await page.getByRole("menuitem", { name: "История" }).click();
  await page.getByPlaceholder("Поиск в истории").waitFor();
  await shot(page, "history");
  await page.keyboard.press("Escape");
}

async function work(page) {
  const field = page.locator(".gx-main textarea");
  await field.fill("Открой сайт shop.example и оформи заказ");
  await field.press("Enter");
  await turns(page, 1);
  await reply(
    page,
    `Открываю магазин.\n\n\`\`\`\n${JSON.stringify({ tool: "open", url: "https://shop.example/", note: "Открываю магазин" })}\n\`\`\``,
  );
  await turns(page, 2);
  await shot(page, "working");
  const states = await web(page, "show");
  assert.equal(states[0].state.title, "Genyxo работает");
  assert.equal(states[0].state.frame, true);
  await reply(
    page,
    step({ tool: "click", item: 1, note: "Оформляю заказ", risk: true }),
  );
  await page.getByText("Разрешить этот шаг?").waitFor();
  await shot(page, "ask");
  assert.equal(
    (await web(page, "act")).some((input) => input.terms.approved),
    false,
  );
  await page
    .locator(".gx-browser-strip")
    .getByRole("button", { name: "Разрешить" })
    .click();
  await turns(page, 3);
  assert.equal((await web(page, "act")).at(-1).terms.approved, true);
  await reply(page, "Заказ оформлен.");
  await page.getByText("Заказ оформлен.").waitFor();
  await page.locator(".gx-browser-strip").waitFor({ state: "detached" });
  assert.equal((await web(page, "show")).at(-1).state.title, "Готово");
  await shot(page, "done");
}

async function mark(page) {
  await button(page, "Сделать пометки на странице").click();
  const bar = page.getByRole("toolbar", { name: "Пометки" });
  await bar.waitFor();
  const send = bar.getByRole("button", { name: "В чат" });
  assert.equal(await send.isDisabled(), true);
  await page.waitForFunction(() =>
    window.qa.web.some(
      ([kind, { input }]) => kind === "mark" && input.do === "ink",
    ),
  );
  const { words } = (await web(page, "mark")).find(
    ({ input }) => input.do === "on",
  ).input;
  assert.equal(words.what, "Что изменить?");
  assert.ok(Object.values(words).every(Boolean));
  await button(bar, "Фигуры").click();
  await shot(page, "shapes");
  await page.getByRole("menuitemradio", { name: "Прямоугольник" }).click();
  await button(bar, "Цвет и толщина").click();
  await page.getByRole("radio", { name: "Синий" }).click();
  await page.getByRole("radio", { name: "5 px" }).click();
  await shot(page, "ink");
  await page.keyboard.press("Escape");
  const calls = (await web(page, "mark")).map(({ input }) => input);
  assert.ok(calls.some(({ tool }) => tool === "rect"));
  assert.deepEqual(calls.filter((input) => input.do === "ink").at(-1), {
    do: "ink",
    colour: "#0a84ff",
    width: 5,
  });
  await page.evaluate(() => window.qa.mark({ count: 1 }));
  await page.waitForFunction(
    () => !document.querySelector(".gx-marks .is-primary").disabled,
  );
  await shot(page, "marks");
  await page.evaluate(() => window.qa.mark({ wish: "send" }));
  await bar.waitFor({ state: "detached" });
  await page.locator(".gx-attachments li").nth(1).waitFor();
  await shot(page, "marked");
  const field = page.locator(".gx-main textarea");
  await field.fill("Исправь");
  await field.press("Enter");
  await turns(page, 4);
  const list = await page.evaluate(() => {
    const file = window.qa.turns
      .at(-1)
      .files.find(({ name }) => name === "Пометки · shop.example.txt");
    return new TextDecoder().decode(
      Uint8Array.from(atob(file.data), (letter) => letter.charCodeAt(0)),
    );
  });
  assert.match(list, /Сделай кнопку крупнее/);
  assert.match(list, /font-size: 16px → 20px/);
  assert.match(list, /BuyButton < Card/);
  await reply(page, "Готово.");
  assert.equal((await web(page, "mark")).at(-1).input.do, "off");
}

async function resize(page) {
  await button(page, "Меню браузера").click();
  await page.getByRole("menuitem", { name: /Размер устройства/ }).click();
  const bar = page.getByRole("toolbar", { name: "Размер устройства" });
  await bar.getByRole("textbox", { name: "Ширина страницы" }).fill("500");
  await page.keyboard.press("Enter");
  await bar.getByText("Свой размер").waitFor();
  await page.waitForTimeout(400);
  const spot = Object.values((await web(page, "place")).at(-1).spots)[0];
  assert.ok(Math.abs(spot.area.width / spot.scale - 500) < 2);
  await shot(page, "device");
  await button(bar, "Устройство").click();
  await shot(page, "devices");
  await page.keyboard.press("Escape");
  await button(bar, "Вернуть всю ширину").click();
}

async function shrink(page) {
  await button(page, "Мини-окно").click();
  const mini = page.locator(".gx-mini");
  await mini.waitFor();
  await page.waitForTimeout(500);
  await shot(page, "mini");
  const before = await mini.boundingBox();
  await page.mouse.move(before.x + 40, before.y + 16);
  await page.mouse.down();
  await page.mouse.move(420, 120, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(900);
  const after = await mini.boundingBox();
  assert.deepEqual([after.x, after.y], [16, 56]);
  const spot = Object.values((await web(page, "place")).at(-1).spots)[0];
  assert.equal(Math.round(spot.area.x), 16);
  await mini.locator("header").focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(50);
  assert.ok((await mini.boundingBox()).x > 700);
  await button(mini, "Вернуть в панель").click();
  await mini.waitFor({ state: "detached" });
  await button(page, "Меню браузера").click();
  await page.getByRole("menuitem", { name: "Перенести в новое окно" }).click();
  await page.getByText("Страница открыта в отдельном окне.").waitFor();
  await shot(page, "away");
  await button(page, "Вернуть сюда").click();
  await button(page, "Меню браузера").click();
  await page.getByRole("menuitem", { name: /Локальная сеть/ }).click();
  await shot(page, "network");
  await page.getByRole("menuitemradio", { name: /Разрешить для/ }).click();
  assert.deepEqual((await web(page, "trust")).at(-1).hosts, ["shop.example"]);
  await button(page, "Меню браузера").click();
  await page.getByRole("menuitem", { name: "Другие настройки" }).click();
  await page.getByRole("menuitem", { name: "Разрешения сайтов…" }).click();
  await page.getByText("Камера: разрешено").waitFor();
  await page.getByText("Локальная сеть: разрешена").waitFor();
  await shot(page, "permits");
  await page.keyboard.press("Escape");
}

async function markForCode(page) {
  await page.locator(".gx-main textarea").waitFor();
  await button(page, "Code").click();
  await page.getByRole("heading", { name: "Что нужно сделать?" }).waitFor();
  await page.keyboard.press("Control+Shift+KeyB");
  const address = page.getByRole("combobox", { name: "Адрес или поиск" });
  await address.fill("shop.example");
  await address.press("Enter");
  await page.getByRole("tab", { name: /Магазин/ }).waitFor();
  await button(page, "Сделать пометки на странице").click();
  const bar = page.getByRole("toolbar", { name: "Пометки" });
  await bar.waitFor();
  await page.waitForFunction(() =>
    window.qa.web.some(
      ([kind, { input }]) => kind === "mark" && input.do === "ink",
    ),
  );
  await page.evaluate(() => window.qa.mark({ count: 1 }));
  await page.waitForFunction(
    () => !document.querySelector(".gx-marks .is-primary").disabled,
  );
  await page.evaluate(() => window.qa.mark({ wish: "send" }));
  await page.locator(".gx-attachments li").nth(1).waitFor();
  await shot(page, "code-marked");
  const field = page.locator(".gx-main textarea");
  await field.fill("Исправь по пометкам");
  await field.press("Enter");
  await turns(page, 1);
  const names = await page.evaluate(() =>
    window.qa.turns.at(-1).files.map(({ name }) => name),
  );
  assert.ok(names.includes("genyxo-code.txt"));
  assert.ok(names.includes("Пометки · shop.example.txt"));
  assert.ok(names.some((name) => name.endsWith(".jpg")));
}

async function chrome(page) {
  await ready(page);
  await page.keyboard.press("Control+Comma");
  const settings = page.locator(".gx-dialog.is-settings");
  await settings.getByRole("tab", { name: "Браузер" }).click();
  const toggle = settings.getByRole("switch", {
    name: "Работа в Chrome и Edge",
  });
  await settings.getByText("Выключено").waitFor();
  await toggle.click();
  await settings.getByText("Жду расширение в браузере").waitFor();
  await settings.getByText("chrome://extensions").waitFor();
  await shot(page, "chrome-steps");
  await page.evaluate(() => window.qa.chrome(["Google Chrome"]));
  await settings.getByText("Подключено: Google Chrome").waitFor();
  assert.equal(await settings.getByText("chrome://extensions").count(), 0);
  await shot(page, "chrome-linked");
  await page.evaluate(() => window.qa.chrome([]));
  await toggle.click();
  await settings.getByText("Выключено").waitFor();
}

const schemes = process.argv[3] ? [process.argv[3]] : ["light", "dark"];
for (const scheme of schemes) {
  const page = await open(scheme, { width: 1440, height: 900 }, { live: true });
  page.shots = `${scheme}-`;
  await browse(page).catch(async (error) => {
    await shot(page, "failed");
    console.error(problems, await page.locator("body").innerText());
    throw error;
  });
  await work(page);
  await mark(page);
  await resize(page);
  await shrink(page);
  const code = await open(scheme, { width: 1440, height: 900 }, { live: true });
  code.shots = `${scheme}-`;
  await markForCode(code);
  const link = await open(scheme, { width: 1440, height: 900 }, { live: true });
  link.shots = `${scheme}-`;
  await chrome(link);
  assert.deepEqual(problems, []);
}
await finish();
