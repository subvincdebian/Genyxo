import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";

const base = "http://127.0.0.1:38600/api/auth/native";
const nonce = () => randomBytes(32).toString("base64url");
const redirect_uri = "http://127.0.0.1:45678/oauth/native/callback";
const client_id = "genyxo-desktop";
const state = nonce();
const verifier = nonce();
const json = { "content-type": "application/json" };

const started = await fetch(`${base}/start`, {
  method: "POST",
  headers: json,
  body: JSON.stringify({
    client_id,
    redirect_uri,
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }),
});
assert.equal(started.status, 201, await started.clone().text());
const { browser_url } = (await started.json()) as { browser_url: string };
const anonymous = await fetch(browser_url, { redirect: "manual" });
assert.equal(anonymous.status, 303);
const signIn = new URL(anonymous.headers.get("location") ?? "", browser_url);
assert.equal(signIn.pathname, "/sign-in");
const resume = new URL(browser_url).pathname + "/resume";
assert.equal(signIn.searchParams.get("next"), resume);
assert.equal((await fetch(new URL(resume, browser_url))).status, 401);
const signedIn = await fetch(signIn, { redirect: "manual" });
assert.equal(signedIn.headers.get("location"), resume);
const cookie = signedIn.headers.get("set-cookie")?.split(";")[0] ?? "";
const resumed = await fetch(new URL(resume, browser_url), {
  headers: { cookie },
});
assert.equal(resumed.status, 200);
const page = await resumed.text();
console.log("direct sign-in", anonymous.status, resumed.status);
const csrf = /data-decision="approve-workspace"><input type="hidden" name="csrf" value="([^"]+)"/.exec(page)?.[1];
const action = /action="([^"]+)"/.exec(page)?.[1];
assert(csrf && action, page.slice(0, 400));
const decided = await fetch(new URL(action, browser_url), {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded", cookie },
  body: new URLSearchParams({ csrf, decision: "approve-workspace" }),
});
const handoff = await decided.text();
const code = /name="code" value="([^"]+)"/.exec(handoff)?.[1];
assert(code, `${decided.status} ${handoff.slice(0, 400)}`);
const exchanged = await fetch(`${base}/exchange`, {
  method: "POST",
  headers: json,
  body: JSON.stringify({
    grant_type: "authorization_code",
    client_id,
    redirect_uri,
    state,
    code,
    code_verifier: verifier,
  }),
});
const credential = (await exchanged.json()) as {
  access_token: string;
  expires_in: number;
};
assert.equal(exchanged.status, 200);
console.log("session", credential.expires_in);
const headers = {
  ...json,
  authorization: `Bearer ${credential.access_token}`,
};
const call = async (operation: string, input: object = {}) => {
  const response = await fetch(`${base}/workspace/${operation}`, {
    method: "POST",
    headers,
    body: JSON.stringify(input),
  });
  const text = await response.text();
  console.log(operation, response.status, text.slice(0, 260));
  return response.ok ? JSON.parse(text).data : null;
};
for (const path of ["profile", "usage/30"]) {
  const response = await fetch(`${base}/${path}`, { headers });
  console.log(path, response.status, (await response.text()).slice(0, 160));
}
const models = await call("models-list");
const model = "openrouter/free";
assert(models.items.some((item: { id: string }) => item.id === model));
const stream = await fetch(`${base}/workspace/stream`, {
  method: "POST",
  headers: { ...headers, accept: "text/event-stream" },
  body: JSON.stringify({
    message: "Привет",
    model,
    clientRequestId: randomUUID(),
    files: [
      {
        name: "note.txt",
        mime_type: "text/plain",
        data: Buffer.from("fixture").toString("base64"),
        size: 7,
      },
    ],
  }),
});
const wire = await stream.text();
console.log("stream", stream.status, wire.slice(0, 900), "…", wire.slice(-300));
const { items } = await call("conversations-list");
const id = items[0]?.id;
await call("conversations-messages", { id });
await call("conversations-update", { id, title: "Переименован" });
const project = await call("projects-save", {
  name: "Проект",
  instructions: "Кратко",
});
await call("conversations-update", { id, projectId: project.id });
await call("projects-list");
await call("projects-delete", { id: project.id });
const task = await call("scheduled-save", {
  title: "Сводка",
  prompt: "Собери сводку",
  repeat: "daily",
  time: "09:00",
  timezone: "Europe/Moscow",
});
if (task) {
  await call("scheduled-save", { id: task.id, status: "paused" });
  await call("scheduled-list");
  await call("scheduled-delete", { id: task.id });
}
await call("library-list");
await call("plugins-list");
await call("preferences-get");
await call("preferences-save", { customInstructions: "Отвечай кратко" });
const memory = await call("memory-save", { content: "Любит краткость" });
await call("memory-list");
await call("memory-delete", { id: memory?.id });
await call("chat-stop", { clientRequestId: randomUUID() });
await call("conversations-delete", { id });
await call("missing-op");
const revoked = await fetch(`${base}/revoke`, {
  method: "POST",
  headers: { authorization: headers.authorization },
});
console.log("revoke", revoked.status);
assert.equal(revoked.status, 204);
assert((await call("models-list")) === null);
