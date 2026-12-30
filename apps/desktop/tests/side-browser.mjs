import assert from "node:assert/strict";
import { button, finish, open, problems, shot } from "./browser-kit.mjs";

const panel = (page) => page.locator(".gx-side");
const tabs = (page) => panel(page).locator(".gx-side-head").getByRole("tab");
const isOpen = (page) => panel(page).isVisible();
const width = async (page) => (await panel(page).boundingBox()).width;
const calls = (page, name) =>
  page.evaluate(
    (kind) =>
      (window.qa.web ?? [])
        .filter(([id]) => id === kind)
        .map(([, input]) => input),
    name,
  );
const enter = async (page, name) => {
  await page
    .locator(".gx-sidebar .gx-row", { hasText: name })
    .first()
    .getByRole("button")
    .first()
    .click();
  await page.locator(".gx-main textarea").waitFor();
};
const visit = async (page, address) => {
  await page.keyboard.press("Control+Shift+KeyB");
  const field = page.getByRole("combobox", { name: "Адрес или поиск" });
  await field.waitFor();
  await field.fill(address);
  await field.press("Enter");
  await tabs(page).filter({ hasText: "Магазин" }).first().waitFor();
};

const prepare = () => {
  window.qa.messages[902] = [
    {
      id: 1,
      role: "assistant",
      content: String.raw`Партия:

$$
\begin{array}{|c|l|l|l|}
\hline
\text{Ход} & \text{Белые} & \text{Чёрные} & \text{Что произошло} \\ \hline
1 & \text{e4} & \text{c5} & \text{Сицилианская защита, самый частый ответ на первый ход королевской пешкой} \\ \hline
2 & \text{Nf3} & \text{d6} & \text{Белые готовят d4 и быстрое развитие фигур на королевском фланге} \\ \hline
\end{array}
$$`,
      createdAt: "2026-12-01T10:00:00Z",
    },
  ];
  const chat = (id, title) => ({
    ...window.qa.chats[0],
    id,
    title,
    pinnedAt: null,
    archivedAt: null,
    projectId: null,
  });
  window.qa.chats = [chat(901, "Покупки"), chat(902, "Шахматы")];
};

const shells = (page, name) =>
  page.evaluate(
    (kind) =>
      (window.qa.shells ?? [])
        .filter(([id, input]) => id === kind && input.terminal !== null)
        .map(([, input]) => input),
    name,
  );
const started = (page, count) =>
  page.waitForFunction(
    (want) =>
      (window.qa.shells ?? []).filter(([kind]) => kind === "open").length ===
      want,
    count,
  );

async function shell(page) {
  await enter(page, "Шахматы");
  await button(page, "Проект или папка: не выбраны").click();
  await page.getByRole("menuitemradio", { name: /site/ }).click();
  await page.keyboard.press("Control+Backquote");
  const trust = panel(page).getByRole("button", { name: /^Доверять/ });
  await trust.or(panel(page).locator(".gx-terminal")).first().waitFor();
  if (await trust.count()) await trust.click();
  await started(page, 1);
  const [{ project }] = await shells(page, "open");
  await enter(page, "Покупки");
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".gx-terminal").isVisible(), false);
  await enter(page, "Шахматы");
  await page.locator(".gx-terminal").waitFor();
  assert.equal((await shells(page, "open")).length, 1);
  assert.equal((await shells(page, "close")).length, 0);
  await shot(page, "shell");
  await page.waitForTimeout(600);
  await page.reload();
  await page.locator(".gx-main textarea").waitFor();
  await page.waitForTimeout(300);
  assert.equal((await shells(page, "open")).length, 0);
  await enter(page, "Шахматы");
  await started(page, 1);
  assert.equal((await shells(page, "open"))[0].project, project);
  await page
    .locator(".gx-side-head")
    .getByRole("button", { name: /^Закрыть.*Терминал/ })
    .click();
  await page.waitForFunction(() =>
    window.qa.shells.some(
      ([kind, input]) => kind === "close" && input.terminal,
    ),
  );
}

const schemes = process.argv[3] ? [process.argv[3]] : ["light", "dark"];
for (const scheme of schemes) {
  const page = await open(
    scheme,
    { width: 1440, height: 900 },
    { live: true, prepare },
  );
  page.shots = `${scheme}-`;
  await page.locator(".gx-main textarea").waitFor();
  assert.equal(await isOpen(page), false);

  await enter(page, "Покупки");
  assert.equal(await isOpen(page), false);
  await page.locator(".gx-side-toggle").click();
  await panel(page)
    .getByRole("button", { name: /^Терминал/ })
    .waitFor();
  const narrow = await width(page);
  assert.ok(narrow >= 280 && narrow <= 300, `empty panel ${narrow}`);
  assert.equal(
    await panel(page).evaluate((item) =>
      [...item.querySelectorAll(".gx-item, .gx-item *")].some(
        (part) => part.scrollWidth > part.clientWidth + 1 && part.clientWidth,
      ),
    ),
    false,
  );
  await shot(page, "bare");
  await visit(page, "shop.example");
  const wide = await width(page);
  assert.ok(wide > narrow * 1.5, `${wide} after ${narrow}`);
  await shot(page, "page");

  await enter(page, "Шахматы");
  assert.equal(await isOpen(page), false);
  await page.locator(".gx-main table").waitFor();
  assert.equal(await page.locator(".gx-main .katex").count(), 0);
  assert.equal(
    await page
      .locator(".gx-main table")
      .evaluate(
        ({ parentElement: box }) => box.scrollWidth <= box.clientWidth + 1,
      ),
    true,
  );
  await shot(page, "table");
  await page.keyboard.press("Control+Period");
  assert.equal(await tabs(page).count(), 0);
  await enter(page, "Покупки");
  assert.equal(await isOpen(page), true);
  assert.equal(await tabs(page).count(), 1);
  assert.equal((await calls(page, "close")).filter(({ tab }) => tab).length, 0);
  await enter(page, "Шахматы");
  assert.equal(await isOpen(page), false);

  await enter(page, "Покупки");
  const field = page.locator(".gx-main textarea");
  await field.fill("Открой сайт second.example в новой вкладке");
  await field.press("Enter");
  await page.waitForFunction(() => window.qa.turns.length === 1);
  await enter(page, "Шахматы");
  const step = JSON.stringify({
    tool: "open",
    url: "https://second.example/",
    new: true,
  });
  for (const event of [
    { status: "conversation", conversationId: 901 },
    { token: `\`\`\`genyxo-browser\n${step}\n\`\`\`` },
    { status: "done", conversationId: 901 },
  ])
    await page.evaluate((value) => window.qa.emit(value), event);
  await page.waitForFunction(() =>
    window.qa.web.some(
      ([kind, input]) => kind === "act" && input.act.tool === "open",
    ),
  );
  await page.waitForTimeout(300);
  assert.equal(await isOpen(page), false);
  await enter(page, "Покупки");
  assert.equal(await tabs(page).count(), 2);
  await page.waitForTimeout(600);

  await page.reload();
  await page.locator(".gx-main textarea").waitFor();
  assert.equal(await isOpen(page), false);
  assert.equal((await calls(page, "open")).length, 0);
  await enter(page, "Покупки");
  await tabs(page).nth(1).waitFor();
  assert.equal(await tabs(page).count(), 2);
  await page.waitForFunction(
    () => window.qa.web.filter(([kind]) => kind === "open").length === 1,
  );
  await shot(page, "restored");
  await tabs(page).first().click();
  await page.waitForFunction(
    () => window.qa.web.filter(([kind]) => kind === "open").length === 2,
  );
  assert.ok(
    (await calls(page, "open")).every(({ url }) =>
      /^https:\/\/(shop|second)\.example\//.test(url),
    ),
  );
  await enter(page, "Шахматы");
  assert.equal(await isOpen(page), false);
  await button(page, "Новый чат").first().click();
  assert.equal(await isOpen(page), false);
  assert.deepEqual(problems, []);
  await shell(page);
  assert.deepEqual(
    problems
      .splice(0)
      .filter(
        (text) =>
          !/^(?:Applying inline style|Refused to apply a stylesheet)/.test(
            text,
          ),
      ),
    [],
  );
}
await finish();
