import assert from "node:assert/strict";
import { finish, open, problems, shot } from "./browser-kit.mjs";

const models = [
  ["google/gemini-4-neon", "Gemini 4 Neon", 60],
  ["google/gemini-3.8-flash", "Gemini 3.8 Flash", 0],
  ["anthropic/claude-opus-5.6", "Claude Opus 5.6", 75],
  ["anthropic/claude-haiku-5.5", "Claude Haiku 5.5", 5],
  ["openai/gpt-6.2-sol", "GPT-6.2 Sol", 40],
  ["groq/openai/gpt-oss-120b", "GPT-OSS 120B", 0],
  ["cf/meta/llama-4-scout-17b-16e-instruct", "Llama 4 Scout", 0],
  ["cf/qwen/qwen2.5-coder-32b-instruct", "Qwen 2.5 Coder", 0],
  ["unknown/new-model", "New Model", 0],
];

async function picker(scheme) {
  const page = await open(scheme, undefined, {
    live: true,
    lang: "en",
    prepare: `window.qa.models = ${JSON.stringify(models.map(([id, label, creditCost]) => ({ id, label, creditCost, contextTokens: 100000 })))};`,
  });
  const trigger = page.locator(".gx-model-trigger").first();
  await trigger.waitFor();
  assert.match((await trigger.textContent()) ?? "", /Auto/);
  await trigger.click();
  const menu = page.locator(".gx-models:popover-open");
  const head = (name) => menu.getByRole("menuitem", { name });
  assert.equal(await menu.locator(".gx-family").count(), 6);
  assert.equal(await head("Claude").getAttribute("aria-expanded"), "false");
  await shot(page, `models-${scheme}`);

  await head("Claude").click();
  await menu.getByRole("menuitemradio", { name: /Claude Opus 5.6/ }).waitFor();
  await menu.getByRole("menuitemradio", { name: /Claude Haiku/ }).hover();
  await menu.getByRole("button", { name: "Add Claude Haiku 5.5 to favourites" }).click();
  assert.match((await menu.locator(".gx-family[data-open] .gx-model-row").first().textContent()) ?? "", /Haiku/);
  await shot(page, `models-open-${scheme}`);
  await head("OpenAI").click();
  assert.equal(await menu.locator(".gx-family[data-open]").count(), 1);
  await menu.getByRole("menuitemradio", { name: /GPT-6.2 Sol/ }).click();
  assert.match((await trigger.textContent()) ?? "", /GPT-6.2 Sol/);

  await trigger.click();
  assert.equal(await head("OpenAI").getAttribute("aria-expanded"), "true");
  await menu.getByRole("textbox", { name: "Find a model" }).fill("scout");
  assert.equal(await menu.locator(".gx-model-row").count(), 1);
  await page.keyboard.press("Enter");
  assert.match((await trigger.textContent()) ?? "", /Llama 4 Scout/);

  await trigger.click();
  await menu.getByRole("menuitemradio", { name: "Cheaper" }).click();
  assert.match((await trigger.textContent()) ?? "", /Auto/);
  await trigger.click();
  const credits = menu.getByRole("switch", { name: "Use credits" });
  assert.match((await menu.locator(".gx-auto-credits").textContent()) ?? "", /up to 5 credits/);
  await credits.click();
  assert.equal(await credits.getAttribute("aria-checked"), "true");
  await page.waitForFunction(() => window.qa.preferences.autoCredits === true);
  await shot(page, `models-credits-${scheme}`);
  await page.keyboard.press("Escape");
  await page.locator(".gx-composer textarea, textarea").first().fill("Hello");
  await page.keyboard.press("Enter");
  const sent = await page.waitForFunction(() => window.qa.turns?.at(-1));
  const request = await sent.jsonValue();
  assert.equal(request.routePreference, "economy");
  await page.context().close();
}

for (const scheme of ["dark", "light"]) await picker(scheme);
await finish(problems);
