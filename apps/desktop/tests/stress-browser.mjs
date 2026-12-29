import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { finish, open, problems, shot } from "./browser-kit.mjs";

const lengthen = () => {
  const tail =
    "🔥<b>bold</b>;DROP_TABLE_projects;—_длинное_имя_для_проверки_обрезки_1234567890_1234567890_1234567890";
  const { qa } = window;
  for (const list of [
    "chats",
    "projects",
    "files",
    "skills",
    "installed",
    "folders",
    "tasks",
    "connections",
    "kept",
  ])
    for (const item of qa[list] ?? [])
      for (const field of ["title", "name", "conversation"])
        if (typeof item[field] === "string") item[field] += tail;
  qa.name = `Имя${tail}`;
};
const spilled = (page) =>
  page.evaluate(() => {
    const found = [];
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    while (walker.nextNode()) {
      const { currentNode: node } = walker;
      const parent = node.parentElement;
      if (
        !node.data.trim() ||
        !parent?.checkVisibility({ opacityProperty: true })
      )
        continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.width < 2) continue;
      let { right } = box;
      for (let at = parent; at && at !== document.body; at = at.parentElement) {
        const edge = at.getBoundingClientRect();
        const style = getComputedStyle(at);
        if (style.overflowX !== "visible") right = Math.min(right, edge.right);
        if (right > edge.right + 1 && edge.width > 2) {
          found.push(
            `${at.className || at.tagName}: ${node.data.slice(0, 30)}`,
          );
          break;
        }
        if (at.matches("dialog, [popover]")) break;
      }
    }
    return [...new Set(found)];
  });
const web = createRequire(new URL("../../web/package.json", import.meta.url));
const axe = readFileSync(
  createRequire(web.resolve("@axe-core/playwright")).resolve(
    "axe-core/axe.min.js",
  ),
  "utf8",
);
const barriers = async (page) => {
  if (!(await page.evaluate(() => "axe" in window))) await page.evaluate(axe);
  return page.evaluate(async () => {
    const { violations } = await window.axe.run(
      { exclude: ['[aria-hidden="true"]'] },
      {
        runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
        rules: {
          "label-content-name-mismatch": { enabled: false },
          "aria-required-children": { enabled: false },
        },
      },
    );
    return violations.flatMap((rule) =>
      rule.nodes.map((node) => `${rule.id} ${node.target.join(" ")}`),
    );
  });
};
const spills = [];
const whole = async (page, place) => {
  await page.waitForTimeout(350);
  await shot(page, place);
  for (const item of [...(await spilled(page)), ...(await barriers(page))])
    spills.push(`${place}: ${item}`);
};

for (const [scheme, size] of [
  ["dark", { width: 1440, height: 900 }],
  ["light", { width: 820, height: 700 }],
]) {
  const page = await open(scheme, size, { prepare: lengthen });
  page.shots = `stress-${size.width}-`;
  const sidebar = page.locator(".gx-sidebar");
  await whole(page, "plugins");
  for (const name of ["Проекты", "Библиотека", "По расписанию"]) {
    await sidebar.locator(".gx-nav", { hasText: name }).first().click();
    await page.locator(".gx-main h1", { hasText: name }).waitFor();
    await whole(page, name);
  }
  await sidebar.locator(".gx-nav", { hasText: "Проекты" }).first().click();
  await page.locator(".gx-card").first().hover();
  await page.locator(".gx-card-tools button").first().click();
  await whole(page, "project-menu");
  await page.getByRole("menuitem", { name: "Удалить" }).click();
  const undo = page.getByRole("button", { name: "Отменить" });
  await undo.waitFor();
  await whole(page, "project-delete");
  await undo.click();
  await undo.waitFor({ state: "detached" });
  await page.locator(".gx-card-main").first().click();
  await page.locator(".gx-block").first().waitFor();
  await whole(page, "project");
  await sidebar.locator(".gx-history .gx-row-main").first().click();
  await page.locator(".gx-main .gx-composer").waitFor();
  await whole(page, "chat");
  await page.locator(".gx-title").first().click();
  await whole(page, "chat-title");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+KeyK");
  await page.locator(".gx-palette").waitFor();
  await whole(page, "palette");
  await page.keyboard.press("Escape");
  await page.locator(".gx-palette").waitFor({ state: "detached" });
  await sidebar.locator(".gx-row-main").first().click({ button: "right" });
  await whole(page, "chat-menu");
  await page.keyboard.press("Escape");
  await sidebar.locator(".gx-account").click();
  await whole(page, "account");
  await page.getByRole("menuitem", { name: "Настройки", exact: true }).click();
  await page.locator('.gx-settings-tabs [role="tab"]').first().waitFor();
  for (const tab of await page
    .locator('.gx-settings-tabs [role="tab"]')
    .all()) {
    await tab.click();
    await whole(page, `settings-${(await tab.textContent()).trim()}`);
  }
  await page.keyboard.press("Escape");
  await page.locator("dialog[open]").waitFor({ state: "detached" });
  await page.locator(".gx-mode-switch").getByLabel("Code").click();
  await page.locator(".gx-code-view").waitFor();
  await whole(page, "code");
  await page.locator(".gx-strip .gx-pill").last().click();
  await whole(page, "folders");
  await page.keyboard.press("Escape");
}

assert.deepEqual(spills, []);

const poor = await open("dark", undefined, {
  prepare: () => {
    window.qa.credits = 0;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(
      "@layer old { [popover] { height: -webkit-fill-available; height: stretch; } }",
    );
    document.adoptedStyleSheets = [sheet];
  },
});
poor.shots = "stress-";
const notice = poor.locator(".gx-notice", { hasText: "Осталось кредитов: 0" });
await notice.waitFor();
await shot(poor, "low-balance");
assert.ok((await notice.boundingBox()).height < 60);
const opener = poor.locator(".gx-sidebar .gx-row").first();
await opener.click({ button: "right" });
const menu = poor.locator(".gx-popover:popover-open");
await menu.waitFor();
await poor.waitForTimeout(200);
assert.ok(
  await menu.evaluate((item) => {
    const { bottom } = [...item.querySelectorAll(".gx-item")]
      .at(-1)
      .getBoundingClientRect();
    return item.getBoundingClientRect().bottom - bottom < 24;
  }),
);

const page = await open("dark");
page.shots = "stress-";
const search = page.getByRole("searchbox").first();
await search.fill(`${"ж".repeat(99)}🔥${"длинный запрос ".repeat(30)}`);
await page.waitForFunction(() =>
  window.qa.calls.some(
    ([name, input]) => name === "skills-catalog" && input.query,
  ),
);
const asked = await page.evaluate(() =>
  window.qa.calls
    .filter(([name, input]) => name === "skills-catalog" && input.query)
    .map(([, input]) => input.query),
);
for (const query of asked) {
  assert.equal(query, "ж".repeat(99));
  assert.doesNotThrow(() => encodeURIComponent(query));
}

const bare = await open("dark", undefined, {
  prepare: () => (window.qa.folders = []),
});
bare.shots = "stress-";
await bare.locator(".gx-mode-switch").getByLabel("Code").click();
const area = bare.locator(".gx-main .gx-composer textarea");
await area.pressSequentially("@");
const choose = bare.getByRole("option", { name: /Выбрать папку…/ });
await choose.waitFor();
await shot(bare, "at-no-folder");
await area.pressSequentially("a");
await choose.waitFor({ state: "detached" });
await area.press("Backspace");
await choose.waitFor();
await bare.evaluate(() => {
  window.qa.folders = [
    {
      id: "site",
      name: "site",
      path: "C:\\work\\site",
      trusted: true,
      host: null,
    },
  ];
});
await area.press("Enter");
await bare.getByRole("option", { name: /Menu\.tsx/ }).waitFor();
await shot(bare, "at-folder");
await area.press("Enter");
assert.match(await area.inputValue(), /^@\S+ $/);

assert.deepEqual(problems, []);
await finish();
