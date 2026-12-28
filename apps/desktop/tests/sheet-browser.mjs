import assert from "node:assert/strict";
import { button, finish, open, problems, shot } from "./browser-kit.mjs";

const source = (page) =>
  page.evaluate(() => window.qa.artifacts[0]?.content ?? "");
const saved = (page, part) =>
  page.waitForFunction(
    (text) => window.qa.artifacts[0]?.content.includes(text),
    part,
  );
const cell = (page, name) => {
  const [, letters, row] = /^([A-Z]+)(\d+)$/.exec(name);
  const column = [...letters].reduce(
    (sum, letter) => sum * 26 + letter.charCodeAt(0) - 64,
    0,
  );
  return page.locator(
    `.gx-sheet-row[aria-rowindex="${row}"] > .gx-sheet-cell[aria-colindex="${column}"]`,
  );
};
const type = async (page, ...lines) => {
  for (const line of lines) {
    for (const [index, value] of line.entries()) {
      if (index) await page.keyboard.press("Tab");
      await page.keyboard.type(value);
    }
    await page.keyboard.press("Enter");
    await page.keyboard.press("Home");
  }
};

async function create(page) {
  await page.locator(".gx-nav-with", { hasText: "Библиотека" }).hover();
  await button(page, "Создать файл").click();
  await page.getByRole("menuitem", { name: /Таблица/ }).click();
  await page.getByPlaceholder("Что должна считать эта таблица?").waitFor();
  await page.waitForTimeout(450);
  await cell(page, "A1").click();
  await type(
    page,
    ["Товар", "Цена", "Штук", "Сумма"],
    ["Чай", "20,5", "2", "=B2*C2"],
    ["Сок", "5", "4", "=B3*C3"],
    ["Кофе", "90", "1", "=B4*C4"],
  );
  await saved(page, "Кофе,90,1,=B4*C4");
  assert.match(await source(page), /Чай,20\.5,2,=B2\*C2/);
  assert.equal(await cell(page, "D2").innerText(), "41");
  assert.equal(await cell(page, "B2").innerText(), "20,5");
}

async function formulas(page) {
  await cell(page, "A5").click();
  await page.keyboard.type("Итого");
  await cell(page, "D5").click();
  await page.keyboard.type("=su");
  await page.getByRole("option", { name: "SUM", exact: true }).waitFor();
  await page.keyboard.press("Tab");
  await cell(page, "D2").hover();
  await page.mouse.down();
  await cell(page, "D4").hover();
  await page.mouse.up();
  assert.equal(
    await page.getByLabel("Содержимое ячейки").inputValue(),
    "=SUM(D2:D4",
  );
  await shot(page, "sheet-formula");
  await page.keyboard.press("Enter");
  await saved(page, "=SUM(D2:D4)");
  assert.equal(await cell(page, "D5").innerText(), "151");
  await cell(page, "B2").click();
  await page.keyboard.type("=1/0");
  await page.keyboard.press("Enter");
  assert.equal(await cell(page, "D5").innerText(), "#DIV/0!");
  await page.keyboard.press("Control+z");
  assert.equal(await cell(page, "D5").innerText(), "151");
}

async function look(page) {
  await cell(page, "A1").click();
  await cell(page, "D1").click({ modifiers: ["Shift"] });
  await page.keyboard.press("Control+b");
  await button(page, "Цвет").click();
  await page.getByRole("button", { name: "Зелёный" }).first().click();
  await cell(page, "B2").click();
  await cell(page, "B4").click({ modifiers: ["Shift"] });
  await page.getByRole("button", { name: /^Формат числа/ }).click();
  await page.getByRole("menuitemradio", { name: /Гривна/ }).click();
  await saved(page, "%% style B2:B4 format=uah");
  assert.match(await source(page), /%% style A1:D1 bold fill=green/);
  await page.getByText("Среднее").waitFor();
  await button(page, "Строки и колонки").click();
  await page.getByRole("menuitemradio", { name: "Закрепить шапку" }).click();
  await saved(page, "%% freeze 1");
  await page.mouse.move(5, 5);
  await page.waitForTimeout(250);
  await shot(page, "sheet-look");
}

async function order(page) {
  await page.locator('[aria-colindex="2"].gx-sheet-letter').click({
    button: "right",
  });
  await page
    .getByRole("menuitem", { name: "Сортировать по возрастанию" })
    .click();
  await page.waitForFunction(() =>
    /Сок,5[\s\S]*Чай[\s\S]*Кофе[\s\S]*Итого/.test(
      window.qa.artifacts[0].content,
    ),
  );
  await page.locator('[aria-colindex="1"].gx-sheet-letter').hover();
  await button(page, "Колонка A: сортировка и фильтр").click();
  await page.getByRole("menuitemcheckbox", { name: /Кофе/ }).click();
  await page.waitForTimeout(250);
  await shot(page, "sheet-filter");
  await page.keyboard.press("Escape");
  assert.equal(
    await page.locator(".gx-sheet-cell", { hasText: "Кофе" }).count(),
    0,
  );
  await page.getByRole("button", { name: /3 из 4/ }).click();
  await page.locator(".gx-sheet-cell", { hasText: "Кофе" }).waitFor();
}

async function edit(page) {
  await page.locator('.gx-sheet-number:text-is("2")').click();
  await page.locator('.gx-sheet-number:text-is("2")').click({
    button: "right",
  });
  await page.getByRole("menuitem", { name: "Вставить строку выше" }).click();
  await saved(page, "=SUM(D3:D5)");
  await page.keyboard.press("Control+z");
  await saved(page, "=SUM(D2:D4)");
  await cell(page, "F1").click();
  await page.keyboard.type("1");
  await page.keyboard.press("Enter");
  await page.keyboard.type("3");
  await page.keyboard.press("Enter");
  await cell(page, "F1").click();
  await cell(page, "F2").click({ modifiers: ["Shift"] });
  const grip = await page.locator(".gx-sheet-fill").boundingBox();
  await page.mouse.move(grip.x + 3, grip.y + 3);
  await page.mouse.down();
  await cell(page, "F5").hover();
  await page.mouse.up();
  await page.waitForFunction(() =>
    /,9\s*$/m.test(window.qa.artifacts[0].content),
  );
  assert.equal(await cell(page, "F5").innerText(), "9");
  await page.getByRole("button", { name: "Добавить лист" }).click();
  await page.keyboard.type("='Лист 1'!D5*2");
  await page.keyboard.press("Enter");
  assert.equal(await cell(page, "A1").innerText(), "302");
  await page.getByRole("tab", { name: "Лист 2" }).dblclick();
  await page.keyboard.type("Прогноз");
  await page.keyboard.press("Enter");
  await saved(page, "## Прогноз");
  await page.getByRole("tab", { name: "Лист 1" }).dblclick();
  await page.keyboard.type("Склад");
  await page.keyboard.press("Enter");
  await saved(page, "=Склад!D5*2");
  await page.waitForTimeout(200);
  await shot(page, "sheet-tabs");
  await button(page, "Скачать").click();
  await page.getByRole("menuitem", { name: "Excel" }).click();
  await page.getByText(/Скачано: .*xlsx/).waitFor();
}

const schemes = process.argv[3] ? [process.argv[3]] : ["light", "dark"];
for (const scheme of schemes) {
  const page = await open(scheme, { width: 1440, height: 900 });
  page.shots = `${scheme}-`;
  await create(page);
  await formulas(page);
  await look(page);
  await order(page);
  await edit(page);
  assert.deepEqual(problems, []);
}
await finish();
