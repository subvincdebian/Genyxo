import { createServer, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import { gzipSync } from "node:zlib";

// One stand-in for the API on 127.0.0.1:3000 for the whole run, the address
// the Next server proxies to when BACKEND_URL is unset. Browser tests mock the
// API in the page; this answers what the Next server itself asks the backend:
// the proxy fixtures and the server-side admin check before /admin renders.

export const FAKE_BACKEND_PORT = 3000;
export const FAKE_BACKEND_URL = `http://127.0.0.1:${FAKE_BACKEND_PORT}`;
/** The session cookie the fake backend accepts as an administrator. */
export const ADMIN_SESSION = { name: "gx_session", value: "e2e-admin" };
const PING = "/__genyxo_fake_backend";

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = req.url || "/";
  if (url === PING) {
    res.end("genyxo-e2e");
  } else if (url.startsWith("/are-you-sure-you-want-to-admin/users")) {
    const admin = (req.headers.cookie || "").split(";").some((part) => part.trim() === `${ADMIN_SESSION.name}=${ADMIN_SESSION.value}`);
    res.writeHead(admin ? 200 : 403, { "Content-Type": "application/json" });
    res.end(JSON.stringify(admin ? { users: [], total: 0 } : { message: "Forbidden" }));
  } else if (url === "/__migration_request") {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ method: req.method, authorization: req.headers.authorization, body: Buffer.concat(chunks).toString() }));
  } else if (url === "/auth/__migration_redirect?state=fixture") {
    res.writeHead(302, {
      Location: "https://accounts.google.com/o/oauth2/auth?state=fixture",
      "Set-Cookie": ["first=fixture; HttpOnly; Path=/", "second=fixture; HttpOnly; Path=/"],
    });
    res.end();
  } else if (url === "/__migration_compressed") {
    const body = gzipSync(JSON.stringify({ message: "compressed fixture" }));
    res.writeHead(200, { "Content-Type": "application/json", "Content-Encoding": "gzip", "Content-Length": body.length });
    res.end(body);
  } else if (url === "/__migration_empty") {
    res.writeHead(204, { "X-Fixture": "empty" });
    res.end();
  } else if (url === "/__migration_stream") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" });
    res.write('data: {"token":"first"}\n\n');
    const timer = setTimeout(() => res.end('data: {"token":"second"}\n\n'), 32_000);
    res.on("close", () => clearTimeout(timer));
  } else {
    res.statusCode = 404;
    res.end();
  }
}

/** Starts the fake backend; resolves to null when the port is taken (a real backend runs there). */
export function startFakeBackend(): Promise<Server | null> {
  const server = createServer((req, res) => void handle(req, res));
  return new Promise((resolve) => {
    server.once("error", () => resolve(null));
    server.listen(FAKE_BACKEND_PORT, "127.0.0.1", () => resolve(server));
  });
}

/** Whether this run's fake backend answers on the port (not some other server). */
export async function fakeBackendRunning() {
  try {
    const response = await fetch(FAKE_BACKEND_URL + PING, { signal: AbortSignal.timeout(2000) });
    return (await response.text()) === "genyxo-e2e";
  } catch {
    return false;
  }
}
