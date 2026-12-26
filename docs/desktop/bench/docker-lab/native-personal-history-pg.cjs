// Packed by native-consent-http-pack.cjs --pg-history; only executes inside
// the disposable, named no-port PostgreSQL/Redis lab. Never accepts a URL.
const assert = require("node:assert/strict");
const { createHash, randomBytes, randomUUID } = require("node:crypto");
const {
  Module,
  Global,
  VERSION_NEUTRAL,
  VersioningType,
} = require("@nestjs/common");
const { NestFactory } = require("@nestjs/core");
const { ConfigModule } = require("@nestjs/config");
const { FastifyAdapter } = require("@nestjs/platform-fastify");
const { JwtService } = require("@nestjs/jwt");
const { RedisService } = require("@liaoliaots/nestjs-redis");
const Redis = require("ioredis");
const { DataSource } = require("typeorm");
const { EmailService } = require("./dist/email/email.service");
const { RedisCacheService } = require("./dist/common/redis-cache.service");
const {
  RealNativeAccountModule,
} = require("./dist/auth/native-desktop/real-native-account.module");
const {
  NativePersonalHistoryAppModule,
} = require("./dist/chat/native-reconciliation/native-personal-history-app.module");
const {
  NativeAccountProfileModule,
} = require("./dist/profile/native-account-profile.module");
const {
  NativeDisplayNameService,
  NATIVE_DISPLAY_NAME_GRANT,
} = require("./dist/profile/native-display-name");
const {
  NativeDisplayNameModule,
} = require("./dist/profile/native-display-name.module");
const baseline =
  require("./dist/database/postgres/1710000000000-PostgresBaseline").PostgresBaseline1710000000000;
const audit = require("./dist/database/migrations/1791936000018-AddMissingAuditIndexes");
const tenant = require("./dist/database/migrations/1791936000019-EnterpriseMultitenancyAndRls");

let stage = "fixture validation";
const nonce = () => randomBytes(32).toString("base64url");
const locatorField = (name, html) =>
  new RegExp('name="' + name + '" value="([A-Za-z0-9_-]{43})"').exec(html)?.[1];
const run = async () => {
  const env = process.env;
  assert.equal(env.NODE_ENV, "test");
  assert.equal(env.DB_TYPE, "postgres");
  assert.equal(env.PGHOST, "postgres");
  assert.equal(env.PGDATABASE, "genyxo_native_history_lab");
  assert.equal(env.PGUSER, "genyxo_history_app");
  assert.equal(env.REDISHOST, "redis");
  assert(
    !env.DATABASE_URL &&
      !env.REDIS_URL &&
      !env.VERCEL &&
      !env.MYSQLHOST &&
      !env.MYSQL_REPLICA_HOST &&
      !env.MYSQL_TIDB_HOST,
  );
  assert.match(env.NATIVE_HISTORY_FIXTURE_PASS, /^[a-f0-9]{32}$/);
  const base = {
    type: "postgres",
    host: "postgres",
    port: 5432,
    database: env.PGDATABASE,
    synchronize: false,
    logging: false,
    installExtensions: false,
  };
  const admin = new DataSource({
    ...base,
    username: "genyxo_fixture",
    password: env.NATIVE_HISTORY_FIXTURE_PASS,
    migrations: [baseline, ...Object.values(audit), ...Object.values(tenant)],
    entities: [process.cwd() + "/dist/**/*.entity.js"],
  });
  const appPassword = randomBytes(32).toString("hex");
  const db = new DataSource({
    ...base,
    username: env.PGUSER,
    password: appPassword,
    entities: [process.cwd() + "/dist/**/*.entity.js"],
  });
  const writeRole = "genyxo_display_name_app";
  const writePassword = randomBytes(32).toString("hex");
  const writerDb = new DataSource({
    ...base,
    username: writeRole,
    password: writePassword,
    entities: [process.cwd() + "/dist/**/*.entity.js"],
  });
  const redis = new Redis({
    host: "redis",
    port: 6379,
    lazyConnect: true,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
    connectTimeout: 3000,
  });
  redis.on("error", () => {});
  const apps = [];
  try {
    stage = "authoritative PG16 baseline and application role";
    await admin.initialize();
    const info = (
      await admin.query(
        "SELECT current_database() AS db, version() AS ver, to_regclass('public.conversation') AS existing",
      )
    )[0];
    assert.equal(info.db, env.PGDATABASE);
    assert.match(info.ver, /^PostgreSQL 16\./);
    assert.equal(info.existing, null);
    await admin.runMigrations();
    await admin.query(
      "CREATE ROLE genyxo_history_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD '" +
        appPassword +
        "'",
    );
    await admin.query("GRANT USAGE ON SCHEMA public TO genyxo_history_app");
    await admin.query(
      "GRANT SELECT ON users,auth_sessions,conversation,messages,transactions TO genyxo_history_app",
    );
    await admin.query(
      "ALTER ROLE genyxo_history_app SET default_transaction_read_only = on",
    );
    await admin.query(
      "CREATE ROLE " +
        writeRole +
        " LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD '" +
        writePassword +
        "'",
    );
    await admin.query("GRANT USAGE ON SCHEMA public TO " + writeRole);
    await admin.query("GRANT SELECT ON users,auth_sessions TO " + writeRole);
    // PostgreSQL row locking requires an UPDATE-capable column. The name
    // service performs no session UPDATE; expiry/revocation fields stay locked.
    await admin.query("GRANT UPDATE(name) ON users TO " + writeRole);
    await admin.query(
      'GRANT UPDATE("lastUsedAt") ON auth_sessions TO ' + writeRole,
    );
    await writerDb.initialize();
    const writeRoleProof = (
      await writerDb.query(
        "SELECT current_user AS name, has_column_privilege(current_user,'users','name','UPDATE') AS edits_name, has_column_privilege(current_user,'users','email','UPDATE') AS edits_email, has_table_privilege(current_user,'conversation','SELECT') AS reads_chats",
      )
    )[0];
    assert.deepEqual(writeRoleProof, {
      name: writeRole,
      edits_name: true,
      edits_email: false,
      reads_chats: false,
    });
    await db.initialize();
    await redis.connect();
    assert.equal(await redis.ping(), "PONG");
    const row = (
      await db.query(
        "SELECT current_user AS who, current_setting('transaction_read_only') AS ro, rolsuper, rolbypassrls, has_table_privilege(current_user,'conversation','UPDATE') AS canwrite FROM pg_roles WHERE rolname=current_user",
      )
    )[0];
    assert.deepEqual(row, {
      who: "genyxo_history_app",
      ro: "on",
      rolsuper: false,
      rolbypassrls: false,
      canwrite: false,
    });
    stage = "disposable Account + independent nest replicas";
    const [u, other] = await admin.query(
      "INSERT INTO users (email) VALUES ($1),($2) RETURNING id",
      ["pg-a@example.invalid", "pg-b@example.invalid"],
    );
    const secret = nonce(),
      jwt = new JwtService({ secret }),
      exp = Math.floor(Date.now() / 1000) + 600;
    const cookie = jwt.sign(
      { sub: u.id, exp, sessionVersion: 0, jti: nonce() },
      { algorithm: "HS256" },
    );
    const sid = createHash("sha256").update(cookie).digest("hex");
    await admin.query(
      'INSERT INTO auth_sessions (id,"userId","createdAt","lastUsedAt","expiresAt") VALUES ($1,$2,now(),now(),$3)',
      [sid, u.id, new Date(exp * 1000)],
    );
    const ingress = nonce();
    const appEnv = {
      ...env,
      JWT_SECRET: secret,
      FRONTEND_URL: "https://genyxo.com",
      GENYXO_REAL_NATIVE_ACCOUNT: "1",
      GENYXO_NATIVE_CONVERSATION_DETAIL: "1",
      GENYXO_NATIVE_PROFILE_USAGE: "1",
      GENYXO_NATIVE_PROFILE_NAME_WRITE: "1",
      GENYXO_REAL_NATIVE_ACCOUNT_INGRESS: "verified-canonical-site-bff",
      GENYXO_NATIVE_BFF_KEY: ingress,
      GENYXO_REAL_NATIVE_ACCOUNT_CSRF_KEY_BASE64URL: nonce(),
    };
    async function replica({ write = false, enabled = true } = {}) {
      class Infra {}
      Global()(Infra);
      Module({
        imports: [
          ConfigModule.forRoot({
            ignoreEnvFile: true,
            isGlobal: true,
            load: [
              () => ({
                JWT_SECRET: secret,
                GOOGLE_CLIENT_ID: "unused",
                GOOGLE_CLIENT_SECRET: "unused",
                FACEBOOK_APP_ID: "unused",
                FACEBOOK_APP_SECRET: "unused",
              }),
            ],
          }),
        ],
        providers: [
          { provide: DataSource, useValue: write ? writerDb : db },
          { provide: RedisService, useValue: { getOrThrow: () => redis } },
          {
            provide: EmailService,
            useValue: {
              sendVerificationEmail() {
                throw Error("no_email_in_fixture");
              },
            },
          },
          RedisCacheService,
        ],
        exports: [DataSource, RedisService, EmailService, RedisCacheService],
      })(Infra);
      class Entry {}
      const config = enabled
        ? appEnv
        : { ...appEnv, GENYXO_NATIVE_PROFILE_NAME_WRITE: "0" };
      const nativeAccount = RealNativeAccountModule.registerFromApp(config);
      Module({
        imports: [
          Infra,
          ...(write
            ? [NativeDisplayNameModule.forAccount(nativeAccount, config)]
            : [
                NativePersonalHistoryAppModule.forAccount(
                  nativeAccount,
                  appEnv,
                ),
                NativeAccountProfileModule.forAccount(nativeAccount, appEnv),
              ]),
        ],
      })(Entry);
      const app = await NestFactory.create(
        Entry,
        new FastifyAdapter({ logger: false }),
        { logger: false, abortOnError: false },
      );
      apps.push(app);
      app.enableVersioning({
        type: VersioningType.URI,
        defaultVersion: [VERSION_NEUTRAL, "1"],
      });
      await app.listen(0, "127.0.0.1");
      return makeWebHttp(await app.getUrl(), ingress);
    }
    const a = await replica(),
      b = await replica(),
      writeApi = await replica({ write: true }),
      off = await replica({ write: true, enabled: false }),
      root = "/auth/native";
    assert.equal((await a.get(root + "/capabilities")).statusCode, 200);
    async function approve(choice, label) {
      const verifier = nonce(),
        state = nonce(),
        redirect = "http://127.0.0.1:50181/oauth/native/callback";
      const init = await a.post(root + "/start", {
        client_id: "genyxo-desktop",
        redirect_uri: redirect,
        state,
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
        code_challenge_method: "S256",
      });
      assert.equal(init.statusCode, 201);
      const path = new URL(init.json().browser_url).pathname.slice(4),
        webCookie = "gx_session=" + cookie;
      const view = await b.get(path, {
        cookie: webCookie,
        "sec-fetch-mode": "navigate",
      });
      assert.equal(view.statusCode, 200);
      const form = label
        ? view.payload.split('data-decision="' + choice + '"')[1]
        : view.payload;
      assert.equal(typeof form, "string");
      const approved = await b.form(
        path + "/decision",
        {
          csrf: locatorField("csrf", form),
          decision: choice,
        },
        webCookie,
      );
      assert.equal(approved.statusCode, 200);
      const result = await a.post(root + "/exchange", {
        grant_type: "authorization_code",
        client_id: "genyxo-desktop",
        redirect_uri: redirect,
        state,
        code: locatorField("code", approved.payload),
        code_verifier: verifier,
      });
      assert.equal(result.statusCode, 200);
      return { authorization: "Bearer " + result.json().access_token };
    }
    stage = "scoped history under read-only runtime role";
    const legacy = await approve("approve"),
      approved = await approve("approve-history", "personal chat history"),
      list = root + "/conversations";
    assert.equal((await a.get(list, legacy)).statusCode, 403);
    assert.deepEqual((await b.get(list, approved)).json(), {
      version: 1,
      conversations: [],
      hasMore: false,
    });
    const id = randomUUID(),
      foreign = randomUUID();
    const [chat] = await admin.query(
      'INSERT INTO conversation ("userId","publicId",title) VALUES ($1,$2,$3) RETURNING id',
      [u.id, id, "Owned fixture"],
    );
    await admin.query(
      'INSERT INTO conversation ("userId","publicId",title) VALUES ($1,$2,$3)',
      [other.id, foreign, "Unrelated fixture"],
    );
    for (const [sender, body, who] of [
      ["user", "fixture", u.id],
      ["bot", "𐍈".repeat(1025), u.id],
      ["bot", "unrelated", other.id],
    ]) {
      await admin.query(
        'INSERT INTO messages ("userId","conversationId",content,sender,model,type) VALUES ($1,$2,$3,$4,$5,$6)',
        [who, chat.id, body, sender, "synthetic", "text"],
      );
    }
    const page = (await b.get(list, approved)).json();
    assert.equal(page.conversations.length, 1);
    assert.equal(page.conversations[0].publicId, id);
    assert.equal(page.conversations[0].title, "Owned fixture");
    const detail = await a.get(list + "/" + id, approved);
    assert.equal(detail.statusCode, 200);
    assert.deepEqual(detail.json(), {
      version: 1,
      publicId: id,
      messages: [
        { role: "user", text: "fixture", truncated: false },
        { role: "assistant", text: "𐍈".repeat(1024), truncated: true },
      ],
      hasEarlier: false,
    });
    assert.equal((await a.get(list + "/" + foreign, approved)).statusCode, 404);
    assert.equal((await b.get(list + "/" + id, legacy)).statusCode, 404);
    await admin.query(
      'UPDATE conversation SET "archivedAt"=now() WHERE id=$1',
      [chat.id],
    );
    assert.equal((await a.get(list + "/" + id, approved)).statusCode, 404);
    assert.deepEqual((await b.get(list, approved)).json().conversations, []);

    stage = "owner-only portable credit balance and usage projection";
    const profile = await approve("approve-profile", "profile name and email");
    const metered = await approve(
      "approve-history-usage",
      "personal chat history, profile, credit balance and usage statistics",
    );
    const profilePath = root + "/profile",
      usage = root + "/usage/7";
    assert.equal((await a.get(profilePath, legacy)).statusCode, 403);
    assert.equal((await b.get(usage, profile)).statusCode, 403);
    assert.deepEqual((await a.get(profilePath, profile)).json(), {
      version: 1,
      name: null,
      email: "pg-a@example.invalid",
    });
    const empty = (await b.get(usage, metered)).json();
    assert.equal(empty.days.length, 7);
    assert.equal(empty.totalCredits, 0);
    assert.equal(empty.requests, 0);
    assert.equal(empty.creditsBalance, 0);
    await admin.query("UPDATE users SET credits=$1 WHERE id=$2", [17.25, u.id]);
    for (const fixture of [
      [u.id, -2.5, "SPEND", "APPROVED", "AI: Fixture meter"],
      [u.id, -700, "SPEND", "PENDING", "pending omitted"],
      [u.id, 45, "REFUND", "APPROVED", "refund omitted"],
      [other.id, -51, "SPEND", "APPROVED", "foreign omitted"],
    ]) {
      await admin.query(
        'INSERT INTO transactions ("userId","creditsAmount",type,status,description,amount,provider) VALUES ($1,$2,$3,$4,$5,0,\'fixture\')',
        fixture,
      );
    }
    const real = await a.get(usage, metered);
    assert.equal(real.statusCode, 200);
    const result = real.json();
    assert.equal(result.days.length, 7);
    assert.equal(result.timezone, "UTC");
    assert.equal(result.creditsBalance, 17.25);
    assert.equal(result.totalCredits, 2.5);
    assert.equal(result.requests, 1);
    assert.deepEqual(result.models, [
      { name: "Fixture meter", credits: 2.5, requests: 1 },
    ]);

    stage = "isolated DB-only display name compare-and-set (no HTTP/issuer)";
    const principal = {
      accountId: u.id,
      sessionId: "native:" + "a".repeat(64),
    };
    const isolatedPermission = {
      ...principal,
      scope: NATIVE_DISPLAY_NAME_GRANT,
      parentSessionId: sid,
      parentSessionVersion: 0,
      expiresAtMs: (exp - 30) * 1000,
    };
    const invalidated = [];
    // The dedicated temporary admin writes its own fixture. The HTTP app still
    // uses the read-only role. This test authority is never in the HTTP module.
    const writer = new NativeDisplayNameService(
      admin,
      {
        async readDisplayNamePermission(p) {
          return p.accountId === principal.accountId &&
            p.sessionId === principal.sessionId
            ? isolatedPermission
            : null;
        },
        async stillAllowsDisplayNameWrite(p) {
          return p === isolatedPermission;
        },
      },
      {
        async del(key) {
          invalidated.push(key);
        },
      },
    );
    const attempts = await Promise.all([
      writer.change(principal, {
        name: "First fixture name",
        expectedName: null,
      }),
      writer.change(principal, {
        name: "Second fixture name",
        expectedName: null,
      }),
    ]);
    assert.deepEqual(attempts.map((item) => item.status).sort(), [
      "conflict",
      "saved",
    ]);
    const winner = attempts.find((item) => item.status === "saved").name;
    assert.deepEqual(invalidated, ["user_profile:" + u.id]);
    assert.deepEqual((await a.get(profilePath, profile)).json(), {
      version: 1,
      name: winner,
      email: "pg-a@example.invalid",
    });
    assert.deepEqual(
      (
        await admin.query("SELECT name,credits FROM users WHERE id=$1", [
          other.id,
        ])
      )[0],
      { name: null, credits: "0.00" },
    );
    stage = "canonical HTTP display-name write on restricted PG role";
    const editing = await approve(
      "approve-profile-name-write",
      "display name updates",
    );
    const pathname = root + "/profile/name",
      change = { name: "Saved via HTTP", expectedName: winner };
    for (const credentials of [legacy, approved, profile, metered]) {
      assert.equal(
        (await writeApi.post(pathname, change, credentials)).statusCode,
        403,
      );
      assert.equal((await writeApi.get(pathname, credentials)).statusCode, 403);
    }
    assert.equal((await off.post(pathname, change, editing)).statusCode, 404);
    assert.equal((await off.get(pathname, editing)).statusCode, 404);
    assert.equal((await writeApi.post(pathname, change, {})).statusCode, 401);
    assert.equal(
      (await writeApi.post(pathname, change, { ...editing, cookie: "lab=1" }))
        .statusCode,
      401,
    );
    assert.equal(
      (
        await writeApi.post(
          pathname,
          { ...change, accountId: other.id },
          editing,
        )
      ).statusCode,
      400,
    );
    assert.equal(
      (
        await writeApi.post(pathname, change, {
          ...editing,
          "x-org-id": "synthetic",
        })
      ).statusCode,
      404,
    );
    const baselineRead = await writeApi.get(pathname, editing);
    assert.equal(baselineRead.statusCode, 200);
    assert.match(baselineRead.headers["cache-control"], /no-store/u);
    assert.deepEqual(baselineRead.json(), { version: 1, expectedName: winner });
    assert.equal((await writeApi.get(pathname + "/", editing)).statusCode, 404);
    assert.equal(
      (await writeApi.post(pathname + "/", change, editing)).statusCode,
      404,
    );
    assert.equal(
      (
        await writeApi.post(pathname, change, {
          ...editing,
          "content-type": "text/plain",
        })
      ).statusCode,
      415,
    );
    const bits = new ReadableStream({
      start(controller) {
        for (let i = 0; i < 3; i++) controller.enqueue(new Uint8Array(2048));
        controller.close();
      },
    });
    assert.equal(
      (await writeApi.chunks(pathname, bits, editing)).statusCode,
      413,
    );
    assert.equal((await b.get(list, editing)).statusCode, 403);
    assert.equal((await b.get(usage, editing)).statusCode, 403);
    const saved = await writeApi.post(pathname, change, editing);
    assert.equal(saved.statusCode, 200);
    assert.match(saved.headers["cache-control"], /no-store/u);
    assert.deepEqual(saved.json(), { status: "saved", name: change.name });
    assert.equal(
      (await writeApi.post(pathname, change, editing)).statusCode,
      409,
    );
    assert.deepEqual(
      (
        await writeApi.post(
          pathname,
          { ...change, expectedName: change.name },
          editing,
        )
      ).json(),
      { status: "unchanged", name: change.name },
    );
    assert.equal((await a.get(profilePath, editing)).json().name, change.name);
    const overlap = await Promise.all(
      ["HTTP Race first", "HTTP Race second"].map((name) =>
        writeApi.post(pathname, { name, expectedName: change.name }, editing),
      ),
    );
    assert.deepEqual(overlap.map((r) => r.statusCode).sort(), [200, 409]);
    const httpWinner = overlap.find((r) => r.statusCode === 200).json().name;
    assert.equal((await a.get(profilePath, editing)).json().name, httpWinner);
    await admin.query("UPDATE users SET name=$1 WHERE id=$2", [
      "  Untrimmed fixture  ",
      u.id,
    ]);
    assert.deepEqual((await writeApi.get(pathname, editing)).json(), {
      version: 1,
      expectedName: "  Untrimmed fixture  ",
    });
    await admin.query("UPDATE users SET name=$1 WHERE id=$2", [
      "Legacy\u202ename",
      u.id,
    ]);
    assert.equal((await writeApi.get(pathname, editing)).statusCode, 409);
    await admin.query(
      'UPDATE auth_sessions SET "revokedAt"=now() WHERE id=$1',
      [sid],
    );
    assert.equal((await b.get(list, approved)).statusCode, 401);
    assert.equal((await b.get(usage, metered)).statusCode, 401);
    assert.equal(
      (
        await writeApi.post(
          pathname,
          { name: "Revoked HTTP write", expectedName: change.name },
          editing,
        )
      ).statusCode,
      401,
    );
    assert.equal((await writeApi.get(pathname, editing)).statusCode, 401);
    assert.deepEqual(
      await writer.change(principal, {
        name: "Revoked fixture save",
        expectedName: winner,
      }),
      { status: "denied" },
    );
    console.log(
      "PASS PostgreSQL 16 + Redis: real BFF, separate grant, bounded history, profile and owner-only approved usage rows, correct balance/UTC aggregation and parent revocation; no writes by app DB role.",
    );
    console.log(
      "PASS PG16 display-name domain, direct invocation only: two true concurrent saves yield one winner/one conflict, profile/cache scoped to owner, revoked parent cannot write.",
    );
    console.log(
      "PASS PostgreSQL display-name HTTP through exact Next BFF and real scoped Account: strict path, consent and body, 403/409/413, concurrent 200/409 with one stored result, no usage/history expansion, denied after revocation.",
    );
  } finally {
    await Promise.allSettled(apps.map((app) => app.close()));
    redis.disconnect();
    if (db.isInitialized) await db.destroy();
    if (writerDb.isInitialized) await writerDb.destroy();
    if (admin.isInitialized) await admin.destroy();
  }
};
run().catch((err) => {
  console.error(
    "PG fixture failed during " +
      stage +
      ": " +
      String(err?.name || "error") +
      " (" +
      String(err?.code || "no-code") +
      ")",
  );
  process.exitCode = 1;
});
