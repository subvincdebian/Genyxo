// Isolated policy smoke: node apps/web/tests/native-handoff-browser.mjs [OpenSSL executable]
// Generates a one-run certificate without modifying any trust store, and opens only loopback servers.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import nextConfig from "../next.config.ts";
import { nativeConsentDecision } from "../src/fsd/shared/server/native-handoff-policy.ts";
const { chromium } = createRequire(import.meta.url)("playwright");
const nextEnv = process.env.NODE_ENV;
process.env.NODE_ENV = "production";
const siteRules = await nextConfig.headers();
if (nextEnv === undefined) delete process.env.NODE_ENV;
else process.env.NODE_ENV = nextEnv;
const policy = siteRules
  .flatMap((rule) => rule.headers)
  .find((h) => h.key === "Content-Security-Policy").value;
assert.match(policy, /form-action 'self'/);
assert.match(policy, /upgrade-insecure-requests/);
const temp = await mkdtemp(path.join(tmpdir(), "genyxo-consent-browser-"));
const keyPath = path.join(temp, "test-key.pem"),
  certPath = path.join(temp, "test-cert.pem");
const locator = "R".repeat(43),
  code = "C".repeat(43),
  state = "S".repeat(43),
  csrf = "V".repeat(43);
const decision = "/api/auth/native/browser/" + locator + "/decision";
const reverseProxyDecision = decision.replace(locator, "P".repeat(43));
let incoming, listener, browser;
async function start(server) {
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  return server.address().port;
}
async function close(server) {
  if (server?.listening) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
try {
  const keygen = spawnSync(
    process.argv[2] ?? "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=127.0.0.1",
      "-addext",
      "subjectAltName=IP:127.0.0.1",
      "-keyout",
      keyPath,
      "-out",
      certPath,
    ],
    { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"] },
  );
  if (keygen.error || keygen.status !== 0)
    throw new Error(
      "Could not generate an isolated QA certificate with OpenSSL",
    );
  const observed = [];
  listener = createHttpServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/oauth/native/callback") {
      res.writeHead(404).end();
      return;
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    observed.push({
      origin: req.headers.origin,
      referrer: req.headers.referer,
      body: Object.fromEntries(new URLSearchParams(body)),
    });
    res
      .writeHead(200, { "content-type": "text/plain; charset=utf-8" })
      .end("Local callback received");
  });
  const target =
    "http://127.0.0.1:" + (await start(listener)) + "/oauth/native/callback";
  let source = "";
  const form =
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>Genyxo Desktop consent</title><h1>Return to Genyxo Desktop</h1><form method="post" action="' +
    target +
    '"><input type="hidden" name="code" value="' +
    code +
    '"><input type="hidden" name="state" value="' +
    state +
    '"><button type="submit">Return to Genyxo Desktop</button></form></html>';
  incoming = createHttpsServer(
    { key: await readFile(keyPath), cert: await readFile(certPath) },
    async (req, res) => {
      try {
        if (req.url === "/blocked" && req.method === "GET") {
          res
            .writeHead(200, {
              "Content-Type": "text/html; charset=utf-8",
              "Content-Security-Policy": policy,
            })
            .end(form);
          return;
        }
        const knownDecision =
          req.url === decision || req.url === reverseProxyDecision;
        if (knownDecision && req.method === "GET") {
          res
            .writeHead(200, {
              "Content-Type": "text/html; charset=utf-8",
              "Content-Security-Policy":
                "default-src 'none'; form-action 'self'",
            })
            .end(
              '<form method="post"><input type="hidden" name="csrf" value="' +
                csrf +
                '"><button name="decision" value="approve">Approve test response</button></form>',
            );
          return;
        }
        if (
          !knownDecision ||
          req.method !== "POST" ||
          req.headers.origin !== source
        ) {
          res.writeHead(403).end();
          return;
        }
        let body = "";
        for await (const chunk of req) body += chunk;
        // Translate the fixture origin to the canonical public origin only for the local policy unit.
        const canonical = new Request("https://genyxo.com" + req.url, {
          method: "POST",
          headers: {
            Host: "genyxo.com",
            Origin: "https://genyxo.com",
            "Content-Type": req.headers["content-type"],
            "Sec-Fetch-Site": req.headers["sec-fetch-site"],
          },
          body,
        });
        const out = await nativeConsentDecision(
          canonical,
          async () =>
            new Response(form, {
              headers: {
                "content-type": "text/html; charset=utf-8",
                "cache-control": "private, no-store",
                "referrer-policy": "origin",
                "x-content-type-options": "nosniff",
                "x-frame-options": "DENY",
                "content-security-policy":
                  "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action " +
                  target,
              },
            }),
        );
        const responseHeaders = Object.fromEntries(out.headers);
        // Simulate the existing reverse proxy appending this additional policy.
        if (req.url === reverseProxyDecision)
          responseHeaders["referrer-policy"] = [
            responseHeaders["referrer-policy"],
            "strict-origin-when-cross-origin",
          ];
        res.writeHead(out.status, responseHeaders);
        res.end(await out.text());
      } catch {
        res.writeHead(500).end();
      }
    },
  );
  source = "https://127.0.0.1:" + (await start(incoming));
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
    headless: true,
  });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const outside = [];
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if ([source, new URL(target).origin].includes(url.origin))
      return route.continue();
    outside.push(url.origin);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(source + "/blocked");
  const refused = page.waitForEvent("console", {
    predicate: (m) => m.text().includes("form-action"),
    timeout: 5000,
  });
  // A blocked navigation never settles Playwright's action wait; submit the inert fixture in DOM.
  await page
    .getByRole("button", { name: "Return to Genyxo Desktop" })
    .evaluate((button) => button.click());
  await refused;
  assert.equal(observed.length, 0);
  await page.goto(source + decision);
  await page.getByRole("button", { name: "Approve test response" }).click();
  await page.locator(".folds canvas").waitFor();
  await page.getByText("Local callback received", { exact: true }).waitFor();
  assert.equal(page.url(), target);
  assert.deepEqual(observed, [
    { origin: source, referrer: source + "/", body: { code, state } },
  ]);
  assert.deepEqual(outside, []);
  await page.goto(source + reverseProxyDecision);
  await page.getByRole("button", { name: "Approve test response" }).click();
  await page.getByText("Local callback received", { exact: true }).waitFor();
  assert.equal(page.url(), target);
  assert.deepEqual(observed[1]?.body, { code, state });
  console.log(
    "Reverse-proxy header observation: Origin " +
      (observed[1]?.origin === source ? "preserved" : "absent/mismatched") +
      ", Referrer " +
      (observed[1]?.referrer === source + "/"
        ? "preserved"
        : "absent/mismatched"),
  );
  const plain = await browser.newContext({
    ignoreHTTPSErrors: true,
    javaScriptEnabled: false,
  });
  const fallback = await plain.newPage();
  fallback.setDefaultTimeout(5000);
  await fallback.goto(source + decision);
  await fallback.getByRole("button", { name: "Approve test response" }).click();
  await fallback
    .getByRole("button", { name: "Return to Genyxo Desktop" })
    .click();
  await fallback
    .getByText("Local callback received", { exact: true })
    .waitFor();
  assert.deepEqual(observed[2]?.body, { code, state });
  await plain.close();
  // This simulated *old* ingress is expected to break Rust's exact Origin validation.
  assert.equal(observed[1]?.origin, "null");
  assert.equal(observed[1]?.referrer, undefined);
  assert.deepEqual(outside, []);
  console.log(
    "PASS: full site CSP blocks; exact BFF consent policy preserves the HTTPS Origin for loopback; appending the old ingress header reproduces a rejected null Origin",
  );
} finally {
  await browser?.close();
  await close(incoming);
  await close(listener);
  await rm(temp, { recursive: true, force: true });
}
