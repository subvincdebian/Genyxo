import assert from "node:assert/strict";
import { finish, open, problems, shot } from "./browser-kit.mjs";

async function lists(scheme) {
  const page = await open(scheme, undefined, { live: true, lang: "en" });
  const calls = (name) =>
    page.evaluate(
      (operation) =>
        window.qa.calls
          .filter(([id]) => id === operation)
          .map(([, input]) => input),
      name,
    );
  const bar = page.locator(".gx-selection");
  const go = (name) =>
    page.locator(".gx-sidebar").getByRole("button", { name, exact: true }).first().click();

  await go("Projects");
  await page.locator(".gx-card").first().hover();
  await page.getByRole("checkbox", { name: "Select Альфа" }).click();
  await page.locator(".gx-card-main", { hasText: "Сайт" }).click();
  assert.match((await bar.textContent()) ?? "", /Selected: 2/);
  await shot(page, `lists-projects-${scheme}`);
  await bar.getByRole("button", { name: "Delete" }).click();
  const notice = page.locator(".gx-notice");
  await notice.getByText("Projects deleted: 2").waitFor();
  assert.equal((await calls("projects-delete")).length, 2);
  await notice.getByRole("button", { name: "Undo" }).click();
  await page.waitForFunction(() => window.qa.restored?.length === 2);
  assert.deepEqual(
    (await page.evaluate(() => window.qa.restored)).map(({ kind }) => kind),
    ["project", "project"],
  );

  await go("Scheduled");
  const row = page.locator(".gx-list > li", { hasText: "Дайджест" });
  await row.hover();
  await row.getByRole("checkbox").click();
  await shot(page, `lists-tasks-${scheme}`);
  await bar.getByRole("button", { name: "Pause" }).click();
  await bar.waitFor({ state: "detached" });
  assert.equal((await calls("scheduled-save")).at(-1).status, "paused");
  await row.getByRole("button", { name: /^Actions/ }).click();
  await page.getByRole("menuitem", { name: "Run history" }).click();
  const runs = page.getByRole("dialog", { name: "Run history" });
  assert.equal(await runs.locator(".gx-list > li").count(), 2);
  await shot(page, `lists-runs-${scheme}`);
  await page.context().close();
}

for (const scheme of ["dark", "light"]) await lists(scheme);
await finish(problems);
