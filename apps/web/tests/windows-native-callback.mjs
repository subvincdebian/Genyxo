// Opt-in Windows transport test: only the bound IPv4 listener is on the wire.
// The .invalid document is individually fulfilled in a fresh Edge context.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { nativeConsentDecision } from "../src/fsd/shared/server/native-handoff-policy.ts";
const [fixture, target, state, code] = process.argv.slice(2);
assert.equal(fixture, "https://account.fixture.invalid");
const local = new URL(target);
assert.ok(+local.port >= 1024 && +local.port <= 65535);
assert.equal(
  target,
  "http://127.0.0.1:" + local.port + "/oauth/native/callback",
);
assert.match(state, /^[a-zA-Z0-9_-]{43}$/);
assert.match(code, /^[a-zA-Z0-9_-]{43}$/);
const site = "https://genyxo.com",
  path = "/api/auth/native/browser/" + "L".repeat(43) + "/decision";
const approved =
  '<!doctype html><html lang="en"><meta charset="utf-8"><title>Genyxo Desktop consent</title>' +
  '<h1>Return to Genyxo Desktop</h1><form method="post" action="' +
  target +
  '">' +
  '<input type="hidden" name="code" value="' +
  code +
  '"><input type="hidden" name="state" value="' +
  state +
  '">' +
  '<button type="submit">Return to Genyxo Desktop</button></form></html>';
const bff = await nativeConsentDecision(
  new Request(site + path, {
    method: "POST",
    headers: {
      host: "genyxo.com",
      origin: site,
      "sec-fetch-site": "same-origin",
    },
    body: new URLSearchParams({
      decision: "approve-history",
      csrf: "V".repeat(43),
    }),
  }),
  async () =>
    new Response(approved, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
        "referrer-policy": "origin",
        "content-security-policy":
          "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action " +
          target,
      },
    }),
);
assert.equal(bff.status, 200);
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--disable-background-networking"],
});
try {
  const ctx = await browser.newContext({ serviceWorkers: "block", locale: "en-US" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const markup = await bff.text(),
    headers = Object.fromEntries(bff.headers);
  let served = false,
    submitted = false;
  await ctx.route("**/*", async (route) => {
    const req = route.request();
    if (!served && req.url() === fixture + path && req.method() === "GET") {
      served = true;
      await route.fulfill({ status: 200, headers, body: markup });
      return;
    }
    if (
      !submitted &&
      req.url() === target &&
      req.method() === "POST" &&
      req.frame() === page.mainFrame() &&
      req.isNavigationRequest()
    ) {
      // Use actual browser Host, Origin, content type and form body.
      submitted = true;
      await route.continue();
      return;
    }
    await route.abort();
  });
  await page.goto(fixture + path);
  await page.getByRole("button", { name: "Return to Genyxo Desktop" }).click();
  await page.getByText("Return to Genyxo Desktop. You can close this tab.", { exact: true }).waitFor();
  assert.equal(await page.locator("path.strong").count(), 1);
  assert.equal(page.url(), target);
  assert(served && submitted);
  assert(!(await page.locator("body").innerText()).includes(code));
  console.log(
    "PASS: isolated Edge submitted the reviewed synthetic form to Windows Rust loopback.",
  );
} finally {
  await browser.close();
}
