import assert from "node:assert/strict";
import { button, finish, open, problems, shot } from "./browser-kit.mjs";

const page = await open("dark");
page.shots = "navigation-";
const mode = page.locator(".gx-mode-switch");
const sidebar = page.locator(".gx-sidebar");
const main = page.locator(".gx-main");
const places = {
  projects: ["Проекты", "Проекты"],
  library: ["Библиотека", "Библиотека"],
  scheduled: ["По расписанию", "По расписанию"],
  plugins: ["Плагины", "Плагины"],
};
const state = () =>
  page.evaluate(() => ({
    code: document.querySelector(".gx-mode-switch")?.dataset.code === "true",
    current:
      document
        .querySelector('.gx-sections .gx-nav[aria-current="page"]')
        ?.textContent.trim() ?? "",
    composer: Boolean(document.querySelector(".gx-main .gx-composer")),
    tasks: Boolean(document.querySelector(".gx-main .gx-code-view")),
    empty: !document.querySelector(".gx-main")?.textContent.trim(),
  }));
let trail = [];
const settle = async (wanted) => {
  let now;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    now = await state();
    if (Object.entries(wanted).every(([key, value]) => now[key] === value))
      return;
    await page.waitForTimeout(50);
  }
  await shot(page, "stuck");
  assert.fail(
    `${trail.join(" → ")}: ${JSON.stringify(now)}, wanted ${JSON.stringify(wanted)}`,
  );
};
const steps = {
  genyxo: async () => {
    await mode.getByLabel("Genyxo").click();
    await settle({ code: false, composer: true, tasks: false, empty: false });
  },
  code: async () => {
    await mode.getByLabel("Code").click();
    await settle({ code: true, composer: true, tasks: true, empty: false });
  },
  chat: async () => {
    const { code } = await state();
    await sidebar
      .locator(".gx-nav", { hasText: code ? "Новая задача" : "Новый чат" })
      .first()
      .click();
    await settle({ code, composer: true, tasks: code, empty: false });
  },
};
for (const [name, [label]] of Object.entries(places))
  steps[name] = async () => {
    const { code } = await state();
    await button(sidebar, label).click();
    await settle({ code, current: label, tasks: false, empty: false });
  };
const walk = async (names) => {
  trail = [];
  for (const name of names) {
    trail.push(name);
    await steps[name]();
  }
};

await walk(["code", "genyxo", "code", "projects", "genyxo"]);
await walk(["projects", "code", "genyxo", "code", "projects", "genyxo"]);
const names = Object.keys(steps);
for (const from of names)
  for (const to of names)
    for (const back of ["genyxo", "code"]) await walk([from, to, back]);

const mark = () =>
  page.evaluate(() => ({
    code: document.querySelector(".gx-mode-switch").dataset.code,
    current:
      document
        .querySelector('.gx-sections .gx-nav[aria-current="page"]')
        ?.textContent.trim() ?? "",
    tasks: Boolean(document.querySelector(".gx-main .gx-code-view")),
  }));
const route = [
  "genyxo",
  "projects",
  "code",
  "library",
  "plugins",
  "genyxo",
  "scheduled",
  "code",
  "projects",
  "genyxo",
];
trail = [];
const seen = [];
for (const name of route) {
  await steps[name]();
  seen.push(await mark());
}
const past = async (label, wanted) => {
  trail = [label, JSON.stringify(wanted)];
  await button(sidebar, label).click();
  const { code, current, tasks } = wanted;
  await settle({ code: code === "true", current, tasks, empty: false });
};
for (const wanted of seen.slice(0, -1).reverse()) await past("Назад", wanted);
for (const wanted of seen.slice(1)) await past("Вперёд", wanted);

await main.waitFor();
for (const from of ["genyxo", "code"]) {
  await walk([from, "projects"]);
  await main.getByText("Альфа").first().click();
  await main.getByRole("heading", { name: "Альфа" }).waitFor();
  trail.push("project");
  await settle({ code: from === "code", empty: false });
  await walk([from === "code" ? "genyxo" : "code"]);
}

const many = await open("light", undefined, {
  prepare: () => {
    const { qa } = window;
    const [sample] = qa.chats;
    qa.chats = Array.from({ length: 34 }, (_, index) => ({
      ...sample,
      id: 500 + index,
      title: `Разговор ${index + 1}`,
      pinned: false,
      pinnedAt: null,
      section: null,
      projectId: null,
      archivedAt: null,
    }));
  },
});
const row = (index) =>
  many
    .locator(".gx-history .gx-row-main")
    .filter({ hasText: new RegExp(`^Разговор ${index}$`) });
const opened = async (index) => {
  await many
    .locator(".gx-history .gx-row[aria-current], .gx-history [aria-current]")
    .filter({ hasText: new RegExp(`Разговор ${index}$`) })
    .first()
    .waitFor();
  await many.locator(".gx-main .gx-composer").waitFor();
};
for (let index = 1; index <= 34; index += 1) {
  await row(index).click();
  await opened(index);
}
const past34 = many.locator(".gx-sidebar").getByLabel("Назад", { exact: true });
for (let index = 33; index >= 1; index -= 1) {
  await past34.click();
  await opened(index);
}
await many.locator(".gx-mode-switch").getByLabel("Code").click();
await many.locator(".gx-code-view").waitFor();
await many.locator(".gx-mode-switch").getByLabel("Genyxo").click();
await opened(1);

const small = await open("dark", { width: 620, height: 800 });
const show = () =>
  small.getByRole("button", { name: /^Показать панель/ }).click();
for (const [label, wanted] of [
  ["Code", "true"],
  ["Genyxo", "false"],
]) {
  if (!(await small.locator('.gx-shell[data-sidebar="open"]').count()))
    await show();
  await small.locator(".gx-mode-switch").getByLabel(label).click();
  await small.locator(`.gx-mode-switch[data-code="${wanted}"]`).waitFor();
  await small.locator(".gx-main .gx-composer").waitFor();
}

assert.deepEqual(problems, []);
await finish("navigation");
