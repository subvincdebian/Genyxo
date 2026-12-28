import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";

const base = "http://127.0.0.1:38600/api/auth/native";
const project = "genyxo-desktop-dev";
const nonce = () => randomBytes(32).toString("base64url");
const docker = (...args: string[]) =>
  execFileSync("docker", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
  }).trim();
const json = { "content-type": "application/json" };
const wait = (time: number) =>
  new Promise((resolve) => setTimeout(resolve, time));

async function signIn() {
  const verifier = nonce();
  const grant = {
    client_id: "genyxo-desktop",
    redirect_uri: "http://127.0.0.1:45678/oauth/native/callback",
    state: nonce(),
  };
  const started = await fetch(`${base}/start`, {
    method: "POST",
    headers: json,
    body: JSON.stringify({
      ...grant,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    }),
  });
  const { browser_url } = (await started.json()) as { browser_url: string };
  const cookie = "dev_signed_in=1";
  const page = await fetch(`${browser_url}/resume`, { headers: { cookie } });
  const text = await page.text();
  const csrf =
    /data-decision="approve-workspace"><input type="hidden" name="csrf" value="([^"]+)"/.exec(
      text,
    )?.[1];
  const action = /action="([^"]+)"/.exec(text)?.[1];
  assert(csrf && action, `consent ${page.status}`);
  const decided = await fetch(new URL(action, browser_url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie },
    body: new URLSearchParams({ csrf, decision: "approve-workspace" }),
  });
  const code = /name="code" value="([^"]+)"/.exec(await decided.text())?.[1];
  assert(code, `decision ${decided.status}`);
  const exchanged = await fetch(`${base}/exchange`, {
    method: "POST",
    headers: json,
    body: JSON.stringify({
      grant_type: "authorization_code",
      ...grant,
      code,
      code_verifier: verifier,
    }),
  });
  assert.equal(exchanged.status, 200);
  const { access_token } = (await exchanged.json()) as { access_token: string };
  return { ...json, authorization: `Bearer ${access_token}` };
}

type Part = Readonly<{ text: string; spent: number }>;
type Answer = Readonly<{ status: number; data: Part | null }>;
const headers = await signIn();
const meeting = randomUUID();
const spoken = (part: number) => `${meeting} часть ${part}`;
const sound = (part: number, rule: string, size: number) =>
  Buffer.concat([
    Buffer.from(`${spoken(part)}|${rule}|`),
    Buffer.alloc(size, part % 251),
  ]).toString("base64");
const send = async (
  part: number,
  audio: string,
  signal?: AbortSignal,
): Promise<Answer> => {
  const response = await fetch(`${base}/workspace/meeting-part`, {
    method: "POST",
    headers: { ...headers, connection: "close" },
    body: JSON.stringify({ meeting, part, audio, mimeType: "audio/webm" }),
    signal,
  });
  const text = await response.text();
  return {
    status: response.status,
    data: response.ok ? (JSON.parse(text) as { data: Part }).data : null,
  };
};
const mysql = (query: string) =>
  docker(
    "exec",
    `${project}-mysql-1`,
    "sh",
    "-c",
    `MYSQL_PWD="$MYSQL_PASSWORD" mysql -N -u"$MYSQL_USER" "$MYSQL_DATABASE" -e "${query}"`,
  );
const credits = () => Number(mysql("SELECT credits FROM users LIMIT 1"));
const entries = () =>
  Number(
    mysql(
      "SELECT COUNT(*) FROM transactions WHERE externalId LIKE 'meeting:%'",
    ),
  );
const servers = docker(
  "ps",
  "--filter",
  `label=com.docker.compose.project=${project}`,
  "--filter",
  "label=com.docker.compose.service=backend",
  "--format",
  "{{.Names}}",
).split("\n");
assert(servers.length > 1, "start the stand with DEV_BACKENDS=2");
const listeners = (text: string) =>
  servers.filter((name) => docker("logs", name).includes(`heard ${text}`));

mysql("UPDATE users SET credits = 250");
const before = { credits: credits(), entries: entries() };
let spent = 0;
const lines: string[] = [];
const until = async (part: number, audio: string): Promise<Part> => {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    const answer = await send(part, audio).catch(() => null);
    if (answer?.data) return answer.data;
    assert(answer?.status !== 403, "credits");
    await wait(answer?.status === 429 ? 5_000 : 1_000);
  }
  throw new Error(`part ${part} never arrived`);
};
const keep = (part: Part) => {
  spent += part.spent;
  if (part.text) lines.push(part.text);
};

const twin = sound(0, "slow:1500", 240_000);
const twins = await Promise.all(Array.from({ length: 6 }, () => send(0, twin)));
assert(twins.every(({ data }) => data?.text === spoken(0) && data.spent === 1));
keep(twins[0].data as Part);
assert.equal(listeners(spoken(0)).length, 1);
assert.equal(credits(), before.credits - 1);
console.log("six at once: heard once, charged once");

const cut = sound(1, "slow:2500", 240_000);
await assert.rejects(send(1, cut, AbortSignal.timeout(900)));
keep(await until(1, cut));
assert.equal(credits(), before.credits - 2);
console.log("connection lost while waiting: charged once");

keep(await until(2, sound(2, "silent", 240_000)));
assert.equal(credits(), before.credits - 2);
keep(await until(3, sound(3, "fail:3", 240_000)));
assert.equal(credits(), before.credits - 3);
console.log("silence is free, a failed part is charged after it is heard");

const lost = sound(4, "slow:6000", 240_000);
const dying = send(4, lost).catch(() => null);
await wait(2_500);
const [busy] = listeners(spoken(4));
assert(busy);
assert.equal(credits(), before.credits - 4);
docker("kill", busy);
await dying;
const died = Date.now();
keep(await until(4, lost));
assert.equal(credits(), before.credits - 4);
docker("start", busy);
console.log(
  `server killed in the middle: charged once, back in ${Math.round((Date.now() - died) / 1_000)} s`,
);

const minutes = Number(process.env.MEETING_MINUTES ?? 60);
for (let part = 5; part < minutes; part += 1) {
  const audio = sound(part, part % 9 === 0 ? "slow:1200" : "", 240_000);
  if (part % 9 === 0)
    await send(part, audio, AbortSignal.timeout(500)).catch(() => null);
  keep(await until(part, audio));
}
assert.equal(lines.length, minutes - 1);
assert.deepEqual(
  lines,
  Array.from({ length: minutes }, (_, part) => spoken(part)).filter(
    (_, part) => part !== 2,
  ),
);
assert.equal(spent, minutes - 1);
assert.equal(credits(), before.credits - spent);
assert.equal(entries() - before.entries, spent);
console.log(
  `${minutes} parts: every line in order, ${spent} credits, once each`,
);
