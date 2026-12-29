import { expect, test, type Page } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

const still = async (page: Page) => {
  const film = page.locator(".gx-welcome-orb .gx-orb-film");
  const picture = () => film.evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL());
  const first = await picture();
  await page.waitForTimeout(400);
  return first === (await picture());
};

for (const motion of ["no-preference", "reduce"] as const)
  test(`without a GPU the orb plays the recorded frames, motion ${motion}`, async ({ page }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(HTMLCanvasElement.prototype, "transferControlToOffscreen");
      const { getContext } = HTMLCanvasElement.prototype;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: unknown) {
        return kind === "webgl" ? null : Reflect.apply(getContext, this, [kind, options]);
      } as typeof getContext;
    });
    await page.emulateMedia({ reducedMotion: motion });
    await authenticate(page);
    await mockApi(page);
    await page.goto("/chat");
    await expect(page.locator(".gx-welcome-orb .gx-orb")).toHaveClass(/is-film/);
    await page.waitForTimeout(1200);
    expect(await still(page)).toBe(motion === "reduce");
  });
