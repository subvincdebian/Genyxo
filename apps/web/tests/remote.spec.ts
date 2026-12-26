import { expect, test, type Page } from "@playwright/test";
import { authenticate, chatKey, mockApi } from "./fixtures";

const id = chatKey(5);
const ask = { id: "a1:0", tool: "run", label: "npm test", state: "waiting", asking: true, detail: "npm test" };

async function setup(page: Page, options: { denied?: boolean; offline?: boolean; status?: number } = {}) {
  const sent: Record<string, unknown>[] = [];
  const headers: (string | undefined)[] = [];
  let pairs = 0;
  const messages: object[] = [
    { id: "u1", role: "user", text: "Run the tests", steps: [] },
    { id: "a1", role: "assistant", text: "**Starting** <img src=x onerror=alert(1)>", steps: [ask] },
  ];
  let state = "waiting";
  await mockApi(page, async (route, path) => {
    if (!path.startsWith("/chat/remote/")) return false;
    const method = route.request().method();
    if (options.status) { await route.fulfill({ status: options.status, json: {} }); return true; }
    if (path.endsWith("/pair")) {
      pairs += 1;
      const { code } = route.request().postDataJSON();
      await route.fulfill(options.denied || code !== "once" ? { status: 403, json: {} } : { json: { token: "phone", title: "Site", until: 1 } });
    } else if (path.endsWith("/commands")) {
      const command = route.request().postDataJSON();
      sent.push(command);
      if (command.type === "message") messages.push({ id: "u2", role: "user", text: command.text, steps: [] });
      if (command.type === "approve") { messages[1] = { id: "a1", role: "assistant", text: "Starting", steps: [{ ...ask, state: "running", asking: false }] }; state = "running"; }
      await route.fulfill({ status: 202, json: {} });
    } else if (method === "DELETE") await route.fulfill({ json: {} });
    else {
      headers.push(route.request().headers()["x-genyxo-remote"]);
      await route.fulfill({ json: { title: "Site", until: 1, view: options.offline ? null : { state, folder: "site", mode: "ask", refused: null, messages } } });
    }
    return true;
  });
  return { sent, headers, pairs: () => pairs };
}

test.use({ viewport: { width: 390, height: 800 } });

test("a phone pairs once, decides a step, writes and disconnects", async ({ page }) => {
  await authenticate(page);
  const remote = await setup(page);
  await page.goto(`/remote/${id}#once`);
  await expect(page.getByRole("heading", { name: "Site" })).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  expect(remote.pairs()).toBe(1);
  expect(remote.headers.every((value) => value === "phone")).toBe(true);
  await expect(page.locator("main img")).toHaveCount(0);
  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page.getByRole("button", { name: "Allow" })).toHaveCount(0);
  expect(remote.sent[0]).toMatchObject({ type: "approve", step: "a1:0" });
  await page.getByRole("button", { name: "Stop" }).click();
  await expect.poll(() => remote.sent.at(-1)?.type).toBe("stop");
  await page.getByRole("textbox", { name: "Message" }).fill("Fix it too");
  const send = page.getByRole("button", { name: "Send" });
  const edge = await send.boundingBox();
  expect(edge && edge.x + edge.width).toBeLessThanOrEqual(390);
  await send.click();
  await expect(page.getByText("Fix it too")).toHaveCount(1);
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Site" })).toBeVisible();
  expect(remote.pairs()).toBe(1);
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByRole("heading", { name: "This connection has ended" })).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), `genyxo.remote.${id}`)).toBeNull();
});

test("a used code explains how to get a new one", async ({ page }) => {
  await authenticate(page);
  await setup(page, { denied: true });
  await page.goto(`/remote/${id}#old`);
  await expect(page.getByRole("heading", { name: "This connection has ended" })).toBeVisible();
});

test("signing in keeps the code and returns here", async ({ page }) => {
  await setup(page, { status: 401 });
  await page.goto(`/remote/${id}#once`);
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", `/sign-in?next=${encodeURIComponent(`/remote/${id}`)}`);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), `genyxo.remote-code.${id}`)).toBe("once");
});

test("an unreachable computer blocks writing", async ({ page }) => {
  await authenticate(page);
  await setup(page, { offline: true });
  await page.goto(`/remote/${id}#once`);
  await expect(page.getByText("Computer offline")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeDisabled();
});

for (const [lang, allow] of [["uk", "Дозволити"], ["es", "Permitir"], ["de", "Erlauben"], ["fr", "Autoriser"]] as const)
  test(`the phone page speaks ${lang}`, async ({ page }) => {
    await authenticate(page);
    await page.addInitScript((value) => localStorage.setItem("appLang", value), lang);
    await setup(page);
    await page.goto(`/remote/${id}#once`);
    await expect(page.getByRole("button", { name: allow })).toBeVisible();
  });
