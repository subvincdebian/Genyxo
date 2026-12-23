// Compose, prepend compiledLab modules on stdin. Runs only against a disposable Docker lab.
const assert = require("node:assert/strict");
const { createHash, randomBytes } = require("node:crypto");
const { JwtService } = require("@nestjs/jwt");
const bcrypt = require("bcrypt");
const Redis = require("ioredis");
const mysql = require("mysql2/promise");
const vm = require("node:vm");

function loadModule(name) {
  const out = {};
  vm.runInNewContext(Buffer.from(compiledLab[name], "base64").toString("utf8"), {
    exports: out,
    Buffer,
    Date,
    require(id) {
      if (id === "../../users/auth-session.entity") {
        return require("./dist/users/auth-session.entity");
      }
      if (id === 'typeorm') return require(id);
      if (id === './request-status') return loadModule('request-status');
      assert.equal(id, "node:crypto");
      return require(id);
    },
  });
  return out;
}

async function exercise() {
  const e = process.env;
  assert.equal(e.NODE_ENV, "test");
  assert.equal(e.MYSQLHOST, "mysql");
  assert.equal(e.MYSQLDATABASE, "genyxo_desktop_lab");
  assert.equal(e.REDISHOST, "redis");
  const { LabNativeAccountSessions, EphemeralLabNativeSessions, PrimaryAccountBrowserSessions } =
    loadModule("lab-account-sessions");
  const { NativeLogin, DESKTOP_CLIENT_ID } = loadModule("native-login");
  const { RedisNativeCodeStore } = loadModule("redis-code-store");
  const db = await mysql.createConnection({
    host: "mysql", user: e.MYSQLUSER, password: e.MYSQLPASSWORD,
    database: e.MYSQLDATABASE,
  });
  const redis = new Redis({
    host: "redis", port: Number(e.REDISPORT), password: e.REDISPASSWORD,
    lazyConnect: true, connectTimeout: 3000, maxRetriesPerRequest: 1,
    retryStrategy: () => null,
  });
  try {
    const [current] = await db.query("SELECT DATABASE() AS name");
    assert.equal(current[0].name, "genyxo_desktop_lab");
    await redis.connect();
    assert.equal(await redis.ping(), "PONG");
    const address = "native-lab-" + randomBytes(8).toString("hex") + "@example.invalid";
    const password = randomBytes(24).toString("base64url");
    const [user] = await db.execute(
      "INSERT INTO users (email,password,name,isEmailVerified,credits) VALUES (?,?,?,?,0)",
      [address, await bcrypt.hash(password, 10), "Synthetic Native Lab", 1],
    );
    const reader = new PrimaryAccountBrowserSessions({
      createQueryRunner(mode) {
        assert.equal(mode, "master");
        return {
          async connect() {},
          async release() {},
          manager: {
            async findOne(entity, options) {
              assert.equal(entity.name, "AuthSession");
              const { id, userId } = options.where;
              assert.equal(userId, user.insertId);
              const [rows] = await db.execute(
                "SELECT s.id, s.userId, s.expiresAt, s.revokedAt, s.sessionVersion, u.id AS joinedId, u.sessionVersion AS currentVersion FROM auth_sessions s JOIN users u ON u.id=s.userId WHERE s.id=? AND s.userId=?",
                [id, userId],
              );
              const row = rows[0];
              if (!row) return null;
              return { ...row, user: { id: row.joinedId, sessionVersion: row.currentVersion } };
            },
          },
        };
      },
    });
    const identity = new LabNativeAccountSessions(
      new JwtService({ secret: e.JWT_SECRET }), reader, new EphemeralLabNativeSessions(),
    );
    const calls = new NativeLogin(new RedisNativeCodeStore(redis), identity);

    const origin = "http://127.0.0.1:3000";
    const request = (path, options = {}) =>
      fetch(origin + path, { ...options, signal: AbortSignal.timeout(5000) });
    const login = await request("/auth/login", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ email: address, password }),
    });
    assert(login.ok);
    assert.match((await login.json()).access_token, /^gx-cookie\./);
    const setCookie = login.headers.getSetCookie().find((value) => value.startsWith("gx_session="));
    assert(setCookie && /;\s*HttpOnly\b/i.test(setCookie));
    const cookie = setCookie.split(";", 1)[0];
    const principal = await identity.fromBrowserCookie(cookie.slice("gx_session=".length));
    assert.equal(principal?.accountId, user.insertId);
    const state = randomBytes(32).toString("base64url");
    const codeVerifier = randomBytes(32).toString("base64url");
    const input = {
      clientId: DESKTOP_CLIENT_ID,
      redirectUri: "http://127.0.0.1:54217/oauth/native/callback",
      state,
    };
    const grant = await calls.authorize({
      ...input,
      codeChallengeMethod: "S256",
      codeChallenge: createHash("sha256").update(codeVerifier).digest("base64url"),
    }, principal);
    const exchange = { ...input, code: grant.fields.code, codeVerifier };
    const native = await calls.exchange(exchange);
    assert.match(native.accessToken, /^gx-lab-native\./);
    assert.equal((await identity.fromNativeBearer(native.accessToken))?.accountId, user.insertId);
    await assert.rejects(() => calls.exchange(exchange));
    assert.equal(await identity.fromBrowserCookie(native.accessToken), null);
    console.log("PASS: actual browser Account session, Redis grant consumption, opaque lab bearer, no replay");
    const { NativeRequestStatus } = loadModule("request-status");
    const { WorkspaceRequestReader } = loadModule("workspace-reader");
    const nativePrincipal = await identity.fromNativeBearer(native.accessToken);
    assert.equal(nativePrincipal?.accountId, user.insertId);
    const key = "lab-" + randomBytes(16).toString("hex");
    const [insertedRequest] = await db.execute(
      "INSERT INTO chat_workspace_records (userId,kind,recordKey,data) VALUES (?,'request',?,?)",
      [user.insertId,key,JSON.stringify({ status:"processing", result:{ botReply:"must never be returned" } })],
    );
    try {
      const requests = new NativeRequestStatus(new WorkspaceRequestReader({
        async findOne({where}) {
          const [rows]=await db.execute("SELECT id,userId,recordKey,data FROM chat_workspace_records WHERE userId=? AND kind=? AND recordKey=?",[where.userId,where.kind,where.recordKey]);
          const row=rows[0];
          if(!row)return null;
          return {...row,data:typeof row.data==="string"?JSON.parse(row.data):row.data};
        },
      },{async existsBy(){return false;}},{async existsBy(){return false;}},{
        async find(ownerId,requestKey) {
          // This is authoritative ONLY for the explicitly seeded personal lab fixture.
          if(ownerId!==user.insertId || requestKey!==key) return null;
          return {ownerId,requestKey,recordId:insertedRequest.insertId,scope:{kind:"personal",projectId:null}};
        },
      }));
      assert.equal(await requests.read(user.insertId + 1,key),null);
      const pending=await requests.read(nativePrincipal.accountId,key);
      assert.equal(pending?.phase,"processing");
      assert.equal(pending.credits.state,"unknown");
      await db.execute("UPDATE chat_workspace_records SET data=? WHERE userId=? AND kind='request' AND recordKey=?",[
        JSON.stringify({status:"complete",result:{botReply:"must never be returned"}}),user.insertId,key,
      ]);
      const completed=await requests.read(nativePrincipal.accountId,key);
      assert.equal(completed?.phase,"complete");
      assert.equal(completed.credits.state,"unknown");
      assert(!JSON.stringify(completed).includes("must never"));
      console.log("PASS: owned MySQL request status, processing to complete, unknown credits and no foreign data");
    } finally {
      await db.execute("DELETE FROM chat_workspace_records WHERE userId=? AND kind='request' AND recordKey=?",[user.insertId,key]);
    }

    const logout = await request("/auth/logout", { method: "POST", headers: { origin, cookie } });
    assert(logout.ok);
    assert.equal(await identity.fromNativeBearer(native.accessToken), null);
    console.log("PASS: actual browser logout invalidated the lab native bearer");
  } finally {
    redis.disconnect();
    await db.end();
  }
}
exercise().catch((error) => {
  console.error("Local adapter smoke failed: " + error.name + (error.code ? " " + error.code : ""));
  process.exitCode = 1;
});

