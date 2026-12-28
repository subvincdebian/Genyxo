import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { fakeBackendRunning } from "./fake-backend";
import { spawn } from "node:child_process";
import path from "node:path";
test.describe.configure({ mode: "serial" });
let unavailable = false;
// The upstream fixtures live in the run's fake backend (see global-setup.ts).
test.beforeAll(async () => {
  unavailable = !(await fakeBackendRunning());
});

test("Next preserves OAuth redirects and separate cookies without following the provider", async ({ request }) => {
  test.skip(unavailable, "Port 3000 is occupied.");
  const response = await request.get("/auth/__migration_redirect?state=fixture", { maxRedirects: 0 });
  expect(response.status()).toBe(302);
  expect(response.headers().location).toBe("https://accounts.google.com/o/oauth2/auth?state=fixture");
  expect(response.headersArray().filter(header => header.name.toLowerCase() === "set-cookie").map(header => header.value)).toEqual([
    "first=fixture; HttpOnly; Path=/", "second=fixture; HttpOnly; Path=/",
  ]);
});

test("Next forwards compressed responses and bodyless statuses", async ({ request }) => {
  test.skip(unavailable, "Port 3000 is occupied.");
  const compressed = await request.get("/api/__migration_compressed");
  expect(compressed.status()).toBe(200);
  expect(await compressed.json()).toEqual({ message: "compressed fixture" });
  expect(compressed.headers()["content-encoding"]).toBeUndefined();
  const empty = await request.get("/api/__migration_empty");
  expect(empty.status()).toBe(204);
  expect(empty.headers()["x-fixture"]).toBe("empty");
  expect(await empty.body()).toHaveLength(0);
});

test("standalone uses BACKEND_URL supplied at runtime with the same build", async () => {
  const alternative = createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ path: req.url }));
  });
  await new Promise<void>(resolve => alternative.listen(0, "127.0.0.1", resolve));
  const backendAddress = alternative.address();
  if (!backendAddress || typeof backendAddress === "string") throw Error("No backend port");
  const reservation = createServer();
  await new Promise<void>(resolve => reservation.listen(0, "127.0.0.1", resolve));
  const frontendAddress = reservation.address();
  if (!frontendAddress || typeof frontendAddress === "string") throw Error("No frontend port");
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  const appDir = path.resolve(test.info().config.rootDir, "..");
  const { existsSync } = await import("node:fs");
  const serverPath = existsSync(path.join(appDir, ".next/standalone/apps/web/server.js"))
    ? ".next/standalone/apps/web/server.js"
    : ".next/standalone/server.js";
  const child = spawn(process.execPath, [serverPath], {
    cwd: appDir,
    env: { ...process.env, HOSTNAME: "127.0.0.1", PORT: String(frontendAddress.port), BACKEND_URL: `http://127.0.0.1:${backendAddress.port}/runtime` },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let startupLog = "";
  child.stdout?.on("data", chunk => { startupLog += chunk.toString(); });
  child.stderr?.on("data", chunk => { startupLog += chunk.toString(); });
  try {
    const url = `http://127.0.0.1:${frontendAddress.port}/api/probe?encoded=a%2Fb`;
    await expect.poll(async () => {
      if (child.exitCode !== null) throw Error(`Standalone exited: ${startupLog}`);
      try { return (await fetch(url)).status; } catch { return 0; }
    }, { timeout: 15_000 }).toBe(200);
    expect(await (await fetch(url)).json()).toEqual({ path: "/runtime/probe?encoded=a%2Fb" });
  } finally {
    child.kill();
    alternative.closeAllConnections();
    await new Promise<void>(resolve => alternative.close(() => resolve()));
  }
});
test("Next proxy preserves method, Bearer header and JSON body", async ({
  request,
}) => {
  test.skip(
    unavailable,
    "Port 3000 belongs to another process; preserve that process.",
  );
  const response = await request.post("/api/__migration_request", {
    headers: { Authorization: "Bearer fixture-token" },
    data: { message: "Hello", model: "fixture", files: [] },
  });
  expect(response.ok()).toBeTruthy();
  expect(await response.json()).toEqual({
    method: "POST",
    authorization: "Bearer fixture-token",
    body: JSON.stringify({ message: "Hello", model: "fixture", files: [] }),
  });
});
test("Next streams across an upstream pause longer than its old 30 second timeout", async ({ baseURL }) => {
  test.setTimeout(45_000);
  test.skip(unavailable, "Port 3000 is occupied.");
  const started = Date.now();
  const response = await fetch(`${baseURL}/api/__migration_stream`);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  const reader = response.body?.getReader();
  expect(reader).toBeDefined();
  if (!reader) throw Error("No stream body");
  const first = await reader.read();
  expect(new TextDecoder().decode(first.value)).toContain("first");
  expect(Date.now() - started).toBeLessThan(2000);
  let rest = "";
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    rest += new TextDecoder().decode(part.value);
  }
  expect(rest).toContain("second");
});

test("closed backend paths stay closed however they are written", async ({ request }) => {
  test.skip(unavailable, "Port 3000 is occupied.");
  for (const path of ["/api/metrics", "/api/%6Detrics", "/api/METRICS", "/api/%256Detrics", "/api/payment%2Fwebhook", "/api/x/..%2Fmetrics"])
    expect((await request.get(path)).status(), path).toBe(403);
});

test("a body above the limit is refused", async ({ request }) => {
  test.skip(unavailable, "Port 3000 is occupied.");
  const response = await request.post("/api/__migration_empty", { data: Buffer.alloc(51 * 1024 * 1024) });
  expect(response.status()).toBe(413);
});
