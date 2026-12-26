// Real PostgreSQL request-claim smoke. --pack compiles the current checkout's
// actual service and entity. The isolated container never boots AppModule.
const assert = require("node:assert/strict");

if (process.argv.includes("--pack")) {
  const fs = require("node:fs");
  const path = require("node:path");
  const ts = require(path.resolve("node_modules/typescript"));
  const base = "apps/backend/src/chat/workspace/";
  const inputs = {};
  for (const name of ["workspace.service", "workspace-record.entity"]) {
    const fileName = base + name + ".ts";
    const result = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
      fileName,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        experimentalDecorators: true,
        emitDecoratorMetadata: true,
        esModuleInterop: true,
      },
      reportDiagnostics: true,
    });
    assert.equal(result.diagnostics?.length || 0, 0);
    inputs[name] = Buffer.from(result.outputText, "utf8").toString("base64");
  }
  process.stdout.write("const CLAIM_SOURCES = " + JSON.stringify(inputs) + ";\n" +
    fs.readFileSync(__filename, "utf8"));
} else {
  require("reflect-metadata");
  const { ConflictException } = require("@nestjs/common");
  const { DataSource, QueryFailedError } = require("typeorm");
  const { ConfigService } = require("@nestjs/config");
  const timer = setTimeout(() => {
    console.error("Disposable PostgreSQL claim smoke timed out.");
    process.exit(1);
  }, 20000);
  timer.unref();

  function load(key, resolver) {
    const exports = {};
    const code = Buffer.from(CLAIM_SOURCES[key], "base64").toString("utf8");
    new Function("exports", "require", code)(exports, resolver);
    return exports;
  }
  class NotUsed {}
  const { WorkspaceRecord } = load("workspace-record.entity", require);
  const dependencies = new Map([
    ["./workspace-record.entity", { WorkspaceRecord }],
    ["../conversation.entity", { Conversation: NotUsed }],
    ["../project.entity", { ChatProject: NotUsed }],
    ["../library-item.entity", { ChatLibraryItem: NotUsed }],
    ["../message.entity", { Message: NotUsed }],
    ["../media/generated-media.entity", { GeneratedMedia: NotUsed }],
    // No network client, methods, provider keys, scheduler, or app routes.
    ["openai", NotUsed],
  ]);
  const { WorkspaceService } = load("workspace.service", id => {
    if (dependencies.has(id)) return dependencies.get(id);
    assert.ok(["crypto", "net", "typeorm", "@nestjs/common", "@nestjs/config", "@nestjs/typeorm"].includes(id), id);
    return require(id);
  });

  (async () => {
    assert.equal(process.env.NODE_ENV, "test");
    assert.match(process.env.GENYXO_REQUEST_CLAIM_PASSWORD, /^[0-9a-f]{32}$/u);
    const connect = {
      host:"127.0.0.1", port:5432,
      username:"genyxo_fixture", password:process.env.GENYXO_REQUEST_CLAIM_PASSWORD,
      database:"genyxo_claim_smoke",
    };
    // The second pool points to the same isolated DB: verify runner selection,
    // not actual replicated read lag. Logical stale-read cases live in Jest.
    const db = new DataSource({
      type:"postgres", replication:{ master:connect, slaves:[connect], defaultMode:"slave" },
      entities:[WorkspaceRecord], synchronize:false,
    });
    await db.initialize();
    try {
      const [info] = await db.query("SELECT current_database() AS name, version()");
      assert.equal(info.name, "genyxo_claim_smoke");
      assert.match(info.version, /^PostgreSQL 16\./);
      assert.equal((await db.query("SELECT to_regclass('public.chat_workspace_records') AS existing"))[0].existing, null);
      await db.synchronize();
      const [idx] = await db.query(
        "SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='chat_workspace_records' AND indexname=$1",
        ["UQ_workspace_owner_key"],
      );
      assert.match(idx.indexdef, /^CREATE UNIQUE INDEX .*\("userId", kind, "recordKey"\)$/u);
      const actualRunner = db.createQueryRunner.bind(db);
      const duplicateReads = [];
      db.createQueryRunner = mode => {
        const runner = actualRunner(mode);
        const query = runner.query.bind(runner);
        runner.query = (...args) => {
          if (/^SELECT .*chat_workspace_records/u.test(args[0])) {
            duplicateReads.push({ mode: runner.getReplicationMode(), params: args[1] });
          }
          return query(...args);
        };
        return runner;
      };
      const repo = db.getRepository(WorkspaceRecord);
      const service = new WorkspaceService(new ConfigService({}), null, null, repo, null, null);
      const owner = 441;
      const recordKey = "synthetic-pg-claim-01";
      const payload = { message:"offline synthetic test", model:"never-called" };
      const outcomes = await Promise.allSettled(Array.from({length: 6}, () =>
        service.claimRequest(owner, recordKey, payload)));
      assert.equal(outcomes.filter(result => result.status === "fulfilled" && result.value.replay === null).length, 1);
      assert.equal(outcomes.filter(result => result.status === "rejected" && result.reason instanceof ConflictException &&
        result.reason.getStatus() === 409 && result.reason.message.includes("already processing")).length, 5);
      assert.equal(duplicateReads.length,5);
      for (const read of duplicateReads) {
        assert.equal(read.mode,"master");
        assert.deepEqual(read.params,[owner,"request",recordKey]);
      }

      await assert.rejects(
        repo.insert({ userId:owner, kind:"request", recordKey, data:{} }),
        error => error instanceof QueryFailedError && error.driverError.code === "23505" &&
          error.driverError.constraint === "UQ_workspace_owner_key" &&
          error.driverError.table === "chat_workspace_records",
      );

      duplicateReads.length = 0;
      const answer = { botReply:"inert result", conversationId:4, messageId:12, creditsLeft:13 };
      await service.completeRequest(owner, recordKey, answer);
      duplicateReads.length = 0;
      assert.deepEqual(await service.claimRequest(owner, recordKey, payload), {replay:answer});
      assert.deepEqual(duplicateReads,[{ mode:"master", params:[owner,"request",recordKey] }]);
      await assert.rejects(service.claimRequest(owner,recordKey,{...payload,message:"changed"}),
        error => error instanceof ConflictException && error.message.includes("different request"));
      assert.deepEqual(await service.claimRequest(owner+1,recordKey,payload), {replay:null});

      // Reset only this disposable sequence so the next generated id collides
      // with the existing PK instead of the owner/key index.
      const [first] = await db.query('SELECT MIN(id) AS id FROM chat_workspace_records');
      await db.query("SELECT setval(pg_get_serial_sequence('chat_workspace_records','id'), $1, false)", [first.id]);
      duplicateReads.length = 0;
      await assert.rejects(service.claimRequest(owner, "synthetic-fresh-key", payload),
        error => error instanceof QueryFailedError && error.driverError.code === "23505" &&
          error.driverError.constraint !== "UQ_workspace_owner_key");
      assert.deepEqual(duplicateReads, []);
      console.log("PASS PostgreSQL 16: actual WorkspaceService + entity + TypeORM; exact 23505 metadata, 1 claim/5 conflicts, scoped writer reread, completed replay and unrelated primary collision unchanged.");
    } finally {
      await db.destroy();
      clearTimeout(timer);
    }
  })().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
