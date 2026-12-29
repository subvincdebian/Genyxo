import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";

function moduleURL(source) {
  const js = stripTypeScriptTypes(source, { mode:"transform" });
  return "data:text/javascript;base64," + Buffer.from(js).toString("base64");
}

const load = source => import(moduleURL(source));
const proofSource = readFileSync(new URL("../src/fsd/shared/server/native-ingress-proof.ts", import.meta.url), "utf8");

const proxySource = readFileSync(new URL("../src/fsd/shared/server/backend-proxy.ts", import.meta.url), "utf8")
  .replace('import { SITE_URL } from "@/shared/config/site";', 'const SITE_URL = "https://genyxo.com";')
  .replace('"./native-ingress-proof"', JSON.stringify(moduleURL(proofSource)))
  .replace('"./portal-route"', JSON.stringify(moduleURL(readFileSync(new URL("../src/fsd/shared/server/portal-route.ts", import.meta.url), "utf8"))))
  .replace('"./visitor-proof"', JSON.stringify(moduleURL(readFileSync(new URL("../src/fsd/shared/server/visitor-proof.ts", import.meta.url), "utf8"))));
const workspaceSource = readFileSync(new URL("../src/fsd/features/workspace/model/types.ts", import.meta.url), "utf8");

test("workspace 401 recovery keeps the existing protected Account proxy and distinct outage state", async () => {
  const { workspaceRequest, isWorkspaceSignInError } = await load(workspaceSource);
  const { proxyBackendRequest } = await load(proxySource);
  let marker = "gx-cookie.synthetic";
  let cookiePresent = false;
  let offline = false;
  let requests = 0;
  let upstreamCalls = 0;
  const realFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;
  const originalBackend = process.env.BACKEND_URL;
  process.env.BACKEND_URL = "http://127.0.0.1:31817";
  const storage = { getItem() { return marker; } };
  globalThis.window = { localStorage: storage };
  globalThis.localStorage = storage;

  globalThis.fetch = async (input, init) => {
    if (typeof input === "string" && input.startsWith("/api/chat/workspace")) {
      requests++;
      const outgoing = new Headers(init.headers);
      if (cookiePresent) outgoing.set("cookie", "synthetic=fixture");
      outgoing.set("host", "genyxo.com");
      outgoing.set("x-genyxo-native-ingress", "untrusted-browser-fixture");
      return proxyBackendRequest(new Request("https://genyxo.com" + input, {
        ...init,
        headers: outgoing,
      }));
    }
    upstreamCalls++;
    assert.equal(new URL(input).origin, process.env.BACKEND_URL);
    assert.equal(new Headers(init.headers).get("x-forwarded-host"), "genyxo.com");
    assert.equal(new Headers(init.headers).has("x-genyxo-native-ingress"), false);
    assert.equal(new URL(input).pathname, "/chat/workspace");
    if (offline) throw new Error("disposable upstream unavailable");
    if (!cookiePresent) return Response.json({ message:"Unauthorized" }, { status:401 });
    assert.equal(new Headers(init.headers).has("cookie"), true);
    return Response.json({ projects:[], conversations:[] });
  };

  try {
    // Local marker survives while server session does not: show sign-in, not raw 401.
    await assert.rejects(workspaceRequest(), error => isWorkspaceSignInError(error.message));
    cookiePresent = true;
    assert.deepEqual(await workspaceRequest(), { projects:[], conversations:[] });
    marker = null;
    const start = requests;
    await assert.rejects(workspaceRequest(), error => isWorkspaceSignInError(error.message));
    await assert.rejects(workspaceRequest("preferences", { method:"PATCH", body:"{}" }),
      error => isWorkspaceSignInError(error.message));
    assert.equal(requests, start);
    // Infrastructure outage is still retryable and must not be mislabeled as signed out.
    marker = "gx-cookie.synthetic";
    offline = true;
    await assert.rejects(workspaceRequest(), error => error.message === "Backend unavailable" &&
      !isWorkspaceSignInError(error.message));
    assert.equal(upstreamCalls,3);
  } finally {
    globalThis.fetch = realFetch;
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
    if (originalBackend === undefined) delete process.env.BACKEND_URL;
    else process.env.BACKEND_URL = originalBackend;
  }
});

test("the proxy passes the visitor's country and ignores one the browser made up", async () => {
  const { proxyBackendRequest } = await load(proxySource);
  const realFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (_input, init) => {
    seen.push(new Headers(init.headers).get("x-genyxo-country"));
    return Response.json({});
  };
  try {
    for (const headers of [
      { "x-vercel-ip-country": "UA", "x-genyxo-country": "DE" },
      { "x-genyxo-country": "DE" },
    ])
      await proxyBackendRequest(
        new Request("https://genyxo.com/api/payment/buy", {
          method: "POST",
          headers,
        }),
      );
    assert.deepEqual(seen, ["UA", null]);
  } finally {
    globalThis.fetch = realFetch;
  }
});
