import assert from "node:assert/strict";
import { button, finish, open, problems, shot } from "./browser-kit.mjs";

const calls = (page, name) =>
  page.evaluate(
    (operation) =>
      window.qa.calls
        .filter(([id]) => id === operation)
        .map(([, input]) => input),
    name,
  );
const emit = (page, value) =>
  page.evaluate((item) => window.qa.emit(item), value);
const saved = (page, text) =>
  page.waitForFunction(
    (part) => window.qa.artifacts.some((item) => item.content.includes(part)),
    text,
  );
const content = (page, at = 0) =>
  page.evaluate((index) => window.qa.artifacts[index].content, at);

const lab = `<p align="center">Міністерство освіти і науки України</p>

<h1 align="center">Лабораторна робота № 1</h1>

<p align="center">Визначення прискорення вільного падіння</p>

\\pagebreak

## Мета роботи

Виміряти **прискорення** за допомогою маятника, $T = 2\\pi\\sqrt{l/g}$.

$$
g = \\frac{4\\pi^2 l}{T^2}
$$

## Хід роботи

1. Закріпити нитку.
2. Виміряти *довжину* нитки.

| № | l, м | T, с |
| --- | :---: | ---: |
| 1 | 1,00 | 2,01 |
| 2 | 0,80 | 1,79 |

- [x] Прилади
- [ ] Висновок`;

async function plus(page) {
  const library = page.locator(".gx-nav-with", { hasText: "Библиотека" });
  const add = library.locator(".gx-nav-plus");
  assert.equal(
    await add.evaluate((node) => getComputedStyle(node).opacity),
    "0",
  );
  await library.hover();
  await page.waitForFunction(
    () =>
      getComputedStyle(
        document.querySelector('.gx-nav-plus[aria-label="Создать файл"]'),
      ).opacity === "1",
  );
  await add.click();
  await page.getByRole("menuitem", { name: /Документ/ }).waitFor();
  await page.waitForTimeout(250);
  await shot(page, "files-menu");
  await page.getByRole("menuitem", { name: /Документ/ }).click();
  const paper = page.locator(".gx-paper");
  await paper.waitFor();
  await page.getByPlaceholder("О чём должен быть этот документ?").waitFor();
  await page.locator(".gx-mode", { hasText: "Документ" }).waitFor();
  await page.waitForTimeout(300);
  await shot(page, "files-blank");

  await paper.click();
  await page.keyboard.type("# План");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Первый абзац");
  await page.keyboard.press("Control+b");
  await page.keyboard.type(" жирный");
  await page.keyboard.press("Control+b");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- один");
  await page.keyboard.press("Enter");
  await page.keyboard.type("два");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("внутри");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("цена 5 * 3 и a_b");
  await saved(page, "цена");
  await page.getByText("Сохранено", { exact: true }).waitFor();
  assert.equal(
    await content(page),
    "# План\n\nПервый абзац **жирный**\n\n- один\n- два\n  - внутри\n\nцена 5 * 3 и a_b",
  );
  assert.equal(await page.getByLabel("Название файла").inputValue(), "План");
  await page.keyboard.press("Control+z");
  await page.waitForFunction(
    () => !document.querySelector(".gx-paper").textContent.includes("a_b"),
  );
  await page.keyboard.press("Control+y");
  await saved(page, "a_b");
  await button(page, "Вставить").click();
  await page.getByRole("menuitem", { name: "Таблица" }).click();
  await page.keyboard.type("Имя");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Число");
  await button(page, "Изменить таблицу").click();
  await page.getByRole("menuitem", { name: "Строка ниже" }).click();
  await saved(page, "| Имя");
  await page.locator(".gx-paper > p").last().click();
  await button(page, "Вставить").click();
  await page
    .getByRole("menuitem", { name: "Формула отдельной строкой" })
    .click();
  await page.getByLabel("LaTeX").fill("\\frac{a}{b}");
  await page.locator(".gx-doc-formula .katex").waitFor();
  await shot(page, "files-formula");
  await button(page, "Готово").click();
  await saved(page, "$$\n\\frac{a}{b}\n$$");
  await shot(page, "files-written");
  const saves = await calls(page, "artifacts-save");
  assert.equal(saves[0].kind, "doc");
  assert.ok(saves.slice(1).every((item) => item.id && item.revision));
}

async function agent(page) {
  await page
    .getByPlaceholder("О чём должен быть этот документ?")
    .fill("Добавь вывод");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.qa.turns.length === 1);
  const id = await page.evaluate(() => window.qa.artifacts[0].id);
  assert.equal(await page.evaluate(() => window.qa.turns[0].artifactId), id);
  await emit(page, { status: "conversation", conversationId: 31 });
  await emit(page, {
    status: "file",
    file: { phase: "start", action: "patch", id, title: "" },
  });
  await page.getByText("Genyxo пишет…").waitFor();
  assert.equal(
    await page.locator(".gx-paper").getAttribute("contenteditable"),
    "false",
  );
  await emit(page, {
    status: "file",
    file: { phase: "part", text: "<<<<<<< SEARCH" },
  });
  const card = await page.evaluate(() => {
    const [file] = window.qa.artifacts;
    file.content += "\n\n## Вывод\n\nВсё получилось.";
    file.revision += 1;
    file.history.unshift({
      revision: file.revision,
      title: file.title,
      content: file.content,
      author: "agent",
      createdAt: new Date().toISOString(),
    });
    const { id, kind, title, revision } = file;
    return { id, kind, title, revision, whole: true };
  });
  await emit(page, { status: "file", file: { phase: "done", card } });
  await page.locator(".gx-paper", { hasText: "Всё получилось." }).waitFor();
  await emit(page, {
    token: `Добавил вывод.\n\n\`\`\`genyxo-file\n${JSON.stringify(card)}\n\`\`\`\n\n`,
  });
  await emit(page, { status: "done", messageId: 32 });
  await page.locator(".gx-file-card", { hasText: "План" }).waitFor();
  await button(page, "Версии").click();
  await page.getByText("Изменил Genyxo").waitFor();
  await shot(page, "files-versions");
  await page
    .getByRole("menuitem", { name: /Изменили вы/ })
    .first()
    .click();
  await page.getByText(/Версия от/).waitFor();
  assert.ok(
    !(await page.locator(".gx-paper").textContent()).includes("получилось"),
  );
  await button(page, "К текущей").click();
  await page.locator(".gx-paper", { hasText: "Всё получилось." }).waitFor();
}

async function created(page) {
  await button(page, "Новый чат").first().click();
  await page
    .getByPlaceholder("Спросите что угодно")
    .fill("напиши лабораторну роботу мені");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.qa.turns.length === 2);
  const turn = await page.evaluate(() => window.qa.turns[1]);
  assert.equal(turn.artifactId, undefined);
  assert.equal(turn.artifactKind, undefined);
  await emit(page, { status: "conversation", conversationId: 33 });
  await emit(page, {
    status: "file",
    file: {
      phase: "start",
      action: "create",
      kind: "doc",
      title: "Лабораторна робота № 1",
    },
  });
  for (let at = 0; at < lab.length; at += 90) {
    await emit(page, {
      status: "file",
      file: { phase: "part", text: lab.slice(at, at + 90) },
    });
    if (at === 360) {
      await page.waitForTimeout(200);
      await shot(page, "files-writing");
    }
  }
  const card = await page.evaluate((text) => {
    const file = {
      id: "00000000-0000-4000-8000-0000000000ff",
      kind: "doc",
      title: "Лабораторна робота № 1",
      content: text,
      revision: 1,
      conversationId: 33,
      history: [],
    };
    window.qa.artifacts.push(file);
    window.qa.kept.unshift({
      id: 777,
      name: "Лабораторна робота № 1.pdf",
      type: "document",
      artifactId: file.id,
      url: `https://genyxo.com/api/chat/artifacts/doc/${file.id}`,
      createdAt: new Date().toISOString(),
    });
    const { id, kind, title, revision } = file;
    return { id, kind, title, revision, whole: true };
  }, lab);
  await emit(page, { status: "file", file: { phase: "done", card } });
  await emit(page, {
    token: `Готово: титульна сторінка, хід роботи й таблиця.\n\n\`\`\`genyxo-file\n${JSON.stringify(card)}\n\`\`\`\n\n`,
  });
  await emit(page, { status: "done", messageId: 34 });
  const paper = page.locator(".gx-paper:visible");
  await paper.locator("hr[data-page]").waitFor();
  assert.equal(await paper.locator("h1").getAttribute("data-align"), "center");
  await paper.locator(".katex").first().waitFor();
  await shot(page, "files-lab");
  await paper.locator("li", { hasText: "Висновок" }).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" готовий");
  await page.waitForFunction(() =>
    window.qa.artifacts[1].content.includes("готовий"),
  );
  assert.equal(
    await content(page, 1),
    lab.replace("[ ] Висновок", "[ ] Висновок готовий"),
  );
  await button(page, "Скачать").click();
  await page.waitForTimeout(250);
  await shot(page, "files-download");
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "PDF" }).click(),
  ]);
  assert.equal(
    file.suggestedFilename().replaceAll("_", " "),
    "Лабораторна робота № 1.pdf",
  );
  await page.waitForTimeout(200);

  await page.locator(".gx-nav", { hasText: "Библиотека" }).click();
  await page.locator(".gx-tile", { hasText: "План" }).waitFor();
  await page.waitForTimeout(300);
  await shot(page, "files-library");
  assert.equal(await page.locator(".gx-side").isVisible(), false);
  await page.locator(".gx-tile", { hasText: "Лабораторна" }).click();
  await page.locator(".gx-tile", { hasText: "План" }).click();
  await page.getByRole("tab", { name: "План", exact: true }).click();
  await button(
    page.locator(".gx-artifact:visible"),
    "Действия с файлом",
  ).click();
  await page.getByRole("menuitem", { name: "Удалить файл" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Удалить" })
    .click();
  await page.waitForFunction(() => window.qa.artifacts.length === 1);
}

async function offline(page) {
  await page.evaluate(() => (window.qa.refuseSave = true));
  await page.locator(".gx-nav-with", { hasText: "Библиотека" }).hover();
  await button(page, "Создать файл").click();
  await page.getByRole("menuitem", { name: /Документ/ }).click();
  const paper = page.locator(".gx-paper:visible");
  await paper.click();
  await page.keyboard.type("Без сети");
  await page.getByText("Не сохранено").waitFor();
  await page.evaluate(() => (window.qa.refuseSave = false));
  await page.getByText("Не сохранено").click();
  await page
    .locator(".gx-artifact:visible")
    .getByText("Сохранено", { exact: true })
    .waitFor();
}

const schemes = process.argv[3] ? [process.argv[3]] : ["light", "dark"];
for (const scheme of schemes) {
  const page = await open(scheme, { width: 1440, height: 900 });
  page.shots = `${scheme}-`;
  await plus(page);
  await agent(page);
  await created(page);
  await offline(page);
  assert.deepEqual(problems, []);
}
await finish();
