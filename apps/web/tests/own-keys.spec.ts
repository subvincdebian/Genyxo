import { expect, test } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

const model = "own/openai/large-1";
const keys = {
  items: [{ provider: "openai", hint: "1234", addedAt: "2026-12-27" }],
  models: [{ id: model, label: "Large 1", provider: "openai" }],
};
const none = { items: [], models: [] };

test("a key is checked, saved, shown only by its ending and removed", async ({ page }) => {
  let current: typeof keys | typeof none = none;
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (!path.startsWith("/chat/workspace/own-keys")) return false;
    const method = route.request().method();
    if (method === "POST") {
      const { apiKey } = route.request().postDataJSON() as { apiKey: string };
      if (apiKey.includes("wrong")) {
        await route.fulfill({
          status: 400,
          json: {
            message:
              "The provider did not accept your API key, or the key has no access to this model.",
          },
        });
        return true;
      }
      current = keys;
    }
    if (method === "DELETE") current = none;
    await route.fulfill({ json: current });
    return true;
  });
  await page.goto("/profile#keys");
  await page.getByRole("button", { name: "OpenAI: Add key" }).click();
  const field = page.getByLabel("API key", { exact: true });
  await expect(field).toHaveAttribute("type", "password");
  await field.fill("test-wrong-key");
  await page.getByRole("button", { name: "Check and save" }).click();
  await expect(page.locator("#own-key-problem")).toContainText("did not accept");
  await field.fill("test-key-value-1234");
  await page.getByRole("button", { name: "Check and save" }).click();
  await expect(page.getByText("Key …1234 · models: 1")).toBeVisible();
  await expect(field).toHaveCount(0);
  expect(await page.content()).not.toContain("test-key-value-1234");
  await page.screenshot({ path: test.info().outputPath("own-keys.png") });
  await page.getByRole("button", { name: "OpenAI: Remove" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByText("Key …1234")).toHaveCount(0);
});

test("another service is added by its address", async ({ page }) => {
  let sent: unknown;
  let current: object = none;
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (!path.startsWith("/chat/workspace/own-keys")) return false;
    if (route.request().method() === "POST") {
      expect(path).toBe("/chat/workspace/own-keys/custom-1");
      sent = route.request().postDataJSON();
      current = {
        items: [{ provider: "custom-1", hint: "-key", addedAt: "2026-12-27", name: "api.deepseek.com", address: "https://api.deepseek.com/v1" }],
        models: [{ id: "own/custom-1/chat", label: "Chat", provider: "custom-1" }],
      };
    }
    await route.fulfill({ json: current });
    return true;
  });
  await page.goto("/profile#keys");
  await page.getByRole("button", { name: "Another service: Add key" }).click();
  await page.getByLabel("API address").fill("https://api.deepseek.com/v1");
  await page.getByLabel("API key", { exact: true }).fill("test-service-key");
  await page.getByLabel("Models, separated by commas").fill("chat, coder");
  await page.screenshot({ path: test.info().outputPath("service-form.png") });
  await page.getByRole("button", { name: "Check and save" }).click();
  await expect(page.getByRole("button", { name: "api.deepseek.com: Replace" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Another service: Add key" })).toBeVisible();
  expect(sent).toEqual({
    apiKey: "test-service-key",
    address: "https://api.deepseek.com/v1",
    models: ["chat", "coder"],
  });
});

test("an own model is picked and sent, and its failure is explained", async ({ page }) => {
  let sent: { model?: string } = {};
  await authenticate(page);
  await page.addInitScript(() => localStorage.setItem("appLang", "de"));
  await mockApi(page, async (route, path) => {
    if (path === "/chat/workspace/own-keys") {
      await route.fulfill({ json: keys });
      return true;
    }
    if (path === "/chat/stream") {
      sent = route.request().postDataJSON() as { model?: string };
      await route.fulfill({
        contentType: "text/event-stream",
        body: `data: ${JSON.stringify({ error: "Your account at the provider is out of funds or quota. Top it up there and try again." })}\n\n`,
      });
      return true;
    }
    return false;
  });
  await page.goto("/chat");
  await expect(page.locator("#userInput")).toBeEnabled();
  await page.locator("#customModelSelect").click();
  const option = page.locator('.model-provider-options li[data-value]', { hasText: "Large 1" });
  await page.locator(".model-picker-search").fill("Large 1");
  await expect(option).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("picker.png") });
  await option.click();
  await expect(page.locator("#modelSelect")).toHaveValue(model);
  await page.locator("#userInput").fill("Hallo");
  await page.locator("#userInput").press("Enter");
  await expect(page.getByText("Guthaben oder Kontingent")).toBeVisible();
  expect(sent.model).toBe(model);
});
