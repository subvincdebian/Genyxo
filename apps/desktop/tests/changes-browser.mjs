import assert from "node:assert/strict";
import { button, finish, fits, open, problems, shot } from "./browser-kit.mjs";

const side = (page) => page.locator(".gx-side");
const file = (page, path) =>
  side(page).getByRole("region", { name: path, exact: true });
const share = (page) =>
  page.locator(".gx-main .gx-bar").getByRole("button", { name: /Поделиться/ });
const box = (locator) => locator.boundingBox();
const toggle = (page) =>
  page.getByRole("button", { name: /(Показать|Скрыть) боковую панель/ });

async function start(page) {
  await page
    .locator(".gx-row", { hasText: "Идеи для сайта" })
    .getByRole("button")
    .first()
    .click();
  await button(page, "Проект или папка: не выбраны").click();
  await page.getByRole("menuitemradio", { name: /site/ }).click();
  await button(page, "Доверять папке").click();
  const trust = page.locator("dialog[open]");
  if (await trust.count()) {
    await trust.getByRole("button", { name: /Доверять/ }).click();
    await trust.waitFor({ state: "detached" });
  }
}

async function empty(page) {
  const before = await box(share(page));
  await toggle(page).click();
  await page.locator(".gx-side-home").waitFor();
  await page.waitForTimeout(300);
  await button(page, "Открыть другое").waitFor();
  assert.equal(await button(page, "Развернуть панель").count(), 0);
  assert.equal(await button(page, "Переместить панель").count(), 0);
  assert.deepEqual(await box(share(page)), before);
  const bar = await box(page.locator(".gx-main .gx-bar"));
  const panel = await box(side(page));
  assert.ok(panel.y >= bar.y + bar.height - 1);
  assert.ok(bar.x + bar.width >= panel.x + panel.width - 1);
  await shot(page, "empty-panel");
}

async function list(page) {
  await page
    .locator(".gx-side-home")
    .getByRole("button", { name: /Изменения/ })
    .click();
  const app = file(page, "src/app.ts");
  await app.locator("mark", { hasText: "Desktop" }).waitFor();
  assert.equal(await app.locator('[data-kind="add"]').count(), 2);
  await file(page, "src/menu/Menu.tsx")
    .getByText("export const Menu")
    .waitFor();
  await file(page, "src/menu/Menu.tsx").getByText("Новый").waitFor();
  assert.ok(await fits(page));
  await page.waitForTimeout(300);
  await shot(page, "changes");
}

async function expand(page) {
  const app = file(page, "src/app.ts");
  await button(app, "Показать строки ниже").click();
  await app.getByText("export const last = 11;").waitFor();
  await button(app, "Показать строки без изменений: 4").click();
  await app.getByText('import { agents } from "./agents";').waitFor();
  await button(app, "Действия: app.ts").click();
  await page.waitForTimeout(250);
  await shot(page, "changes-menu");
  await page.getByRole("menuitem", { name: "Показать в папке" }).click();
  assert.match(
    (await page.evaluate(() => window.qa.revealed)).at(-1),
    /\/src\/app\.ts$/,
  );
}

async function actions(page) {
  const app = file(page, "src/app.ts");
  await button(app, "Действия: app.ts").click();
  await page.getByRole("menuitem", { name: "Прикрепить к сообщению" }).click();
  await page.locator(".gx-main").getByText("app.ts.diff.txt").waitFor();
  await button(side(page), "Параметры изменений").click();
  await page.getByRole("menuitem", { name: "Свернуть все" }).click();
  assert.equal(await side(page).locator(".gx-diff-body").count(), 0);
  await button(side(page), "Найти файл").click();
  await side(page).getByRole("searchbox").fill("menu");
  await app.waitFor({ state: "detached" });
  await page.keyboard.press("Escape");
  await app.waitFor();
}

async function places(page) {
  for (const name of ["Слева", "Сверху", "Снизу", "Справа"]) {
    await button(page, "Переместить панель").click();
    await page.getByRole("radio", { name }).click();
    await page.waitForTimeout(300);
    const bar = await box(page.locator(".gx-main .gx-bar"));
    const panel = await box(side(page));
    assert.ok(bar.y < 1, name);
    assert.ok(panel.y >= bar.height - 1, name);
    await share(page).click({ trial: true });
    await shot(page, `place-${name}`);
  }
  await button(page, "Развернуть панель").click();
  await share(page).click({ trial: true });
  assert.equal(await page.locator(".gx-main textarea").isVisible(), false);
  await shot(page, "wide");
}

async function openFile(page) {
  await button(file(page, "src/app.ts"), "Открыть файл").click();
  await side(page).getByRole("tab", { name: "app.ts" }).waitFor();
  await page.keyboard.press("Control+KeyW");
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
          empty,
          list,
          expand,
          actions,
          places,
          openFile,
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
