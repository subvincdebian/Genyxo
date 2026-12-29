import assert from "node:assert/strict";
import {
  button,
  finish,
  open,
  problems,
  safari,
  shot,
} from "./browser-kit.mjs";

const size = { width: 1280, height: 800 };
const enter = async (scheme) => {
  const page = await open(scheme, size, { live: true, label: "pet" });
  page.shots = `${scheme}-`;
  await page.evaluate(() => {
    document.body.style.background =
      "linear-gradient(120deg, #35506b, #a77c5a)";
  });
  await page.locator(".gx-pet-body").waitFor();
  return page;
};
const zones = (page) =>
  page.evaluate(
    () => window.qa.pet.filter(([name]) => name === "pet_zones").at(-1)[1],
  );
const pet = (page) => page.locator(".gx-pet-body");
const chat = (page) => page.getByRole("dialog", { name: "Чат с Nyx" });

async function talk() {
  const page = await enter("dark");
  await page.waitForFunction(() =>
    window.qa.pet?.some(
      ([name, input]) => name === "pet_zones" && input.list.length === 1,
    ),
  );
  const [box] = (await zones(page)).list;
  assert.ok(box[2] < 140 && box[3] < 140);
  await pet(page).click();
  await chat(page).waitFor();
  await page.waitForFunction(() => {
    const last = window.qa.pet.filter(([name]) => name === "pet_zones").at(-1);
    return last[1].list.length === 2;
  });
  assert.deepEqual(
    await page.evaluate(
      () => window.qa.pet.filter(([name]) => name === "pet_typing").at(-1)[1],
    ),
    { typing: true },
  );
  await shot(page, "hello");
  const field = page.getByRole("textbox", { name: "Сообщение" });
  await field.fill("Что у меня на экране?");
  await field.press("Enter");
  await page.getByRole("heading", { name: "Что показать?" }).waitFor();
  await page.locator('.gx-shot [data-state="ready"]').nth(1).waitFor();
  await shot(page, "sources");
  await page.getByRole("button", { name: "Отчёт.docx" }).click();
  await page.getByRole("heading", { name: "Проверьте снимок" }).waitFor();
  assert.equal(await page.evaluate(() => window.qa.turns.length), 0);
  const frame = await page.locator(".gx-shot-frame").boundingBox();
  await page.mouse.move(frame.x + 60, frame.y + 50);
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2, {
    steps: 5,
  });
  await page.mouse.up();
  await shot(page, "crop");
  await button(page, "Отправить").last().click();
  await page.waitForFunction(() => window.qa.turns.length === 1);
  const turn = await page.evaluate(() => window.qa.turns[0]);
  assert.equal(turn.files[0].mime_type, "image/jpeg");
  assert.equal(turn.files[0].name, "Отчёт.docx.jpg");
  assert.ok(turn.files[0].size < 700_000);
  await page.locator(".gx-pet-dots").waitFor();
  await shot(page, "thinking");
  await page.evaluate(() => {
    window.qa.emit({ status: "conversation", conversationId: 77 });
    window.qa.emit({ token: "Вижу **отчёт** и две таблицы." });
    window.qa.emit({ status: "done", conversationId: 77 });
  });
  await page.locator(".gx-pet-reply strong", { hasText: "отчёт" }).waitFor();
  await page.waitForFunction(() =>
    [...document.querySelectorAll("button")].some(
      (item) =>
        item.getAttribute("aria-label") === "Открыть в Genyxo" &&
        !item.disabled,
    ),
  );
  await shot(page, "answer");
}

async function move() {
  const page = await enter("light");
  await page.locator('[style*="translate3d"]').waitFor();
  const before = await pet(page).boundingBox();
  await page.mouse.move(before.x + 60, before.y + 60);
  await page.mouse.down();
  await page.mouse.move(500, 400, { steps: 12 });
  await page.waitForFunction(() => {
    const last = window.qa.pet.filter(([name]) => name === "pet_zones").at(-1);
    return last[1].holding;
  });
  await page.waitForFunction(
    () =>
      document.querySelector(".gx-pet-body").getBoundingClientRect().left < 600,
  );
  await page.mouse.up();
  await page.waitForFunction(() => {
    const { x } = JSON.parse(localStorage.getItem("genyxo.pet") ?? "{}");
    return x >= 0 && x < 0.7;
  });
  await page.evaluate(() =>
    new BroadcastChannel("genyxo:pet").postMessage({
      kind: "notice",
      notice: {
        id: 4,
        title: "Scheduled task finished: Отчёт",
        name: "Отчёт",
        message: "Сводка за неделю готова",
        createdAt: "",
        kind: "scheduled",
        failed: false,
      },
    }),
  );
  await page.getByText("Сводка за неделю готова").waitFor();
  await shot(page, "reminder");
  await button(page, "Через 10 минут").click();
  await page
    .getByText("Сводка за неделю готова")
    .waitFor({ state: "detached" });
  await pet(page).click({ button: "right" });
  await shot(page, "menu");
  await page.waitForFunction(() => window.qa.heard["desktop:pet-away"]);
  await page.evaluate(() => window.qa.petAway());
  await page.getByRole("menu").waitFor({ state: "detached" });
  await pet(page).click({ button: "right" });
  await page.getByRole("menu").waitFor();
  assert.equal(
    await page
      .getByRole("menu")
      .locator("hr")
      .evaluate((line) => getComputedStyle(line).borderTopWidth),
    "0px",
  );
  await page.getByRole("menuitem", { name: "Настройки питомца" }).click();
  await page.waitForFunction(() =>
    window.qa.pet.some(([name]) => name === "pet_home"),
  );
  assert.equal(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("genyxo.desktop.handoff.v1")).settings,
    ),
    "pets",
  );
}

const answer = (page, text) =>
  page.evaluate((words) => {
    window.qa.emit({ status: "conversation", conversationId: 78 });
    window.qa.emit({ token: words });
    window.qa.emit({ status: "done", conversationId: 78 });
  }, text);
const block = (action) =>
  "\n\n```genyxo-hand\n" + JSON.stringify(action) + "\n```";
const turns = (page, count) =>
  page.waitForFunction((want) => window.qa.turns.length === want, count);

async function control() {
  const page = await enter("dark");
  await pet(page).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Сделать за меня" }).click();
  const field = page.getByRole("textbox", { name: "Сообщение" });
  await page.waitForFunction(
    () => document.querySelector(".gx-pet-mode")?.value === "do",
  );
  await shot(page, "hands-composer");
  await field.fill("Найди билеты и отправь");
  await field.press("Enter");
  await turns(page, 1);
  const first = await page.evaluate(() => window.qa.turns[0]);
  assert.equal(first.message, "Найди билеты и отправь");
  assert.deepEqual(
    first.files.map(({ name }) => name),
    ["genyxo-code.txt", "genyxo-code-results.txt", "screen.jpg"],
  );
  await page.locator(".gx-hands-edge").waitFor();
  await page.locator(".gx-pet-say", { hasText: "Думаю" }).waitFor();
  await page.evaluate(() =>
    new MutationObserver(() => {
      window.qa.pressed ||= Boolean(
        document.querySelector(".gx-hands-ring[data-press]"),
      );
      window.qa.noted ||= document.body.textContent.includes("Открываю поиск");
    }).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    }),
  );
  await answer(
    page,
    "Ищу билеты." +
      block({ tool: "click", item: 1, note: "Открываю поиск" }) +
      block({ tool: "type", text: "Львов", note: "Пишу город" }),
  );
  await page.waitForFunction(() => window.qa.pressed);
  await page.waitForFunction(() => window.qa.noted);
  await shot(page, "hands-click");
  await turns(page, 2);
  const second = await page.evaluate(() => window.qa.turns[1]);
  assert.equal(second.message, "Continue.");
  assert.deepEqual(
    second.files.map(({ name }) => name),
    ["genyxo-code-results.txt"],
  );
  const acted = (all) => all.filter(([kind]) => kind === "act");
  const done = acted(await page.evaluate(() => window.qa.hands));
  assert.deepEqual(
    done.map(([, input]) => input.action.tool),
    ["click", "type"],
  );
  assert.equal(done[0][1].action.x, 250);
  await answer(
    page,
    "Отправляю." +
      block({ tool: "click", item: 9, note: "Отправить заявку", risk: true }),
  );
  await page.getByRole("alertdialog").waitFor();
  await shot(page, "hands-ask");
  assert.equal(acted(await page.evaluate(() => window.qa.hands)).length, 2);
  await button(page, "Разрешить").click();
  await turns(page, 3);
  const last = acted(await page.evaluate(() => window.qa.hands)).at(-1);
  assert.equal(last[1].approved, true);
  await page.evaluate(() => window.qa.tell("desktop:hands-taken", null));
  await page.getByText("Компьютер снова у вас").waitFor();
  await page.locator(".gx-hands-edge").waitFor({ state: "detached" });
  await shot(page, "hands-paused");
  await page.evaluate(() =>
    window.qa.emit({ status: "stopped", conversationId: 78 }),
  );
  await button(page, "Продолжить").click();
  await turns(page, 4);
  await answer(page, "Готово, заявка отправлена.");
  await page.getByText("Готово, заявка отправлена.").first().waitFor();
  await shot(page, "hands-done");
  await page.getByText("Шаги: 3").click();
  await page.locator(".gx-pet-log li").nth(2).waitFor();
  await button(page, "Сохранить задачу").click();
  await button(page, "Убрать из сохранённых").waitFor();
  await shot(page, "hands-log");
  assert.equal(await page.locator(".gx-hands").count(), 0);
}

async function voice() {
  const page = await enter("light");
  await pet(page).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Поговорить" }).click();
  const card = page.getByRole("dialog", { name: "Голосовой чат" });
  await card.waitFor();
  await page.locator(".gx-pet-waves i").first().waitFor({ state: "attached" });
  await page.waitForTimeout(500);
  await shot(page, "voice");
  await card.getByRole("button", { name: "Выключить микрофон" }).click();
  await card.getByText("Микрофон выключен").waitFor();
  await card.getByLabel("Что делает питомец").selectOption("do");
  await card.getByText("Скажите, что сделать на компьютере.").waitFor();
  await card.getByRole("button", { name: "Завершить" }).click();
  await card.waitFor({ state: "detached" });
}

async function show() {
  const page = await enter("light");
  await pet(page).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Показать, как" }).click();
  const field = page.getByRole("textbox", { name: "Сообщение" });
  await page.waitForFunction(
    () => document.querySelector(".gx-pet-mode")?.value === "show",
  );
  await field.fill("Как поменять шрифт?");
  await field.press("Enter");
  await turns(page, 1);
  await answer(
    page,
    block({ tool: "show", item: 4, note: "Откройте меню «Шрифт»" }),
  );
  await page.locator(".is-show").waitFor();
  await page.locator(".gx-hands-ring[data-wait]").waitFor();
  await page.waitForTimeout(400);
  await shot(page, "show");
  await page.evaluate(() => {
    window.qa.userClicks = true;
  });
  await turns(page, 2);
  await answer(page, block({ tool: "show", note: "Нажмите Ctrl+S" }));
  await page.getByText("Нажмите Ctrl+S").waitFor();
  await button(page, "Дальше").click();
  await turns(page, 3);
  await answer(page, "Готово, шрифт изменён.");
  await page.getByText("Готово, шрифт изменён.").first().waitFor();
  const hands = await page.evaluate(() => window.qa.hands);
  assert.equal(hands.find(([kind]) => kind === "begin")[1].guide, true);
  assert.ok(!hands.some(([kind]) => kind === "act"));
}

async function plan() {
  const page = await enter("dark");
  await page.evaluate(() =>
    localStorage.setItem(
      "genyxo.desktop.pet-tasks.v1",
      JSON.stringify([
        {
          id: "a",
          name: "Собрать недельный отчёт",
          message: "Собери отчёт",
          mode: "do",
          plan: ["Открыть таблицу"],
        },
      ]),
    ),
  );
  await pet(page).click({ button: "right" });
  await page
    .getByRole("menuitem", { name: "Собрать недельный отчёт" })
    .waitFor();
  await shot(page, "saved-menu");
  await page.getByRole("menuitem", { name: "Сделать за меня" }).click();
  await page
    .locator(".gx-pet-saved button", { hasText: "Собрать недельный отчёт" })
    .waitFor();
  await shot(page, "saved-list");
  const field = page.getByRole("textbox", { name: "Сообщение" });
  await field.fill("Сравни цены в трёх магазинах");
  await field.press("Enter");
  await turns(page, 1);
  await answer(
    page,
    block({
      tool: "plan",
      steps: [
        "Открыть три магазина",
        "Найти в каждом одну и ту же модель",
        "Записать цены в таблицу",
      ],
    }),
  );
  const card = page.getByRole("alertdialog", { name: "План" });
  await card.waitFor();
  await card.getByText("≈ 4 запроса").waitFor();
  await page.waitForTimeout(400);
  await shot(page, "plan");
  await button(card, "Изменить").click();
  await card.getByRole("textbox").fill("Открыть два магазина\nСравнить цены");
  await shot(page, "plan-edit");
  await button(card, "Начать").click();
  await turns(page, 2);
  const report = await page.evaluate(() => {
    const { data } = window.qa.turns[1].files[0];
    return new TextDecoder().decode(
      Uint8Array.from(atob(data), (char) => char.charCodeAt(0)),
    );
  });
  assert.match(report, /2\. Сравнить цены/);
  await page.locator(".gx-hands button").click();
  await pet(page).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Собрать недельный отчёт" }).click();
  await turns(page, 3);
  assert.equal(
    await page.evaluate(() => window.qa.turns[2].message),
    "Собери отчёт",
  );
}

async function hold() {
  const page = await enter("dark");
  await page.waitForFunction(() => window.qa.heard["desktop:pet-talk"]);
  await page.evaluate(() => window.qa.tell("desktop:pet-talk", "start"));
  await page.getByText("Слушаю").waitFor();
  await page.locator(".gx-pet-waves i").first().waitFor({ state: "attached" });
  await page.waitForTimeout(2_600);
  await shot(page, "hold");
  await page.evaluate(() => window.qa.tell("desktop:pet-talk", "finish"));
  await turns(page, 1);
  await page.locator(".gx-pet-say", { hasText: "Думаю" }).waitFor();
  await answer(page, "Сегодня суббота.");
  await page.getByText("Сегодня суббота.").first().waitFor();
  await page.waitForTimeout(300);
  await shot(page, "hold-answer");
}

async function schedule() {
  const page = await enter("light");
  const save = (next) =>
    page.evaluate((at) => {
      window.qa.calm = 0;
      localStorage.setItem(
        "genyxo.desktop.pet-tasks.v1",
        JSON.stringify([
          {
            id: "a",
            name: "Собрать недельный отчёт",
            message: "Собери отчёт",
            mode: "do",
            plan: [],
            when: { repeat: "daily", time: "09:00", date: "2026-12-01" },
            next: Date.now() + at,
          },
        ]),
      );
      window.dispatchEvent(new StorageEvent("storage"));
    }, next);
  const next = () =>
    page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("genyxo.desktop.pet-tasks.v1"))[0]
          .next - Date.now(),
    );
  await save(-3_600_000);
  await page.getByText("компьютер был занят или выключен").waitFor();
  await shot(page, "schedule-late");
  await button(page, "Пропустить в этот раз").click();
  assert.ok((await next()) > 0);
  await save(40_000);
  await page.getByText(/Начну в/).waitFor();
  await page.waitForTimeout(400);
  await shot(page, "schedule-soon");
  await save(-1_000);
  await page.getByText("Начну, как только вы отпустите").waitFor();
  assert.equal(await page.evaluate(() => window.qa.turns.length), 0);
  await page.evaluate(() => {
    window.qa.calm = 60;
  });
  await page.waitForFunction(() => window.qa.turns.length === 1, null, {
    timeout: 12_000,
  });
  assert.equal(
    await page.evaluate(() => window.qa.turns[0].message),
    "Собери отчёт",
  );
  assert.ok((await next()) > 0);
}

async function teach() {
  const page = await enter("dark");
  await page.locator(".gx-pet-body").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Научить показом" }).click();
  await page.getByText("Пароли и данные карт не записываются").waitFor();
  await page.waitForTimeout(300);
  await shot(page, "teach-intro");
  await page.evaluate(() => {
    window.qa.notes = [
      { what: "app", name: "EXCEL.EXE" },
      {
        what: "click",
        kind: "button",
        name: "Экспорт",
        right: false,
        double: false,
      },
      { what: "fill", name: "Город", value: "Львов", private: false },
      { what: "fill", name: "Пароль", value: "", private: true },
      { what: "press", keys: "Enter" },
    ];
  });
  await button(page, "Начать запись").click();
  await page.getByText("5 · Нажать Enter").waitFor();
  await page.waitForTimeout(300);
  await shot(page, "teach-recording");
  await page.evaluate(() => {
    window.qa.blind = true;
  });
  await page.getByText("Это окно не записывается").waitFor();
  await button(page, "Готово").click();
  const steps = page.getByRole("textbox", { name: "Шаги, по одному в строке" });
  await steps.waitFor();
  assert.deepEqual((await steps.inputValue()).split("\n"), [
    "Открыть Excel",
    "Нажать «Экспорт»",
    "Написать «Львов» в «Город»",
    "Подождать, пока я сам заполню «Пароль»",
    "Нажать Enter",
  ]);
  assert.ok(await button(page, "Сохранить").isDisabled());
  await page
    .getByRole("textbox", { name: "Название задачи" })
    .fill("Отчёт за неделю");
  await page.waitForTimeout(300);
  await shot(page, "teach-steps");
  await button(page, "Проверить").click();
  await page.waitForFunction(() => window.qa.turns.length === 1);
  const [turn] = await page.evaluate(() => window.qa.turns);
  assert.equal(turn.message, "Отчёт за неделю");
  const kept = await page.evaluate(
    () => JSON.parse(localStorage.getItem("genyxo.desktop.pet-tasks.v1"))[0],
  );
  assert.equal(kept.taught, true);
  assert.equal(kept.plan.length, 5);
}

const only = process.argv[3];
const scenes = {
  talk,
  move,
  control,
  show,
  plan,
  schedule,
  teach,
  ...(safari ? {} : { voice, hold }),
};
await Promise.all(
  only ? [scenes[only]()] : Object.values(scenes).map((scene) => scene()),
);
assert.deepEqual(problems, []);
await finish();
