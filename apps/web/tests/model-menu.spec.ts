import { test, expect } from "@playwright/test";
import { mockApi } from "./fixtures";
import { CHAT_MODELS } from "../src/fsd/entities/chat-model";

for (const preview of [false, true]) {
  test(
    "model picker in " + (preview ? "preview" : "chat"),
    async ({ page }) => {
      await mockApi(page);
      await page.setViewportSize({ width: 320, height: 740 });
      await page.goto(preview ? "/" : "/chat");
      if (preview) {
        await page.locator(".gx-workspace-frame").scrollIntoViewIfNeeded();
      }
      const button = page.locator(
        preview ? ".gxd-model-pill" : "#customModelSelect",
      );
      const panel = page.locator(preview ? '[data-preview][data-open="true"]' : ".model-picker-menu.show:not(.is-closing)");
      await button.click();
      await expect(panel).toBeVisible();
      const bounds = await panel.boundingBox();
      expect(bounds!.width).toBeGreaterThan(245);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
      for (const mode of ["image", "video", "chat"]) {
        await panel.locator('[data-mode="' + mode + '"]').click();
        await expect(panel.locator(preview ? "[data-id]" : "[data-value]")).toHaveCount(
          CHAT_MODELS.filter((m) => m.mode === mode).length,
        );
      }
      await panel.locator(preview ? '[data-id="auto"]' : ".model-auto-copy").click();
      await expect(button.locator(preview ? '[data-auto="true"]' : 'img[src="/images/auto-route.svg"]')).toBeVisible();
      if (!preview)
        await expect(page.locator("#modelSelect")).toHaveValue("auto");
      await button.click();
      const provider = panel.locator('[data-provider="Gemini"]');
      if ((await provider.getAttribute("aria-expanded")) !== "true") await provider.click();
      await expect(provider).toHaveAttribute("aria-expanded", "true");
      await provider.click();
      await expect(provider).toHaveAttribute("aria-expanded", "false");
      const input = panel.locator("input");
      await input.fill("hydrogen");
      await input.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(button).toContainText("Gemini 4 Hydrogen");
      await button.click();
      await page.keyboard.press("Escape");
      await expect(button).toHaveAttribute("aria-expanded", "false");
    },
  );
}

test("keyboard entry, pinning and model history",async ({page})=>{
  await mockApi(page);
  await page.goto("/chat");
  await expect(page.locator("#userInput")).toBeEnabled();
  const trigger=page.locator("#customModelSelect");
  await trigger.press("Enter");
  const menu=page.locator(".model-picker-menu.show:not(.is-closing)");
  await expect(menu.getByRole("searchbox")).toBeFocused();
  await menu.getByRole("searchbox").fill("Hydrogen");
  await menu.getByRole("button",{name:/Add Gemini 4 Hydrogen to favorites/}).click();
  await menu.getByRole("searchbox").clear();
  await expect(menu.locator('[data-provider="Favorites"]')).toBeVisible();
  await menu.getByRole("searchbox").fill("Flash-Lite");
  await menu.getByRole("searchbox").press("ArrowDown");
  await page.keyboard.press("Enter");
  await trigger.click();
  await expect(menu.locator('[data-provider="Recent"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});
