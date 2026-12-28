import { test, expect } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

const pages = [
  "/",
  "/sign-in",
  "/chat",
  "/library",
  "/projects",
  "/plugins",
  "/scheduled",
  "/maps",
  "/agents",
  "/profile",
  "/notifications",
  "/support",
  "/dashboard",
  "/checkout",
  "/policies/faq",
  "/policies/privacy-policy",
  "/no-such-page",
];

const nonceOf = (policy = "") => /'nonce-([\w-]+)'/.exec(policy)?.[1];

for (const path of pages)
  test(`${path} runs under a policy without inline scripts`, async ({ page }) => {
    const blocked: string[] = [];
    page.on("console", (message) => {
      if (/Content Security Policy/i.test(message.text())) blocked.push(message.text());
    });
    await authenticate(page);
    await mockApi(page);
    const response = await page.goto(path);
    const policy = response?.headers()["content-security-policy"];
    expect(nonceOf(policy)).toBeTruthy();
    expect(/script-src[^;]*/.exec(policy ?? "")?.[0]).not.toContain("unsafe-inline");
    await page.waitForLoadState("load");
    await page.waitForTimeout(1_500);
    expect(blocked).toEqual([]);
    const ran = await page.evaluate(() => {
      const script = document.createElement("script");
      script.textContent = "window.__injected = true";
      document.body.append(script);
      return "__injected" in window;
    });
    expect(ran).toBe(false);
  });

test("every answer has its own nonce and ignores one sent by a visitor", async ({ request }) => {
  const read = async () =>
    nonceOf((await request.get("/sign-in", { headers: { "x-nonce": "chosen" } })).headers()["content-security-policy"]);
  const [first, second] = [await read(), await read()];
  expect(first).toBeTruthy();
  expect(first).not.toBe("chosen");
  expect(first).not.toBe(second);
});

test("the preview page stays in its own sandbox and only on this site", async ({ request }) => {
  const headers = (await request.get("/preview-frame")).headers();
  expect(headers["content-security-policy"]).toContain("sandbox allow-scripts");
  expect(headers["content-security-policy"]).not.toContain("allow-same-origin");
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'self'");
});

test("site icons accept only a public host name", async ({ request }) => {
  for (const host of ["localhost", "127.0.0.1", "a.example%2F..%2Fb", "a.example%3Fx"])
    expect((await request.get(`/site-icon/${host}`)).status()).toBe(404);
});

test("a preview runs its own script without reaching the site", async ({ page }) => {
  await page.goto("/sign-in");
  const answer = await page.evaluate(
    (html) =>
      new Promise((resolve) => {
        const frame = document.createElement("iframe");
        frame.setAttribute("sandbox", "allow-scripts");
        frame.src = "/preview-frame";
        frame.onload = () => frame.contentWindow?.postMessage({ genyxoPreview: html }, "*");
        addEventListener("message", (event) => {
          if (event.source === frame.contentWindow) resolve(event.data);
        });
        document.body.append(frame);
      }),
    `<p id="a">Hi</p><script>
      let cookie = "open";
      try { cookie = document.cookie; } catch { cookie = "closed"; }
      parent.postMessage({ text: document.getElementById("a").textContent, origin: self.origin, cookie }, "*");
    </script>`,
  );
  expect(answer).toEqual({ text: "Hi", origin: "null", cookie: "closed" });
});
