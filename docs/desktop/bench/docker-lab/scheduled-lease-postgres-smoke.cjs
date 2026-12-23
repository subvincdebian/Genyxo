// Offline P15 lease smoke over real TypeORM + PostgreSQL. See --pack below.
// Do not run against an existing database: the fixture creates a synthetic table.
// Runner: disposable no-port PostgreSQL plus a disposable Node/backend image in
// its network namespace. Set P15_SMOKE_PASSWORD only for these two processes.
const assert = require("node:assert/strict");

if (process.argv.includes("--pack")) {
  const fs = require("node:fs");
  const path = require("node:path");
  const ts = require(path.resolve("node_modules/typescript"));
  const root = "apps/backend/src/chat";
  const files = {
    service: root + "/scheduled/scheduled.service.ts",
    schedule: root + "/scheduled/schedule.ts",
    entity: root + "/workspace/workspace-record.entity.ts",
  };
  const encoded = Object.fromEntries(Object.entries(files).map(([key, fileName]) => {
    const result = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
      fileName,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        experimentalDecorators: true,
        emitDecoratorMetadata: true,
      },
      reportDiagnostics: true,
    });
    assert.equal(result.diagnostics?.length || 0, 0);
    return [key, Buffer.from(result.outputText, "utf8").toString("base64")];
  }));
  process.stdout.write("const SMOKE_SOURCES = " + JSON.stringify(encoded) + ";\n" +
    fs.readFileSync(__filename, "utf8"));
} else {
  require("reflect-metadata");
  const { DataSource } = require("typeorm");
  const { setTimeout: wait } = require("node:timers/promises");

  function load(key, resolver) {
    const exports = {};
    const source = Buffer.from(SMOKE_SOURCES[key], "base64").toString("utf8");
    new Function("exports", "require", source)(exports, resolver);
    return exports;
  }
  const { WorkspaceRecord } = load("entity", require);
  const schedule = load("schedule", require);
  class InertToken {}
  const dependencies = new Map([
    ["../workspace/workspace-record.entity", { WorkspaceRecord }],
    ["../conversation.entity", { Conversation: InertToken }],
    ["../../users/users.service", { UsersService: InertToken }],
    ["../../notifications/notifications.service", { NotificationsService: InertToken }],
    ["../pricing.service", { PricingService: InertToken }],
    ["../chat-runtime", { resolveChatRuntime: (runtime) => runtime }],
    ["../../temporal/temporal.service", { TemporalService: InertToken }],
    ["./schedule", schedule],
  ]);
  const { ScheduledService } = load("service", (id) => {
    if (dependencies.has(id)) return dependencies.get(id);
    assert.ok(["crypto", "stream", "typeorm", "@nestjs/common", "@nestjs/core", "@nestjs/typeorm"].includes(id), id);
    return require(id);
  });
  const gate = () => Promise.withResolvers();
  async function until(check, label) {
    for (let i = 0; i < 200; i++) {
      if (check()) return;
      await wait(20);
    }
    throw new Error("Timed out: " + label);
  }
  const queryLog = [];
  const logger = {
    logQuery(query) { if (/\bFOR UPDATE\b/i.test(query)) queryLog.push(query); },
    logQueryError() {}, logQuerySlow() {}, logSchemaBuild() {}, logMigration() {}, log() {},
  };
  function fixture(repo, count) {
    return repo.save(repo.create({
      userId: 41815,
      kind: "task",
      recordKey: "synthetic-lease-" + count,
      data: {
        title: "Synthetic only", prompt: "Inert fixture",
        status: "active", model: "not-a-provider",
        timezone: "UTC", schedule: { repeat: "daily", date: "2090-01-01", time: "08:00" },
        conversationId: 77, nextRunAt: null,
      },
    }));
  }
  (async () => {
    assert.equal(process.env.NODE_ENV, "test");
    assert.match(process.env.P15_SMOKE_PASSWORD, /^[0-9a-f]{32}$/i);
    const db = new DataSource({
      type: "postgres", host: "127.0.0.1", port: 5432,
      username: "genyxo_fixture", password: process.env.P15_SMOKE_PASSWORD,
      database: "genyxo_lease_smoke", entities: [WorkspaceRecord], logger,
      synchronize: false,
    });
    await db.initialize();
    try {
      const info = await db.query("SELECT current_database() AS name, version()");
      assert.equal(info[0].name, "genyxo_lease_smoke");
      assert.match(info[0].version, /^PostgreSQL 16\./);
      assert.equal((await db.query("SELECT to_regclass('public.chat_workspace_records') AS existing"))[0].existing, null);
      await db.synchronize();
      const repo = db.getRepository(WorkspaceRecord);
      let charges = 0;
      let notices = 0;
      let providerStarts = 0;
      let waits = [];
      const users = { async deductCredits(userId, cost) {
        assert.equal(userId, 41815);
        assert.equal(cost, 1);
        charges++;
        return true;
      } };
      const pricing = { getModelConfig() { return { cost: 1 }; } };
      const conversations = { async findOne() { return { id: 77 }; } };
      const noticesSink = { async notify() { notices++; } };
      const runtime = { async processStreamingMessage(...args) {
        assert.equal(args[0], 41815);
        assert.equal(args[2], "not-a-provider");
        const pending = waits[providerStarts++];
        assert.ok(pending);
        await pending.promise;
        args[6].write("data: {\"token\":\"inert\"}\n\n");
      } };
      const service = () => new ScheduledService(repo, conversations, users, pricing, runtime, noticesSink);
      const inserted = await fixture(repo, 1);
      const locker = db.createQueryRunner();
      waits = [gate()];
      const starts = queryLog.length;
      let a, b;
      try {
        await locker.connect();
        await locker.startTransaction("READ COMMITTED");
        await locker.manager.getRepository(WorkspaceRecord).findOne({
          where: { id: inserted.id }, lock: { mode: "pessimistic_write" },
        });
        a = service().run(inserted, true);
        b = service().run(inserted, true);
        await until(() => queryLog.length >= starts + 3, "both service transactions attempted the row lock");
        assert.equal(providerStarts, 0);
        assert.equal(charges, 0);
        await locker.commitTransaction();
        await Promise.race([a, b]); // One claimant returns while the inert winner is still blocked.
        await until(() => providerStarts === 1, "one claimant entered the stub");
        assert.equal(providerStarts, 1);
        assert.equal(charges, 1);
      } finally {
        waits[0].resolve();
        if (locker.isTransactionActive) await locker.rollbackTransaction();
        await locker.release();
      }
      await Promise.all([a, b]);
      assert.equal(providerStarts, 1);
      assert.equal(notices, 1);
      const settled = await repo.findOneByOrFail({ id: inserted.id });
      assert.equal(settled.data.runs, 1);
      assert.equal(settled.data.lastError, null);

      const row = await fixture(repo, 2);
      waits.push(gate(), gate());
      const old = service().run(row, true);
      await until(() => providerStarts === 2, "old lease entered stubbed runtime");
      const oldRow = await repo.findOneByOrFail({ id: row.id });
      const originalStart = oldRow.data.runningSince;
      assert.match(oldRow.data.runningLease, /^[0-9a-f-]{36}$/);
      oldRow.data.runningSince = new Date(Date.now() - 20 * 60_000).toISOString();
      await repo.save(oldRow);
      const next = service().run(row, true);
      await until(() => providerStarts === 3, "successor reclaimed stale row");
      let successor = await repo.findOneByOrFail({ id: row.id });
      assert.notEqual(successor.data.runningLease, oldRow.data.runningLease);
      const nextStarted = successor.data.runningSince;
      const nextLease = successor.data.runningLease;

      // Isolate UUID fencing: keep the old timestamp during old finalization,
      // so a timestamp comparison alone would wrongly accept the old result.
      successor.data.runningSince = originalStart;
      await repo.save(successor);
      waits[1].resolve();
      await old;
      successor = await repo.findOneByOrFail({ id: row.id });
      assert.equal(successor.data.runningSince, originalStart);
      assert.equal(successor.data.runningLease, nextLease);
      assert.equal(successor.data.runs, undefined);
      assert.equal(notices, 1);

      successor.data.runningSince = nextStarted;
      await repo.save(successor);
      waits[2].resolve();
      await next;
      const final = await repo.findOneByOrFail({ id: row.id });
      assert.equal(final.data.runningSince, null);
      assert.equal(final.data.runningLease, undefined);
      assert.equal(final.data.runs, 1);
      assert.equal(final.data.lastError, null);
      assert.equal(notices, 2);

      await service().run({ ...row, userId: row.userId + 1 }, true);
      assert.equal(providerStarts, 3);
      assert.equal(charges, 3);
      console.log("PASS PostgreSQL 16: actual ScheduledService + TypeORM, serialized same-owner claim, stale UUID fence, correct finalization and owner scope; external effects stubbed.");
    } finally {
      await db.destroy();
    }
  })().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
