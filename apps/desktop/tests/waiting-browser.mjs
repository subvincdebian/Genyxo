import assert from "node:assert/strict";
import { finish, open, problems, shot } from "./browser-kit.mjs";

const emit = (page, value) =>
  page.evaluate((item) => window.qa.emit(item), value);
const line = (page, text) =>
  page.locator(".gx-waiting-text", { hasText: text }).waitFor();

async function wait(page) {
  await page
    .locator(".gx-row", { hasText: "Идеи для сайта" })
    .getByRole("button")
    .first()
    .click();
  await page.locator(".gx-main textarea").fill("Какого цвета небо?");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.qa.turns.length === 1);
  await line(page, "Читаю сообщение");
  await emit(page, { status: "activity", step: "Generating response" });
  await page.locator(".gx-waiting > time").waitFor();
  await emit(page, {
    status: "activity",
    step: "Gemini 3.5 Flash did not answer, asking GPT-OSS 120B",
  });
  await line(page, "Gemini 3.5 Flash не отвечает, спрашиваю GPT-OSS 120B");
  await page.waitForTimeout(250);
  assert.equal(await page.getByText("did not answer").count(), 0);
  await shot(page, "waiting-handover");
  await emit(page, { status: "activity", step: "Generating response" });
  await emit(page, {
    status: "thought",
    text: "**Сравниваю варианты**\n\nДнём и ночью цвет разный.\n",
  });
  await page
    .locator(".gx-work-head .gx-waiting-text", {
      hasText: "Сравниваю варианты",
    })
    .waitFor();
  await page.waitForTimeout(250);
  await shot(page, "waiting-thought");
}

try {
  await Promise.all(
    ["dark", "light"].map(async (scheme) => {
      const page = await open(
        scheme,
        { width: 1280, height: 860 },
        { live: true },
      );
      page.shots = `${scheme}-`;
      try {
        await wait(page);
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
