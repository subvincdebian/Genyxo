import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { safeAuthNext } from "../../../../apps/web/src/fsd/pages/auth/lib/sign-in-return.ts";
import { nativeIngressProof } from "../../../../apps/web/src/fsd/shared/server/native-ingress-proof.ts";

const SITE = "https://genyxo.com";
const BRIDGE_PORT = 38600;
const BRIDGE = `http://127.0.0.1:${BRIDGE_PORT}`;
const BACKEND = "http://127.0.0.1:38602";
const here = dirname(fileURLToPath(import.meta.url));
const secret = () => randomBytes(32).toString("base64url");
const email = "desktop@example.test";
const password = `Aa1!${secret()}`;

const environment = {
  ...process.env,
  DEV_BACKEND_IMAGE:
    process.env.DEV_BACKEND_IMAGE ?? "genyxo-desktop-dev-backend:local",
  DEV_MYSQL_PASSWORD: secret(),
  DEV_MYSQL_ROOT_PASSWORD: secret(),
  DEV_REDIS_PASSWORD: secret(),
  DEV_JWT_SECRET: secret(),
  DEV_BFF_KEY: secret(),
  DEV_CSRF_KEY: secret(),
};
process.env.GENYXO_NATIVE_BFF_KEY = environment.DEV_BFF_KEY;
let cookie = "";

function compose(...args: string[]) {
  return spawnSync(
    "docker",
    ["compose", "-f", join(here, "compose.yml"), ...args],
    { env: environment, stdio: "inherit" },
  ).status;
}

async function body(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

async function signIn() {
  const post = (path: string, data: object) =>
    fetch(BACKEND + path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: SITE },
      body: JSON.stringify(data),
    });
  const registered = await post("/auth/register", {
    email,
    password,
    name: "Desktop Developer",
  });
  if (!registered.ok)
    throw new Error(`register ${registered.status} ${await registered.text()}`);
  spawnSync(
    "docker",
    [
      "compose",
      "-f",
      join(here, "compose.yml"),
      "exec",
      "-T",
      "mysql",
      "sh",
      "-c",
      `MYSQL_PWD="$MYSQL_PASSWORD" mysql -u"$MYSQL_USER" "$MYSQL_DATABASE" -e "UPDATE users SET credits = 250, isEmailVerified = 1 WHERE email = '${email}'"`,
    ],
    { env: environment, stdio: "inherit" },
  );
  const login = await post("/auth/login", { email, password });
  const value = login.headers
    .getSetCookie()
    .find((entry) => entry.startsWith("gx_session="));
  if (!login.ok || !value)
    throw new Error(`login ${login.status} ${await login.text()}`);
  cookie = value.split(";")[0];
}

async function bridge(request: IncomingMessage, response: ServerResponse) {
  const path = request.url ?? "/";
  if (path.startsWith("/sign-in?")) {
    const next = new URL(path, SITE).searchParams.get("next");
    response
      .writeHead(303, {
        location: safeAuthNext(next),
        "set-cookie": "dev_signed_in=1; Path=/; HttpOnly; SameSite=Lax",
      })
      .end();
    return;
  }
  if (!path.startsWith("/api/")) {
    response.writeHead(404).end();
    return;
  }
  const method = request.method ?? "GET";
  const headers = new Headers({
    "x-forwarded-host": "private-binding.fixture.invalid",
    "accept-language": request.headers["accept-language"] ?? "ru",
  });
  for (const name of ["authorization", "content-type", "accept"]) {
    const value = request.headers[name];
    if (typeof value === "string") headers.set(name, value);
  }
  const proof = nativeIngressProof(
    new Request(SITE + path, { method, headers: { host: "genyxo.com" } }),
  );
  if (proof) headers.set("x-genyxo-native-ingress", proof);
  if (path.startsWith("/api/auth/native/browser/")) {
    if (request.headers.cookie?.includes("dev_signed_in=1"))
      headers.set("cookie", cookie);
    if (method === "POST") headers.set("origin", SITE);
  }
  const abort = new AbortController();
  response.on("close", () => abort.abort());
  const upstream = await fetch(BACKEND + path.slice(4), {
    method,
    headers,
    body: method === "GET" ? undefined : new Uint8Array(await body(request)),
    redirect: "manual",
    signal: abort.signal,
  });
  const type = upstream.headers.get("content-type") ?? "";
  for (const name of [
    "content-type",
    "content-security-policy",
    "cache-control",
    "referrer-policy",
    "location",
  ]) {
    const value = upstream.headers.get(name);
    if (value) response.setHeader(name, value);
  }
  response.statusCode = upstream.status;
  if (type.startsWith("text/event-stream") && upstream.body) {
    response.flushHeaders();
    Readable.fromWeb(upstream.body as never)
      .on("error", () => response.destroy())
      .pipe(response);
    return;
  }
  if (/^(text\/html|application\/json)/.test(type)) {
    const text = (await upstream.text()).replaceAll(SITE, BRIDGE);
    const csrf = /data-decision="approve-workspace"><input type="hidden" name="csrf" value="([^"]+)"/.exec(text)?.[1];
    const action = /action="([^"]+)"/.exec(text)?.[1];
    if (process.env.GENYXO_DEV_STACK_LOG_CONSENT === "1" && csrf && action)
      console.log(`consent ${new URL(action, BRIDGE + path).href} ${csrf}`);
    response.end(text);
    return;
  }
  response.end(Buffer.from(await upstream.arrayBuffer()));
}

const guard =
  (handler: (a: IncomingMessage, b: ServerResponse) => Promise<void>) =>
  (request: IncomingMessage, response: ServerResponse) =>
    void handler(request, response).catch((error: unknown) => {
      if (!response.destroyed) {
        console.error(request.url, (error as Error).message);
        if (!response.headersSent) response.writeHead(502);
        response.end();
      }
    });

function stop() {
  compose("down", "--volumes");
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

compose("down", "--volumes");
if (compose("up", "-d", "--wait", "mysql", "redis") !== 0) process.exit(1);
if (compose("run", "--rm", "backend", "node", "dist/database/runner.js") !== 0)
  process.exit(1);
if (compose("up", "-d", "backend", "edge") !== 0) process.exit(1);
for (let attempt = 0; ; attempt += 1) {
  const ready = await fetch(BACKEND + "/health/readiness").catch(() => null);
  if (ready?.ok) break;
  if (attempt > 90) throw new Error("backend did not start");
  await new Promise((resolve) => setTimeout(resolve, 2000));
}
await signIn();
const servers = Number(process.env.DEV_BACKENDS ?? 1);
if (
  servers > 1 &&
  compose("up", "-d", "--no-recreate", "--scale", `backend=${servers}`, "backend") !== 0
)
  process.exit(1);
createServer(guard(bridge)).listen(BRIDGE_PORT, "127.0.0.1");
console.log(`ready ${BRIDGE}`);
