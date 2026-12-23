// The PowerShell runner pipes the current service build before this file.
"use strict";
require("reflect-metadata");
const assert = require("node:assert/strict");
const { randomInt, randomUUID } = require("node:crypto");
const { createRequire } = require("node:module");
const { DataSource } = require("typeorm");
const backendRequire = createRequire(
  "/app/apps/backend/dist/chat/scheduled/scheduled.service.js",
);
const { WorkspaceRecord } = backendRequire(
  "../workspace/workspace-record.entity",
);
const { Conversation } = backendRequire("../conversation.entity");

function loadScheduledService() {
  const blocked = (name) => () => {
    throw new Error("Unexpected external dependency: " + name);
  };
  const stubs = {
    "../workspace/workspace-record.entity": { WorkspaceRecord },
    "../conversation.entity": { Conversation },
    "../../users/users.service": { UsersService: class {} },
    "../../notifications/notifications.service": {
      NotificationsService: class {},
    },
    "../pricing.service": { PricingService: class {} },
    "../chat-runtime": { resolveChatRuntime: (fixture) => fixture.chat },
    "../../temporal/temporal.service": {
      TemporalService: class {},
      assertTemporalScheduleSupported: blocked("Temporal calendar"),
    },
  };
  const allowed = new Set([
    "./schedule",
    "@nestjs/common",
    "@nestjs/core",
    "@nestjs/typeorm",
    "typeorm",
    "crypto",
    "stream",
  ]);
  const output = {};
  const requireService = (name) => {
    if (Object.hasOwn(stubs, name)) return stubs[name];
    if (allowed.has(name)) return backendRequire(name);
    return blocked(name)();
  };
  new Function(
    "exports",
    "require",
    Buffer.from(compiledScheduledService, "base64").toString("utf8"),
  )(output, requireService);
  return output.ScheduledService;
}

function gate() {
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

async function timely(promise, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Timed out: " + label)),
          10_000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

(async () => {
  const e = process.env;
  assert.equal(e.NODE_ENV, "test");
  assert.equal(e.DB_TYPE, "mysql");
  assert.equal(e.MYSQLHOST, "mysql");
  assert.equal(e.MYSQLDATABASE, "genyxo_desktop_lab");
  const options = {
    type: "mysql",
    host: "mysql",
    port: 3306,
    username: e.MYSQLUSER,
    password: e.MYSQLPASSWORD,
    database: "genyxo_desktop_lab",
    entities: [WorkspaceRecord],
    synchronize: false,
    migrationsRun: false,
    logging: false,
    poolSize: 4,
  };
  const a = new DataSource(options);
  const b = new DataSource(options);
  const owner = randomInt(1_000_000_000, 2_000_000_000);
  const ownedKeys = [];
  const ScheduledService = loadScheduledService();
  try {
    await a.initialize();
    await b.initialize();
    const [actual] = await a.query(
      "SELECT DATABASE() AS lab, VERSION() AS version",
    );
    assert.equal(actual.lab, "genyxo_desktop_lab");
    assert.match(actual.version, /^8\.4\./);
    const [table] = await a.query(
      "SELECT ENGINE AS engine FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name=?",
      ["chat_workspace_records"],
    );
    assert.equal(table.engine, "InnoDB");
    const repoA = a.getRepository(WorkspaceRecord);
    const repoB = b.getRepository(WorkspaceRecord);
    async function fixture(suffix) {
      const scoped = {
        userId: owner,
        kind: "task",
        recordKey: "lease-smoke-" + suffix + "-" + randomUUID(),
      };
      ownedKeys.push(scoped);
      const row = await repoA.save(
        repoA.create({
          ...scoped,
          data: {
            title: "Synthetic DB lease",
            prompt: "Never sent to a provider",
            schedule: { date: "2090-01-28", repeat: "daily", time: "10:00" },
            timezone: "UTC",
            status: "active",
            conversationId: 41,
            model: "synthetic-model",
            nextRunAt: null,
            runs: 0,
          },
        }),
      );
      return { row, where: { id: row.id, ...scoped } };
    }

    function runner(repo, counters, onRun = async () => {}) {
      const conversations = {
        async findOne({ where }) {
          assert.equal(where.id, 41);
          assert.equal(where.userId, owner);
          return { id: 41, publicId: "synthetic-conversation" };
        },
        async save() {
          throw new Error("Unexpected real conversation write");
        },
      };
      return new ScheduledService(
        repo,
        conversations,
        {
          async deductCredits(userId, cost) {
            assert.equal(userId, owner);
            assert.equal(cost, 1);
            counters.credits++;
            return true;
          },
        },
        { getModelConfig: () => ({ cost: 1 }) },
        {
          chat: {
            async processStreamingMessage(
              userId,
              prompt,
              _model,
              conversationId,
              _cost,
              _tools,
              sink,
            ) {
              assert.equal(userId, owner);
              assert.equal(prompt, "Never sent to a provider");
              assert.equal(conversationId, 41);
              counters.chat++;
              await onRun();
              sink.write('data: {"token":"synthetic"}\n\n');
            },
          },
        },
        {
          async notify(userId) {
            assert.equal(userId, owner);
            counters.notify++;
          },
        },
      );
    }

    const counts = () => ({ credits: 0, chat: 0, notify: 0 });
    const race = await fixture("race");
    const raced = counts();
    const racingGate = gate();
    const started = gate();
    const hold = async () => {
      started.release();
      await racingGate.promise;
    };
    const first = runner(repoA, raced, hold);
    const second = runner(repoB, raced, hold);
    const racers = [first.run(race.row, true), second.run(race.row, true)];
    const settled = Promise.all(racers);
    // Observe rejects immediately, but report through await in the owning scope.
    void settled.catch(() => {});
    try {
      await timely(started.promise, "first runner reaches fake chat");
      await timely(
        Promise.race(racers),
        "competing runner returns before first finishes",
      );
      assert.deepEqual(raced, { credits: 1, chat: 1, notify: 0 });
      const live = await repoB.findOneByOrFail(race.where);
      assert.match(live.data.runningLease, /^[a-f0-9-]{36}$/);
      // A normal editor remains responsive while chat is held outside the DB transaction,
      // and must preserve the lease already recorded by the other DataSource.
      await timely(
        second.update(owner, race.row.id, { title: "Edited while running" }),
        "edit during run",
      );
      const edited = await repoB.findOneByOrFail(race.where);
      assert.equal(edited.data.runningLease, live.data.runningLease);
    } finally {
      racingGate.release();
      await timely(settled, "race runs settle");
    }
    assert.deepEqual(raced, { credits: 1, chat: 1, notify: 1 });
    const complete = await repoB.findOneByOrFail(race.where);
    assert.equal(complete.data.runningSince, null);
    assert.equal(complete.data.runningLease, undefined);
    assert.equal(complete.data.runs, 1);
    assert.equal(complete.data.title, "Edited while running");
    console.log(
      "PASS MySQL InnoDB: two independent sources race; one charge/chat/finalization, concurrent edit preserves lease",
    );

    const stale = await fixture("stale");
    const oldCall = counts();
    const newCall = counts();
    const oldEntered = gate();
    const newEntered = gate();
    const oldFinish = gate();
    const newFinish = gate();
    const older = runner(repoA, oldCall, async () => {
      oldEntered.release();
      await oldFinish.promise;
    });
    const successor = runner(repoB, newCall, async () => {
      newEntered.release();
      await newFinish.promise;
    });
    const oldRun = older.run(stale.row, true);
    void oldRun.catch(() => {});
    let newRun;
    try {
      await timely(oldEntered.promise, "old runner reaches fake chat");
      const oldLease = (await repoA.findOneByOrFail(stale.where)).data
        .runningLease;
      await b.transaction("READ COMMITTED", async (manager) => {
        const records = manager.getRepository(WorkspaceRecord);
        const row = await records.findOneOrFail({
          where: stale.where,
          lock: { mode: "pessimistic_write" },
        });
        assert.equal(row.data.runningLease, oldLease);
        row.data = { ...row.data, runningSince: "2020-01-01T00:00:00.000Z" };
        await records.save(row);
      });
      newRun = successor.run(stale.row, true);
      void newRun.catch(() => {});
      await timely(newEntered.promise, "second runner acquires stale lease");
      const taken = await repoB.findOneByOrFail(stale.where);
      assert.notEqual(taken.data.runningLease, oldLease);
      oldFinish.release();
      await timely(oldRun, "old finalization returns");
      const afterOld = await repoA.findOneByOrFail(stale.where);
      assert.equal(afterOld.data.runningLease, taken.data.runningLease);
      assert.equal(afterOld.data.runningSince, taken.data.runningSince);
      assert.equal(afterOld.data.lastRunAt, undefined);
      assert.equal(afterOld.data.runs, 0);
      assert.deepEqual(oldCall, { credits: 1, chat: 1, notify: 0 });
    } finally {
      oldFinish.release();
      newFinish.release();
      await timely(
        Promise.allSettled([oldRun, ...(newRun ? [newRun] : [])]),
        "stale test cleanup",
      );
    }
    await newRun;
    assert.deepEqual(newCall, { credits: 1, chat: 1, notify: 1 });
    assert.equal((await repoA.findOneByOrFail(stale.where)).data.runs, 1);
    console.log(
      "PASS MySQL InnoDB: stale takeover changes UUID; old run cannot clear successor lease or notify",
    );

    const paused = await fixture("late-paused");
    const latest = await repoB.findOneByOrFail(paused.where);
    latest.data = { ...latest.data, status: "paused" };
    await repoB.save(latest);
    const late = counts();
    const gated = runner(repoA, late);
    assert.equal(paused.row.data.status, "active");
    assert.equal(await gated.run(paused.row, true), "not-admitted");
    assert.deepEqual(late, { credits: 0, chat: 0, notify: 0 });
    assert.equal((await repoB.findOneByOrFail(paused.where)).data.runningLease, undefined);
    assert.equal(await gated.run(paused.row, false), "recorded");
    assert.deepEqual(late, { credits: 1, chat: 1, notify: 1 });
    assert.equal((await repoB.findOneByOrFail(paused.where)).data.status, "paused");
    console.log("PASS MySQL InnoDB: stale active delivery cannot start when fresh task is paused; explicit manual still starts");

    const fault = await fixture("rollback");
    const denied = counts();
    let staged = false;
    const failing = {
      manager: {
        transaction: (isolation, action) =>
          a.transaction(isolation, (manager) =>
            action({
              getRepository(entity) {
                assert.equal(entity, WorkspaceRecord);
                const real = manager.getRepository(entity);
                return {
                  findOne: (opts) => real.findOne(opts),
                  async save(row) {
                    await real.save(row);
                    const own = await real.findOneByOrFail(fault.where);
                    assert.match(own.data.runningLease, /^[a-f0-9-]{36}$/);
                    staged = true;
                    // Actual server error inside the same transaction; no persistent helper/trigger.
                    await real.insert({
                      userId: fault.where.userId,
                      kind: fault.where.kind,
                      recordKey: fault.where.recordKey,
                      data: { syntheticDuplicate: true },
                    });
                    throw new Error("Expected duplicate-key error");
                  },
                };
              },
            }),
          ),
      },
    };
    await assert.rejects(
      runner(failing, denied).run(fault.row, true),
      (err) =>
        err?.code === "ER_DUP_ENTRY" ||
        err?.driverError?.code === "ER_DUP_ENTRY",
    );
    assert.equal(staged, true);
    assert.deepEqual(denied, { credits: 0, chat: 0, notify: 0 });
    const unchanged = await repoB.findOneByOrFail(fault.where);
    assert.equal(unchanged.data.runningLease, undefined);
    assert.equal(unchanged.data.runningSince, undefined);
    assert.equal(unchanged.data.runs, 0);
    console.log(
      "PASS MySQL InnoDB: real duplicate-key failure rolls back staged lease; no fake payment/chat/notification",
    );
  } finally {
    try {
      if (a.isInitialized) {
        const records = a.getRepository(WorkspaceRecord);
        for (const key of ownedKeys) {
          const deleted = await records.delete(key);
          assert.ok(deleted.affected === 0 || deleted.affected === 1);
          assert.equal(await records.countBy(key), 0);
        }
        console.log("PASS cleanup: only this fixture scoped rows were removed");
      }
    } finally {
      for (const source of [b, a])
        if (source.isInitialized) await source.destroy();
    }
  }
})().catch((error) => {
  // Do not print driver messages, statements, config, datasets, or credentials.
  const label = error.code ?? error.driverError?.code ?? error.name;
  const location = (error.stack ?? "")
    .split("\n")
    .find((line) => /^\s*at \[stdin\]:[0-9]+/.test(line));
  console.error(
    "Disposable scheduled lease fixture failed: " +
      label +
      (location ? ": " + location.trim() : ""),
  );
  process.exitCode = 1;
});
