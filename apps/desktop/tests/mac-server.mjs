import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { createServer } from "node:http";
import { bridge, catalog } from "./workspace-double.mjs";

const ORIGIN = "http://127.0.0.1:38600";
const CODE = "c".repeat(43);
const TOKEN = `gx-native.${"q".repeat(43)}`;
const API = "/api/auth/native";

export async function serve({ manifest, archive }) {
  globalThis.window = globalThis;
  bridge(catalog());
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const seen = { calls: [], turns: [], sessions: 0, archives: 0, signIns: 0 };
  let reply = 100;
  let attempt = null;
  const answer = (res, value, status = 200) =>
    res
      .writeHead(status, { "content-type": "application/json" })
      .end(JSON.stringify(value));
  const read = async (req) => {
    const parts = [];
    for await (const part of req) parts.push(part);
    return parts.length ? JSON.parse(Buffer.concat(parts).toString()) : {};
  };
  const ready = async (name, input) => (await invoke(name, input)).data;
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    if (path === "/desktop/latest.json")
      return existsSync(manifest)
        ? createReadStream(manifest).pipe(
            res.writeHead(200, { "content-type": "application/json" }),
          )
        : res.writeHead(404).end();
    if (path === "/desktop/update.tar.gz") {
      seen.archives += 1;
      return createReadStream(archive).pipe(res.writeHead(200));
    }
    if (path === `${API}/capabilities`)
      return answer(res, { protocol: "genyxo-native-account-v1" });
    if (path === `${API}/start`) {
      attempt = await read(req);
      return answer(
        res,
        {
          browser_url: `${ORIGIN}${API}/browser/${"b".repeat(43)}`,
          verification_code: "12345678",
        },
        201,
      );
    }
    if (path.startsWith(`${API}/browser/`) && attempt)
      return res
        .writeHead(200, { "content-type": "text/html" })
        .end(
          `<title>Sign in</title><form method="post" action="${attempt.redirect_uri}"><input name="code" value="${CODE}"><input name="state" value="${attempt.state}"></form><script>setTimeout(() => document.forms[0].submit(), 1500)</script>`,
        );
    if (path === `${API}/wait`) return answer(res, { status: "pending" });
    if (path === `${API}/exchange`) {
      const { code, code_verifier: verifier, state } = await read(req);
      const proof = createHash("sha256").update(verifier).digest("base64url");
      if (
        code !== CODE ||
        state !== attempt.state ||
        proof !== attempt.code_challenge
      )
        return answer(res, { detail: "refused" }, 400);
      seen.signIns += 1;
      return answer(res, {
        token_type: "Bearer",
        access_token: TOKEN,
        expires_in: 2_592_000,
      });
    }
    if (req.headers.authorization !== `Bearer ${TOKEN}`)
      return answer(res, { detail: "signed out" }, 401);
    if (path === `${API}/session`) {
      seen.sessions += 1;
      return answer(res, {
        account_id: 7,
        session_id: `native:${"a".repeat(64)}`,
      });
    }
    if (path === `${API}/profile`)
      return answer(res, await ready("desktop_account_profile"));
    if (path.startsWith(`${API}/usage/`))
      return answer(
        res,
        await ready("desktop_account_usage", {
          period: Number(path.split("/").at(-1)),
        }),
      );
    const input = await read(req);
    if (path === `${API}/workspace/stream`) {
      seen.turns.push(input);
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (value) => res.write(`data: ${JSON.stringify(value)}\n\n`);
      send({ status: "conversation", conversationId: (reply += 1) });
      send({ token: "Hello from the test server.\n\n" });
      send({ token: "```ts\nconst mac = true;\n```" });
      send({ status: "done", messageId: (reply += 1) });
      return res.end();
    }
    if (path.startsWith(`${API}/workspace/`)) {
      const operation = path.slice(`${API}/workspace/`.length);
      seen.calls.push(operation);
      try {
        const data = await invoke("desktop_workspace_call", {
          operation,
          input,
        });
        return answer(res, { data });
      } catch {
        return answer(res, { detail: "missing" }, 404);
      }
    }
    return res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(38_600, "127.0.0.1", resolve));
  return { seen, close: () => server.close() };
}
