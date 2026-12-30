/* Run with Node 24 and the existing local backend dependencies. No packages, DB or provider needed. */
"use strict";
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { createRequire } = require("node:module");
const net = require("node:net");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const fs = require("node:fs");
const os = require("node:os");
const tempNames = ["TEMP", "TMP", "TMPDIR", "V8_COMPILE_CACHE_CACHE_DIR"];
const labEnv = {
  NODE_ENV: "test", GENYXO_PROXY_SMOKE_CHILD: "yes",
  NODE_DISABLE_COMPILE_CACHE: "1", DISABLE_V8_COMPILE_CACHE: "1",
};

const cli = process.argv.slice(2);
assert.ok(cli.every(arg => ["--clean-fixture-child", "--workload-100x5"].includes(arg)) &&
  new Set(cli).size === cli.length, "Use --workload-100x5 or no option");
const fullWorkload = cli.includes("--workload-100x5");
if (!cli.includes("--clean-fixture-child")) {
  const tempRoot = fs.realpathSync(os.tmpdir());
  const workspace = fs.realpathSync(path.resolve(__dirname, "../../../.."));
  const relative = path.relative(workspace, tempRoot);
  assert.ok(relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative),
    "The OS temp directory must be outside the checkout");
  const scratch = fs.realpathSync(fs.mkdtempSync(path.join(tempRoot, "genyxo-proxy-smoke-")));
  assert.equal(path.dirname(scratch), tempRoot);
  let run;
  try {
    run = spawnSync(process.execPath, [__filename, "--clean-fixture-child", ...cli], {
      env: { ...labEnv, ...Object.fromEntries(tempNames.map(name => [name, scratch])) },
      stdio: "inherit",
      timeout: fullWorkload ? 65_000 : 45_000,
      windowsHide: true,
    });
  } finally {
    fs.rmdirSync(scratch); // only the newly created, verified empty directory; no recursive cleanup
  }
  if (run.error) throw run.error;
  process.exit(run.status ?? 1);
}
// Windows may supply OS environment names even with an explicit env.
const allowed = [...Object.keys(labEnv), ...tempNames].sort();
for (const name of Object.keys(process.env)) {
  if (!allowed.includes(name)) delete process.env[name];
}
assert.deepEqual(Object.keys(process.env).sort(), allowed);
for (const [name, value] of Object.entries(labEnv)) assert.equal(process.env[name], value);
assert.ok(path.isAbsolute(process.env.TEMP));
for (const name of tempNames) assert.equal(process.env[name], process.env.TEMP);

// A second fence in the clean child: allow only TCP connections to the freshly
// bound fixture; no external URL, local DB, proxy, preloaded module or provider.
const socketConnect = net.Socket.prototype.connect;
let fixturePort;
net.Socket.prototype.connect = function (...args) {
  const destination = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (!fixturePort || destination?.host !== "127.0.0.1" || Number(destination.port) !== fixturePort)
    throw new Error("fixture blocked a non-lab socket");
  return Reflect.apply(socketConnect, this, args);
};
assert.throws(() => new net.Socket().connect({ host: "192.0.2.1", port: 80 }), /blocked/);

const repo = path.resolve(__dirname, "../../../..");
const root = path.join(repo, "apps/backend");
const use = createRequire(path.join(root, "package.json"));
use("reflect-metadata");
use("ts-node").register({ project: path.join(root, "tsconfig.json"), transpileOnly: true });
const removeAliases = use("tsconfig-paths").register({
  baseUrl: repo,
  paths: {
    "@/shared/server/backend-proxy": ["apps/web/src/fsd/shared/server/backend-proxy.ts"],
    "@/shared/config/site": ["apps/web/src/fsd/shared/config/site.ts"],
  },
});
const { POST } = require(path.join(repo, "apps/web/app/api/[[...path]]/route.ts"));
const { proxyBackendRequest } = require(path.join(repo, "apps/web/src/fsd/shared/server/backend-proxy.ts"));
assert.equal(POST, proxyBackendRequest);
const { Test } = use("@nestjs/testing");
const { FastifyAdapter } = use("@nestjs/platform-fastify");
const { ConfigService } = use("@nestjs/config");
const { ConflictException, ForbiddenException, ValidationPipe } = use("@nestjs/common");
const { JwtService } = use("@nestjs/jwt");
const { ChatController } = use("./src/chat/chat.controller.ts");
const { ChatService } = use("./src/chat/chat.service.ts");
const { UsersService } = use("./src/users/users.service.ts");
const { FalService } = use("./src/chat/fal.service.ts");
const { PricingService } = use("./src/chat/pricing.service.ts");
const { WorkspaceService } = use("./src/chat/workspace/workspace.service.ts");
const { JwtStrategy } = use("./src/auth/jwt.strategy.ts");
const { sessionMarker } = use("./src/auth/session-cookie.ts");

const good = 7001, insufficient = 7002;
const secret = "genyxo-loopback-only-public-test-secret";
const model = "synthetic-text-only";
const benchPaid = "synthetic-bench-paid", benchFree = "synthetic-bench-free";
const siteOrigin = "http://127.0.0.1:31005"; // Request URL only; no listener at this origin.
const event = value => Buffer.from("data: " + JSON.stringify(value) + "\n\n");
const conversation = event({ status: "conversation", conversationId: 41 });
const tokenText = "Total 🧪";
const token = event({ token: tokenText, conversationId: 41 });
const done = event({ status: "done", messageId: 101, creditBalance: 7 });
const split = token.indexOf(Buffer.from("🧪")) + 1;
const prefix = Buffer.concat([conversation, token.subarray(0, split)]);
const expected = Buffer.concat([conversation, token, done]);

const releases = new Map();
for (const name of ["terminal", "broken"]) {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  releases.set(name, { gate, release });
}
const records = new Map();
const claims = [];
const verified = [];
const charges = [];
const turns = [];
const inbound = [];
const benchAccounts = new Map();
const benchJobs = new Map();
const scopeKey = (userId, requestId) => userId + ":" + requestId;

function signed(userId) {
  return new JwtService({ secret }).sign({ sub: userId, sessionVersion: 1 }, { expiresIn: "1m" });
}
function fetchViaRoute(message, clientRequestId, options = {}) {
  const auth = options.auth === false ? {} : {
    cookie: "gx_session=" + signed(options.userId ?? good),
    authorization: "Bearer " + sessionMarker(options.userId ?? good),
  };
  return POST(new Request(siteOrigin + "/api/chat/stream?fixture=transport", {
    method: "POST",
    headers: {
      accept: "text/event-stream", "content-type": "application/json",
      host: new URL(siteOrigin).host, "x-request-id": options.requestId ?? "transport-" + clientRequestId,
      "x-forwarded-host": "spoof.invalid", "x-real-ip": "192.0.2.3",
      origin: options.origin ?? siteOrigin,
      ...auth,
    },
    body: JSON.stringify({ message, model: options.model ?? model, clientRequestId, ...options.extra }),
    signal: AbortSignal.timeout(7_000),
  }));
}
function assertSse(response) {
  // The actual @Post has no @HttpCode override: Nest forwards default 201.
  assert.equal(response.status, 201);
  assert.match(response.headers.get("content-type"), /^text\/event-stream\b/);
  assert.equal(response.headers.get("cache-control"), "no-cache, no-transform");
  assert.equal(response.headers.has("connection"), false);
}
function parseFrames(bytes) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  assert.ok(text.endsWith("\n\n"));
  return text.trimEnd().split("\n\n").map(line => {
    assert.ok(line.startsWith("data: "));
    return JSON.parse(line.slice(6));
  });
}
async function readPrefix(reader, count) {
  const chunks = [];
  let length = 0;
  while (length < count) {
    const chunk = await reader.read();
    assert.equal(chunk.done, false);
    chunks.push(Buffer.from(chunk.value));
    length += chunk.value.byteLength;
  }
  return chunks;
}

async function runTransportWorkload() {
  const benchmark = pathToFileURL(path.join(repo, "docs/desktop/bench/bench.mjs"));
  const { SEED, workload } = await import(benchmark.href);
  const input = workload(100, SEED);
  assert.equal(input.length, 500);
  assert.equal(new Set(input.map(task => task.task)).size, 500);
  const jobs = input.map((task, index) => {
    assert.match(task.profile, /^U(?:0[0-9]{2}|100)$/);
    assert.equal(task.task.slice(0, -3), task.profile);
    assert.match(task.task, /\/T[1-5]$/);
    const profile = Number(task.profile.slice(1));
    assert.ok(profile >= 1 && profile <= 100);
    const userId = 8000 + profile, conversationId = 10000 + profile;
    // Deliberate reuse: all 100 owners share the same 5 idempotency keys.
    // The request header is still distinct per logical task.
    const id = "fixture-bench-" + task.task.split("/")[1];
    const key = scopeKey(userId, id);
    assert.ok(!benchJobs.has(key));
    const cost = task.fakeCost;
    assert.equal(cost, task.type === "C" ? 1 : 0);
    const job = {
      userId, conversationId, id, key, cost, messageId: 20001 + index,
      requestId: "transport-bench-" + task.task.replace("/", "-"),
      message: JSON.stringify(task), model: cost ? benchPaid : benchFree,
      reply: "fixture " + task.task + " " + task.card + " 🧪",
    };
    benchAccounts.set(userId, { conversationId, profile: task.profile });
    benchJobs.set(key, job);
    return job;
  });
  assert.equal(benchAccounts.size, 100);
  assert.equal(new Set(jobs.map(j => j.id)).size, 5);
  assert.equal(new Set(jobs.map(j => j.requestId)).size, 500);
  assert.deepEqual(["C", "D", "K"].map(type => input.filter(row => row.type === type).length), [200, 200, 100]);

  const request = (job, options = {}) => fetchViaRoute(job.message, job.id, {
    userId: job.userId, model: job.model, requestId: job.requestId,
    extra: { conversationId: job.conversationId }, ...options,
  });
  const readJob = async (job, response) => {
    assertSse(response);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.deepEqual(parseFrames(bytes), [
      { status: "conversation", conversationId: job.conversationId },
      { token: job.reply, conversationId: job.conversationId },
      { status: "done", messageId: job.messageId, creditBalance: 7 },
    ]);
    return bytes;
  };

  const lanes = 8;
  const results = new Map();
  let cursor = 0, active = 0, peak = 0, firstFailure;
  async function lane() {
    while (!firstFailure && cursor < jobs.length) {
      const job = jobs[cursor++];
      active++;
      peak = Math.max(peak, active);
      try {
        const body = await readJob(job, await request(job));
        assert.ok(!results.has(job.key));
        results.set(job.key, body);
      } catch (error) {
        firstFailure ??= error;
      } finally {
        active--;
      }
    }
  }
  await Promise.all(Array.from({ length: lanes }, () => lane()));
  if (firstFailure) throw firstFailure;
  assert.equal(active, 0);
  assert.equal(peak, lanes);
  assert.equal(results.size, 500);
  assert.equal(records.size, 500);
  assert.equal(verified.length, 500);
  assert.equal(claims.length, 500);
  assert.equal(turns.length, 500);
  assert.equal(inbound.length, 500);
  const canonicalScope = new Set(jobs.map(j => j.key));
  for (const history of [claims, turns])
    assert.deepEqual(new Set(history.map(row => scopeKey(row.userId, row.id))), canonicalScope);
  assert.deepEqual(new Set(inbound.map(row => row.id)), new Set(jobs.map(j => j.requestId)));
  for (const row of inbound) {
    assert.equal(row.method, "POST");
    assert.equal(row.path, "/chat/stream?fixture=transport");
    assert.equal(row.forwardedHost, new URL(siteOrigin).host);
    assert.equal(row.incomingRealIp, undefined);
  }
  assert.equal(charges.length, 200);
  const deductions = new Map();
  for (const { id, cost } of charges) {
    assert.equal(cost, 1);
    deductions.set(id, (deductions.get(id) ?? 0) + 1);
  }
  for (const id of benchAccounts.keys()) assert.equal(deductions.get(id), 2);

  const [one, two] = jobs;
  assert.equal(one.id, two.id);
  assert.notEqual(one.userId, two.userId);
  for (const job of [one, two]) {
    const response = await request(job, { requestId: job.requestId + "-replay" });
    assert.deepEqual(await readJob(job, response), results.get(job.key));
  }
  // An authenticated fixture user may not use the other fixture conversation.
  const foreign = await request(one, { userId: two.userId, requestId: one.requestId + "-foreign" });
  assert.equal(foreign.status, 403);
  await foreign.text();
  // Same common key and own conversation, but another account's input is not a replay.
  const conflict = await request(one, { userId: two.userId, requestId: one.requestId + "-conflict",
    extra: { conversationId: two.conversationId } });
  assert.equal(conflict.status, 409);
  await conflict.text();
  assert.equal(turns.length, 500);
  assert.equal(charges.length, 200);
  assert.equal(records.size, 500);
  assert.equal(inbound.length, 504);
  assert.equal(claims.length, 503);
  assert.equal(verified.length, 504);
  assert.equal(new Set(inbound.map(row => row.id)).size, 504);
  console.log("PASS 100 synthetic accounts × 5 catalog requests = 500 terminal SSE responses; 8 lanes, drained");
  console.log("PASS 4 scope/replay follow-ups; 500 start calls, 500 scoped fixture rows, 200 virtual credit deductions");
  console.log("LIMIT loopback transport with inert dependencies; no real workload, ledger or performance target");
}


async function main() {
  const testModule = await Test.createTestingModule({
    controllers: [ChatController],
    providers: [
      JwtStrategy,
      { provide: ConfigService, useValue: { get: key => key === "JWT_SECRET" ? secret : undefined } },
      { provide: FalService, useValue: Object.freeze({}) },
      { provide: PricingService, useValue: {
        getModelConfig: id => ({
          [model]: { cost: 2 }, [benchPaid]: { cost: 1 }, [benchFree]: { cost: 0 },
        })[id],
      } },
      { provide: UsersService, useValue: {
        findAuthUserById: async id => [good, insufficient].includes(id) || benchAccounts.has(id)
          ? { id, email: "fixture@example.invalid", role: "user" } : null,
        getSessionVersion: async () => 1,
        verifySession: async (id, jwt) => {
          assert.equal(new JwtService({ secret }).verify(jwt).sub, id);
          verified.push(id);
          return "local-fixture-session";
        },
        deductCredits: async (id, cost) => { charges.push({ id, cost }); return id !== insufficient; },
      } },
      { provide: WorkspaceService, useValue: {
        validateChatInput: async (userId, dto) => {
          const account = benchAccounts.get(userId);
          if (account && account.conversationId !== dto.conversationId)
            throw new ForbiddenException("Conversation is not owned by this fixture account");
        },
        claimRequest: async (userId, id, dto) => {
          claims.push({ userId, id, message: dto.message });
          const prior = records.get(scopeKey(userId, id));
          if (prior?.message === dto.message) return { replay: prior.result };
          if (prior) throw new ConflictException("This clientRequestId belongs to a different request");
          return { replay: null };
        },
        failRequest: async () => {},
      } },
      { provide: ChatService, useValue: {
        processStreamingMessage: async (userId, message, selectedModel, _conv, cost, _files, res, _project, _preset, id) => {
          if (benchAccounts.has(userId)) {
            const job = benchJobs.get(scopeKey(userId, id));
            assert.ok(job, "Unknown scoped bench job");
            assert.deepEqual({ userId, id, conversationId: _conv, message, selectedModel, cost },
              { userId: job.userId, id: job.id, conversationId: job.conversationId,
                message: job.message, selectedModel: job.model, cost: job.cost });
            turns.push({ userId, id, message, selectedModel, cost });
            const result = { conversationId: _conv, messageId: job.messageId, botReply: job.reply, creditsLeft: 7 };
            res.write(event({ status: "conversation", conversationId: _conv }));
            await new Promise(resolve => setImmediate(resolve));
            records.set(scopeKey(userId, id), { message, result });
            res.end(Buffer.concat([
              event({ token: job.reply, conversationId: _conv }),
              event({ status: "done", messageId: job.messageId, creditBalance: 7 }),
            ]));
            return;
          }
          turns.push({ userId, id, message, selectedModel, cost });
          switch (message) {
            case "terminal":
              res.write(prefix);
              await releases.get(message).gate;
              records.set(scopeKey(userId, id), { message, result: { conversationId: 41, messageId: 101, botReply: tokenText, creditsLeft: 7 } });
              res.end(Buffer.concat([token.subarray(split), done]));
              break;
            case "truncated":
              res.end(prefix);
              break;
            case "broken":
              res.write(prefix);
              await releases.get(message).gate;
              res.destroy();
              break;
            default:
              throw new Error("unrecognised fixture turn");
          }
        },
      } },
    ],
  }).compile();
  const app = testModule.createNestApplication(new FastifyAdapter({ logger: false, forceCloseConnections: true }), { logger: false });
  try {
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true, forbidNonWhitelisted: true, transform: true,
      transformOptions: { enableImplicitConversion: true }, stopAtFirstError: true,
    }));
    app.getHttpAdapter().getInstance().addHook("onRequest", (request, _reply, next) => {
      inbound.push({ method: request.method, path: request.url,
        id: request.headers["x-request-id"], forwardedHost: request.headers["x-forwarded-host"],
        incomingRealIp: request.headers["x-real-ip"] });
      next();
    });
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address();
    assert.equal(address.address, "127.0.0.1");
    fixturePort = address.port;
    process.env.BACKEND_URL = "http://127.0.0.1:" + fixturePort;
    if (fullWorkload) {
      await runTransportWorkload();
      return;
    }

    const noSession = await fetchViaRoute("terminal", "proxy-noauth", { auth: false });
    assert.equal(noSession.status, 401);
    await noSession.text();
    const foreignOrigin = await fetchViaRoute("terminal", "proxy-origin", { origin: "https://foreign.invalid" });
    assert.equal(foreignOrigin.status, 401);
    await foreignOrigin.text();
    const badDto = await fetchViaRoute("terminal", "bad!", {});
    assert.equal(badDto.status, 400);
    await badDto.text();
    const noCredits = await fetchViaRoute("terminal", "proxy-poor1", { userId: insufficient });
    assert.equal(noCredits.status, 403);
    await noCredits.text();
    assert.equal(turns.length, 0);

    const response = await fetchViaRoute("terminal", "proxy-terminal1");
    assertSse(response);
    assert.equal(response.headers.get("x-accel-buffering"), "no");
    const streamReader = response.body.getReader();
    // Gate stays shut until actual bytes through the proxy have been observed.
    // The first emitted chunk ends inside a four-byte emoji, not at a JS string boundary.
    const first = await readPrefix(streamReader, prefix.length);
    assert.deepEqual(Buffer.concat(first), prefix);
    releases.get("terminal").release();
    for (;;) {
      const chunk = await streamReader.read();
      if (chunk.done) break;
      first.push(Buffer.from(chunk.value));
    }
    const complete = Buffer.concat(first);
    assert.deepEqual(complete, expected);
    assert.deepEqual(parseFrames(complete), [
      { status: "conversation", conversationId: 41 }, { token: tokenText, conversationId: 41 },
      { status: "done", messageId: 101, creditBalance: 7 },
    ]);
    assert.deepEqual(turns.at(-1), { userId: good, id: "proxy-terminal1", message: "terminal", selectedModel: model, cost: 2 });
    assert.deepEqual(inbound.at(-1), { method: "POST", path: "/chat/stream?fixture=transport",
      id: "transport-proxy-terminal1", forwardedHost: new URL(siteOrigin).host, incomingRealIp: undefined });

    const chargeCount = charges.length, turnCount = turns.length;
    const replay = await fetchViaRoute("terminal", "proxy-terminal1");
    assertSse(replay);
    assert.deepEqual(Buffer.from(await replay.arrayBuffer()), expected);
    const conflict = await fetchViaRoute("changed", "proxy-terminal1");
    assert.equal(conflict.status, 409);
    await conflict.text();
    assert.equal(charges.length, chargeCount);
    assert.equal(turns.length, turnCount);

    const truncated = await fetchViaRoute("truncated", "proxy-early-eof");
    assertSse(truncated);
    const short = Buffer.from(await truncated.arrayBuffer());
    assert.deepEqual(short, prefix);
    assert.throws(() => parseFrames(short), TypeError);
    assert.equal(short.includes(done), false);

    const broken = await fetchViaRoute("broken", "proxy-broken-socket");
    assertSse(broken);
    const brokenReader = broken.body.getReader();
    assert.deepEqual(Buffer.concat(await readPrefix(brokenReader, prefix.length)), prefix);
    releases.get("broken").release();
    await assert.rejects(() => brokenReader.read(), TypeError);

    assert.deepEqual(turns.map(t => t.id), ["proxy-terminal1", "proxy-early-eof", "proxy-broken-socket"]);
    assert.deepEqual(charges.map(c => c.id), [insufficient, good, good, good]);
    assert.deepEqual(claims.filter(c => c.id === "proxy-terminal1").map(c => c.message), ["terminal", "terminal", "changed"]);
    assert.ok(verified.includes(good));
    console.log("PASS actual route POST → real proxy → loopback Nest/Fastify controller + JWT strategy");
    console.log("PASS pre-terminal streaming, exact bytes across split UTF-8, fixture replay and 401/400/403/409");
    console.log("PASS graceful EOF inside UTF-8 and broken socket preserve partial data without inventing done");
    console.log("LIMIT fixture users, workspace, model and credits; no AppModule, real Account store, provider, ledger or Next ingress");
  } finally {
    for (const { release } of releases.values()) release();
    await app.close();
    removeAliases();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
