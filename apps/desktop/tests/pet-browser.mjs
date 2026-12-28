import assert from "node:assert/strict";
import { button, finish, open, problems, shot } from "./browser-kit.mjs";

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

await Promise.all([talk(), move()]);
assert.deepEqual(problems, []);
await finish();
