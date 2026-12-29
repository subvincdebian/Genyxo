import { test, expect } from "@playwright/test";
import { mockApi } from "./fixtures";
import { CHAT_MODELS } from "../src/fsd/shared/lib/model-catalog";

import { CHAT_MODELS as accountModels } from "../src/fsd/entities/chat-model";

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
      const panel = page.locator('[data-preview][data-open="true"]');
      await button.click();
      await expect(panel).toBeVisible();
      const bounds = await panel.boundingBox();
      expect(bounds!.width).toBeGreaterThan(245);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
      for (const mode of ["image", "video", "chat"]) {
        await panel.locator('[data-mode="' + mode + '"]').click();
        await expect(panel.locator("[data-id]")).toHaveCount(
          (preview ? CHAT_MODELS : accountModels).filter((m) => m.mode === mode).length,
        );
      }
      await panel.locator('[data-id="auto"]').click();
      await expect(button.locator('[data-auto="true"]')).toBeVisible();
      if (!preview)
        await expect(page.locator("#modelSelect")).toHaveValue("auto");
      await button.click();
      await panel.locator('[data-provider="Google"]').click();
      await expect(panel.locator('[data-provider="Google"]')).toHaveAttribute(
        "aria-expanded",
        "false",
      );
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
  const menu=page.locator('[data-preview="false"][data-open="true"]');
  await expect(menu.getByRole("searchbox")).toBeFocused();
  await menu.getByRole("searchbox").fill("Hydrogen");
  await menu.getByRole("button",{name:/Favorite · Gemini 4 Hydrogen/}).click();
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
