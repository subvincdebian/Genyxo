import assert from "node:assert/strict";
import {
  button,
  finish,
  open,
  problems,
  safari,
  shot,
} from "./browser-kit.mjs";

const tab = (page, name) => page.getByRole("tab", { name, exact: true });
const saved = (page, name) =>
  page.evaluate(
    (operation) =>
      window.qa.calls.filter(([id]) => id === operation).at(-1)?.[1],
    name,
  );
const color = (page, name) =>
  page.evaluate(
    (key) => getComputedStyle(document.documentElement).getPropertyValue(key),
    name,
  );
const start = async (page) => {
  await page.keyboard.press("Control+Comma");
  await page.getByRole("heading", { name: "Общие", level: 1 }).waitFor();
};

async function look(page) {
  await start(page);
  await shot(page, "general");
  await tab(page, "Внешний вид").click();
  await page.getByRole("radio", { name: "Dracula" }).click();
  await page.waitForFunction(
    () => !document.documentElement.hasAttribute("data-shift"),
  );
  const accent = await color(page, "--accent");
  await shot(page, "appearance");
  await page.getByRole("radio", { name: "Светлая" }).click();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "light",
  );
  await page.waitForFunction(
    () => !document.documentElement.hasAttribute("data-shift"),
  );
  assert.notEqual(await color(page, "--accent"), "");
  await shot(page, "appearance-light");
  await page.getByRole("radio", { name: "Тёмная" }).click();
  await page.waitForFunction(
    () => !document.documentElement.hasAttribute("data-shift"),
  );
  assert.equal(await color(page, "--accent"), accent);
  await page.getByRole("slider", { name: "Размер кода" }).fill("16");
  await page.getByRole("radio", { name: "Знаками + и −" }).click();
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.diff),
    "markers",
  );
  await button(page, "Вставить тему").click();
  await page.getByRole("textbox", { name: "Текст темы" }).fill("nope");
  await button(page, "Применить").click();
  await page.getByRole("alert").waitFor();
  await shot(page, "paste-theme");
  await button(page, "Отмена").click();
  await page
    .locator(".gx-dialog:not(.is-settings)")
    .waitFor({ state: "detached" });
}

async function find(page) {
  const search = page.getByRole("combobox", { name: "Поиск в настройках" });
  await search.fill("скриншот");
  await page.getByRole("option", { name: /Снимки экрана/ }).waitFor();
  await shot(page, "search");
  await search.press("Enter");
  await page.locator('[data-setting="pet-screen"][data-found]').waitFor();
  assert.equal(
    await page
      .getByRole("switch", { name: /^Предлагать снимок/ })
      .getAttribute("aria-checked"),
    "true",
  );
  const places = page.getByLabel("Где может работать");
  await places.selectOption("chosen");
  await page.getByText("Программы пока не выбраны").waitFor();
  await button(page, "Добавить программу").click();
  await page.getByRole("menuitem", { name: "Excel" }).click();
  await button(page, "Убрать Excel").waitFor();
  assert.deepEqual(await page.evaluate(() => window.qa.handsOnly), [
    "excel.exe",
  ]);
  await places.scrollIntoViewIfNeeded();
  await shot(page, "pets");
  await places.selectOption("all");
  await page.evaluate(() => {
    localStorage.setItem(
      "genyxo.desktop.pet-tasks.v1",
      JSON.stringify([
        {
          id: "a",
          name: "Собрать недельный отчёт",
          message: "Собери отчёт",
          mode: "do",
          plan: [],
        },
      ]),
    );
    window.dispatchEvent(new StorageEvent("storage"));
  });
  await button(page, "Расписание: Собрать недельный отчёт").click();
  await page.getByRole("heading", { name: "Когда запускать" }).waitFor();
  await shot(page, "pet-schedule");
  await button(page, "Сохранить").click();
  await page.getByText("Каждый день в 09:00").waitFor();
  await shot(page, "pet-tasks");
  assert.equal(await page.evaluate(() => window.qa.handsOnly), null);
  await page.getByRole("radio", { name: /Orbit/ }).click();
  await page.waitForFunction(() =>
    window.qa.pet?.some(([name, input]) => name === "pet_show" && input.shown),
  );
  await page.getByRole("switch", { name: "Показывать питомца" }).click();
  await page.waitForFunction(
    () =>
      window.qa.pet.at(-1)[0] === "pet_show" && !window.qa.pet.at(-1)[1].shown,
  );
}

async function keys(page) {
  await tab(page, "Клавиши").click();
  await shot(page, "keyboard");
  const record = page.getByRole("button", { name: /^Новый чат: .+Изменить$/ });
  await record.click();
  await page.keyboard.press("Control+Comma");
  await page.getByText(/Уже занято: Настройки/).waitFor();
  await shot(page, "keyboard-busy");
  await page.keyboard.press("Escape");
  await page.getByRole("heading", { name: "Клавиши", level: 1 }).waitFor();
  await record.click();
  await page.keyboard.press("Alt+Shift+KeyJ");
  await page
    .getByRole("button", { name: /^Новый чат: Alt\+Shift\+J/ })
    .waitFor();
  await page.waitForFunction(() =>
    window.qa.calls.some(
      ([id, input]) =>
        id === "interactions-save" && input.shortcuts?.new?.binding,
    ),
  );
}

async function sound(page) {
  await tab(page, "Уведомления").click();
  await page.getByRole("switch", { name: "Ответы: Windows" }).click();
  await shot(page, "notifications");
  await page.waitForFunction(() =>
    window.qa.calls.some(
      ([id, input]) => id === "interactions-save" && input.notifications,
    ),
  );
  await tab(page, "Голос и звук").click();
  if (safari) return shot(page, "voice");
  await button(page, "Проверить").first().click();
  await button(page, "Остановить").first().waitFor();
  await shot(page, "voice");
  await button(page, "Остановить").first().click();
}

async function account(page) {
  await tab(page, "Профиль").click();
  await shot(page, "account");
  await page
    .locator('input[type="file"]')
    .last()
    .setInputFiles({
      name: "me.svg.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        "base64",
      ),
    });
  await page.getByRole("heading", { name: "Ваше фото" }).waitFor();
  await shot(page, "photo");
  await button(page, "Сохранить").last().click();
  await page.locator(".gx-face img").waitFor();
  await button(page, "Изменить имя").click();
  await page.getByLabel("Имя", { exact: true }).fill("Ada Lovelace");
  await button(page, "Сохранить").click();
  await page.locator(".gx-account-name", { hasText: "Ada Lovelace" }).waitFor();
  assert.deepEqual(await saved(page, "name-save"), { name: "Ada Lovelace" });
  assert.match((await saved(page, "avatar-save")).avatar, /^data:image\/jpeg/);
  await tab(page, "Безопасность").click();
  await button(page, "Показать ещё").click();
  await page.getByText("10.0.0.9").waitFor();
  await page.getByText("10.0.0.1", { exact: true }).click({ button: "right" });
  await shot(page, "security-menu");
  await page.getByRole("menuitem", { name: "Переименовать" }).click();
  await page.getByRole("textbox", { name: "Имя устройства" }).fill("Дом");
  await button(page, "Сохранить").last().click();
  await page.getByText("Дом", { exact: true }).waitFor();
  await page.getByText("Дом", { exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Завершить" }).click();
  await shot(page, "security");
  await page
    .locator(".is-small")
    .getByRole("button", { name: "Завершить" })
    .click();
  await page.waitForFunction(() => window.qa.sessions.length === 1);
  await page.locator(".is-small").waitFor({ state: "detached" });
  await tab(page, "Баланс и покупки").click();
  await page.getByText("100 credits").first().waitFor();
  await shot(page, "billing");
  await tab(page, "Приглашения").click();
  await page.getByRole("textbox", { name: "Ссылка-приглашение" }).waitFor();
  await shot(page, "referrals");
  for (const name of [
    "Персонализация",
    "Архив чатов",
    "Использование",
    "О приложении",
  ]) {
    await tab(page, name).click();
    await page.getByRole("heading", { name, level: 1 }).waitFor();
    await shot(page, name);
  }
}

const back = (page, name) =>
  page.locator(".gx-settings-main nav").getByRole("button", { name }).click();
const panel = (page, name) =>
  page
    .locator("#gx-settings-panel")
    .getByRole("button", { name, exact: true })
    .first();
const heading = (page, name) =>
  page.getByRole("heading", { name, level: 1 }).waitFor();
async function enter(page, row, action = "Управлять") {
  await button(page, `${row}: ${action}`).click();
  await heading(page, row);
}

async function data(page) {
  await tab(page, "Данные").click();
  await shot(page, "data");
  await enter(page, "Общие чаты");
  await shot(page, "shared");
  await page.getByText("План запуска").last().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Закрыть ссылку" }).click();
  await page.waitForFunction(() =>
    window.qa.calls.some(
      ([id, input]) =>
        id === "conversations-share" && input.action === "delete",
    ),
  );
  await back(page, "Данные");
  await enter(page, "Файлы");
  await page.getByText("обложка.png").waitFor();
  await shot(page, "files");
  await page.getByText("parser.ts").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Удалить" }).click();
  await page
    .locator(".is-small")
    .getByRole("button", { name: "Удалить" })
    .click();
  await page.waitForFunction(() => window.qa.files.length === 2);
  await back(page, "Данные");
  await enter(page, "Оценки");
  await page.getByText("Начните с логотипа").waitFor();
  await shot(page, "ratings");
  await back(page, "Данные");
  await enter(page, "Сохранить мои данные", "Выбрать");
  await shot(page, "export");
  await button(page, "Сохранить в файл").click();
  const code = page.getByRole("textbox", {
    name: "Введите код из 6 цифр из письма",
  });
  await shot(page, "owner-code");
  await code.fill("654321");
  await button(page, "Подтвердить").click();
  await page.getByRole("alert").waitFor();
  await code.fill("123456");
  const file = page.waitForEvent("download");
  await button(page, "Подтвердить").click();
  assert.match((await file).suggestedFilename(), /^genyxo-.+\.json$/);
  await back(page, "Данные");
  await enter(page, "Где хранятся данные", "Прочитать");
  await shot(page, "about-data");
  await back(page, "Данные");
  await enter(page, "Удалить аккаунт", "Открыть");
  await shot(page, "delete");
  await button(page, "Удалить аккаунт").click();
  const email = page.getByRole("textbox", { name: "Введите почту аккаунта" });
  await email.fill("other@example.test");
  await button(page, "Удалить").click();
  await page.getByRole("alert").waitFor();
  await email.fill("qa@example.test");
  await button(page, "Удалить").click();
  await button(page, "Оставить аккаунт").waitFor();
  await shot(page, "delete-pending");
  await button(page, "Оставить аккаунт").click();
  await page.waitForFunction(() => !window.qa.leaving);
}

async function ownKeys(page) {
  await tab(page, "API-ключи").click();
  await button(page, "OpenAI: Добавить ключ").click();
  const field = page.getByLabel("API-ключ", { exact: true });
  assert.equal(await field.getAttribute("type"), "password");
  await field.fill("test-wrong-key");
  await button(page, "Проверить и сохранить").click();
  await page.getByText("Провайдер не принял ваш API-ключ").waitFor();
  await shot(page, "own-key-rejected");
  await field.fill("test-key-value-1234");
  await button(page, "Проверить и сохранить").click();
  await page.getByText("Ключ …1234 · моделей: 2").waitFor();
  await field.waitFor({ state: "detached" });
  assert.ok(!(await page.content()).includes("test-key-value-1234"));
  await shot(page, "own-keys");
  await button(page, "Другой сервис: Добавить ключ").click();
  const address = page.getByLabel("Адрес API");
  await address.fill("https://192.168.0.1/v1");
  await field.fill("test-service-key");
  await button(page, "Проверить и сохранить").click();
  await page.getByText("Этот адрес не подходит").waitFor();
  await shot(page, "own-service-refused");
  await address.fill("https://api.deepseek.com/v1");
  await button(page, "Проверить и сохранить").click();
  await button(page, "api.deepseek.com: Заменить").waitFor();
  await button(page, "Другой сервис: Добавить ключ").waitFor();
  await field.waitFor({ state: "detached" });
  await shot(page, "own-service");
  await button(page, "OpenAI: Убрать").click();
  await button(page, "Убрать").click();
  await page.getByText("Ключ …1234").waitFor({ state: "detached" });
}

async function work(page) {
  await ownKeys(page);
  await tab(page, "Возможности").click();
  await page.getByRole("switch", { name: "Картинки и видео" }).click();
  await page.waitForFunction(() => window.qa.preferences.tools.media === false);
  await shot(page, "capabilities");
  await enter(page, "Сайты для агента");
  await panel(page, "Добавить").click();
  const site = page.getByRole("textbox", { name: "Адрес сайта" });
  await site.fill("не сайт");
  await page
    .locator(".is-small")
    .getByRole("button", { name: "Закрыть" })
    .last()
    .click();
  await page.getByRole("alert").waitFor();
  await site.fill("https://www.wikipedia.org/wiki");
  await page
    .locator(".is-small")
    .getByRole("button", { name: "Закрыть" })
    .last()
    .click();
  await page.waitForFunction(() =>
    window.qa.preferences.sites.list.some(
      ({ host, allow }) => host === "wikipedia.org" && !allow,
    ),
  );
  await page.getByText("wikipedia.org").waitFor();
  await shot(page, "sites");
  await tab(page, "Код").click();
  await shot(page, "code");
  await enter(page, "Папки и права");
  await shot(page, "folders");
  await back(page, "Код");
  await enter(page, "Отдельные копии");
  await page.getByText("feature/cart").waitFor();
  await shot(page, "copies");
  await tab(page, "Баланс времени").click();
  await panel(page, "Добавить").click();
  assert.equal(await page.locator(".gx-span").count(), 2);
  await shot(page, "wellbeing");
  await tab(page, "Windows").click();
  await page.getByRole("switch", { name: "Значок возле часов" }).click();
  await page.waitForFunction(() => window.qa.desktop.tray);
  await page.getByRole("switch", { name: "Скрывать личные данные" }).click();
  await shot(page, "desktop");
  await enter(page, "Место на диске");
  await shot(page, "storage");
  await tab(page, "Профиль").click();
  await shot(page, "private");
  await tab(page, "Windows").click();
  await page.getByRole("switch", { name: "Скрывать личные данные" }).click();
  await tab(page, "Персонализация").click();
  await page.getByRole("radio", { name: /Учёба/ }).click();
  await page.waitForFunction(
    () => window.qa.preferences.customInstructions === "Объясняй по шагам",
  );
  await enter(page, "Факты");
  await panel(page, "Добавить").click();
  await page.getByRole("textbox", { name: "Факт" }).fill("Живёт у моря");
  await button(page, "Сохранить").click();
  await page.getByTitle("Живёт у моря", { exact: true }).waitFor();
  await page.locator(".is-small").waitFor({ state: "detached" });
  await shot(page, "facts");
  await tab(page, "Внешний вид").click();
  await button(page, "Сохранить текущую").click();
  await page.getByRole("textbox", { name: "Название темы" }).fill("Моя");
  await button(page, "Сохранить").click();
  await page.getByRole("radio", { name: "По расписанию" }).click();
  await page.waitForFunction(
    () => !document.documentElement.hasAttribute("data-shift"),
  );
  await page.getByLabel("Светлая с", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Моя", exact: true }).waitFor();
  await shot(page, "own-themes");
  await page
    .locator(".is-settings")
    .getByRole("button", { name: /^Закрыть/ })
    .first()
    .click();
  await page.locator(".is-settings").waitFor({ state: "detached" });
}

async function wide() {
  const page = await open("dark");
  page.shots = "dark-";
  for (const part of [look, find, keys, sound, account, data, work])
    await part(page);
}
async function card(scheme) {
  const page = await open(scheme);
  page.shots = `${scheme}-`;
  const trigger = page.getByRole("button", { name: /Аккаунт и настройки$/ });
  await trigger.locator("strong", { hasText: "QA Tester" }).waitFor();
  assert.match(
    await trigger.locator(".gx-credits").innerText(),
    /^[\d\s]+ кредит(а|ов)?$/u,
  );
  const inset = await trigger.evaluate((element) => {
    const own = element.getBoundingClientRect();
    const sidebar = element.closest(".gx-sidebar");
    const left = sidebar.getBoundingClientRect().left + sidebar.clientLeft;
    const right = left + sidebar.clientWidth;
    return [own.left - left, right - own.right].map(Math.round);
  });
  assert.equal(inset[0], inset[1]);
  assert.ok(inset[0] <= 10);
  await shot(page, "card");
  await trigger.click();
  await shot(page, "card-menu");
  await page.getByRole("menuitem", { name: "Выйти" }).click();
  await page.getByRole("heading", { name: "Выйти из аккаунта?" }).waitFor();
  await shot(page, "card-leave");
  await page.keyboard.press("Escape");
  await page.locator("dialog").waitFor({ state: "detached" });
  await trigger.click();
  await page.getByRole("menuitem", { name: "Баланс и покупки" }).click();
  await page
    .getByRole("heading", { level: 1, name: "Баланс и покупки" })
    .waitFor();
}
async function unknown() {
  const page = await open("dark", undefined, { noProfile: true });
  const name = page.locator(".gx-account-name");
  assert.equal(await name.innerText(), "Профиль не загрузился");
  await start(page);
  await tab(page, "Профиль").click();
  await page.getByText("Genyxo сам повторяет попытку").waitFor();
  await shot(page, "profile-failed");
  await page.evaluate(() => (window.qa.noProfile = false));
  await button(page, "Повторить").click();
  await page.getByText("Genyxo сам повторяет попытку").waitFor({
    state: "detached",
  });
  assert.equal(await name.innerText(), "QA Tester");
}
const wideParts = [];
async function narrow() {
  const page = await open("light", { width: 480, height: 640 });
  page.shots = "small-";
  await start(page);
  for (const name of [
    "Внешний вид",
    "Питомец",
    "Клавиши",
    "Голос и звук",
    "Баланс и покупки",
    "Windows",
    "Уведомления",
    "Возможности",
    "API-ключи",
    "Код",
    "Баланс времени",
    "Данные",
    "Использование",
    "Персонализация",
    "Безопасность",
  ]) {
    await tab(page, name).click();
    await shot(page, name);
    wideParts.push(
      ...(await page.evaluate((title) => {
        const panel = document.getElementById("gx-settings-panel");
        if (panel.scrollWidth <= panel.clientWidth) return [];
        const edge = panel.getBoundingClientRect().right;
        return [...panel.querySelectorAll("*")]
          .filter(
            (item) =>
              item.getBoundingClientRect().right > edge &&
              !item.closest(".gx-sample-code"),
          )
          .map((item) => `${title}: ${item.tagName}.${item.className}`)
          .slice(0, 6);
      }, name)),
    );
  }
}
const failed = (
  await Promise.allSettled([
    wide(),
    narrow(),
    unknown(),
    card("dark"),
    card("light"),
  ])
).flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
for (const error of failed) console.error(error.message ?? error);
assert.deepEqual(wideParts, []);
assert.equal(failed.length, 0);
assert.deepEqual(
  problems.filter((text) => !/Failed to load resource/.test(text)),
  [],
);
await finish();
