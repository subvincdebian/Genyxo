import path from "node:path";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Exercise the real stylesheet with stable sidebar states, without racing the
// homepage's autoplay. The full-page axe audit stays in a11y-seo.spec.ts.
for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`workspace demo row labels remain readable during entry (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.route("http://workspace-demo.test/", route => route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><title>Workspace demo</title>
        <div class="gxd"><aside class="gxd-sidebar"><div class="gxd-recent">
          <button class="gxd-row"><span class="gxd-row-title">Launch plan for a coffee brand</span></button>
          <button class="gxd-row is-active is-busy"><span class="gxd-row-title">Email the launch recap</span><span class="gxd-spinner" aria-hidden="true"></span></button>
        </div></aside></div></html>`,
    }));
    await page.goto("http://workspace-demo.test/");
    await page.addStyleTag({ path: path.join(__dirname, "../src/fsd/shared/styles/home-workspace-demo.css") });
    const rows = page.locator(".gxd-row");
    await rows.first().hover();
    await expect(page.locator(".gxd-spinner")).toHaveCSS("animation-name", reducedMotion === "reduce" ? "none" : "gxd-spin");
    for (const fraction of [0, 0.5, 1]) {
      const states = await rows.evaluateAll((buttons, fraction) => buttons.map(button => {
        for (const animation of button.getAnimations()) {
          if (!(animation instanceof CSSAnimation) || !animation.effect) continue;
          const { delay = 0, duration = 0 } = animation.effect.getTiming();
          animation.pause();
          animation.currentTime = delay + Number(duration) * fraction;
        }
        const title = getComputedStyle(button.querySelector(".gxd-row-title")!);
        return { opacity: getComputedStyle(button).opacity, fill: title.webkitTextFillColor, color: title.color };
      }), fraction);
      for (const state of states) {
        expect(state.opacity).toBe("1");
        expect(state.fill).toBe(state.color);
      }
    }
    const audit = await new AxeBuilder({ page }).include(".gxd-recent").withRules(["color-contrast"]).analyze();
    expect(audit.violations).toEqual([]);
    expect(audit.passes.find(rule => rule.id === "color-contrast")?.nodes.length).toBeGreaterThanOrEqual(2);
  });
}
