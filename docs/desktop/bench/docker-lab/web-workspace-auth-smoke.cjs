// Source-exact Next route/proxy + actual disposable Account, MySQL and Redis.
// The host wrapper verifies the Docker lab. No live browser profile is read.
const assert = require("node:assert/strict");

if (process.argv.includes("--pack")) {
  const fs = require("node:fs");
  const path = require("node:path");
  const ts = require(path.resolve("node_modules/typescript"));
  const files = {
    request: "apps/web/src/fsd/features/workspace/model/types.ts",
    route: "apps/web/app/api/[[...path]]/route.ts",
    proxy: "apps/web/src/fsd/shared/server/backend-proxy.ts",
    proof: "apps/web/src/fsd/shared/server/native-ingress-proof.ts",
  };
  const compiled = Object.fromEntries(Object.entries(files).map(([key, fileName]) => {
    const result = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
      fileName,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
      reportDiagnostics: true,
    });
    assert.equal(result.diagnostics?.length || 0, 0);
    return [key, Buffer.from(result.outputText, "utf8").toString("base64")];
  }));
  process.stdout.write("const SMOKE = " + JSON.stringify(compiled) + ";\n" +
    fs.readFileSync(__filename, "utf8"));
} else {
  const mysql = require("mysql2/promise");
  const bcrypt = require("bcrypt");
  const Redis = require("ioredis").default;
  const { randomBytes } = require("node:crypto");
  const nativeFetch = globalThis.fetch;
  const e = process.env;
  const upstream = "http://127.0.0.1:3000";
  const official = "https://genyxo.com";
  const labOrigin = "http://127.0.0.1:3001";
  function load(key, resolver) {
    const exports = {};
    new Function("exports", "require", Buffer.from(SMOKE[key], "base64").toString("utf8"))(exports, resolver);
    return exports;
  }

  async function exercise() {
    assert.equal(e.NODE_ENV, "test");
    assert.equal(e.MYSQLHOST, "mysql");
    assert.equal(e.MYSQLDATABASE, "genyxo_desktop_lab");
    assert.equal(e.REDISHOST, "redis");
    e.BACKEND_URL = upstream;

    const dependencies = new Map([["@/shared/config/site", {SITE_URL:official}]]);
    const resolve = (id) => {
      if (dependencies.has(id)) return dependencies.get(id);
      if (id === "node:crypto") return require(id);
      throw new Error("Unexpected fixture module import");
    };
    dependencies.set("./native-ingress-proof", load("proof", resolve));
    const proxy = load("proxy", resolve);
    dependencies.set("@/shared/server/backend-proxy", proxy);
    const next = load("route", resolve);
    assert.equal(next.GET, proxy.proxyBackendRequest);
    assert.equal(next.POST, proxy.proxyBackendRequest);
    const { workspaceRequest, isWorkspaceSignInError } = load("request", resolve);
    const db = await mysql.createConnection({
      host:"mysql", user:e.MYSQLUSER, password:e.MYSQLPASSWORD, database:e.MYSQLDATABASE,
    });
    const redis = new Redis({
      host:"redis", port:Number(e.REDISPORT), password:e.REDISPASSWORD,
      lazyConnect:true, connectTimeout:3000, maxRetriesPerRequest:1, retryStrategy:()=>null,
    });
    let owner;
    let marker = null;
    let jar = null;
    const address = "workspace-smoke-" + randomBytes(12).toString("hex") + "@example.invalid";
    const password = randomBytes(24).toString("base64url");
    const browserStorage = {getItem:()=>marker};
    globalThis.window = {localStorage:browserStorage};
    globalThis.localStorage = browserStorage;

    const web = (route, options = {}, cookie = jar) => {
      assert.ok(route.startsWith("/api/"));
      const headers = new Headers(options.headers);
      headers.set("host", "genyxo.com");
      headers.set("sec-fetch-site", "same-origin");
      if (cookie) headers.set("cookie", cookie);
      return next[options.method || "GET"](new Request(official + route, {
        ...options, headers, signal:AbortSignal.timeout(5000),
      }));
    };
    globalThis.fetch = (input, options = {}) => {
      if (typeof input === "string" && input.startsWith("/api/chat/workspace")) {
        return web(input, options);
      }
      assert.equal(new URL(input).origin, upstream);
      assert.equal(new Headers(options.headers).get("x-forwarded-host"), "genyxo.com");
      return nativeFetch(input, options);
    };

    try {
      const [current] = await db.query("SELECT DATABASE() AS name");
      assert.equal(current[0].name, "genyxo_desktop_lab");
      await redis.connect();
      assert.equal(await redis.ping(), "PONG");

      assert.equal((await web("/api/chat/workspace")).status, 401);
      const [created] = await db.execute(
        "INSERT INTO users (email,password,name,isEmailVerified,credits) VALUES (?,?,?,?,0)",
        [address, await bcrypt.hash(password, 10), "Synthetic Workspace Read", 1],
      );
      owner = created.insertId;
      const login = await web("/api/auth/login", {
        method:"POST",
        headers:{origin:labOrigin,"content-type":"application/json"},
        body:JSON.stringify({email:address,password}),
      });
      assert.ok(login.ok, "Disposable Account login must succeed");
      marker = (await login.json()).access_token;
      assert.match(marker, /^gx-cookie\./u);
      const setCookie = login.headers.getSetCookie().find(value => value.startsWith("gx_session="));
      assert.ok(setCookie && /;\s*HttpOnly\b/iu.test(setCookie));
      const loggedInCookie = setCookie.split(";",1)[0];
      // Stale UI marker alone is the reproduced unauthorized state.
      await assert.rejects(workspaceRequest(), error => isWorkspaceSignInError(error.message));
      jar = loggedInCookie;
      let data = await workspaceRequest();
      assert.ok(Array.isArray(data.conversations) && Array.isArray(data.projects));
      assert.equal((await web("/api/profile", {headers:{authorization:"Bearer " + marker}})).status, 200);
      const page = await workspaceRequest("conversations?offset=0&limit=50");
      assert.ok(Array.isArray(page.items));
      marker = null;
      data = await workspaceRequest();
      assert.ok(Array.isArray(data.conversations));
      await assert.rejects(workspaceRequest("preferences", {method:"PATCH",body:"{}"}),
        error => isWorkspaceSignInError(error.message));

      const logout = await web("/api/auth/logout", {method:"POST",headers:{origin:labOrigin}});
      assert.ok(logout.ok);
      // Deliberately keep only the fixture's old cookie in this isolated test jar
      // to check that real backend revocation, not merely browser deletion, wins.
      await assert.rejects(workspaceRequest(), error => isWorkspaceSignInError(error.message));
      console.log("PASS disposable Account/MySQL/Redis + actual Next proxy: guest 401, marker-only 401 recovery, authorized history/profile, cookie-only GET, no-marker mutation blocked, logout revokes.");
    } finally {
      if (owner) {
        await db.execute("DELETE FROM auth_sessions WHERE userId = ?", [owner]);
        await db.execute("DELETE FROM users WHERE id = ? AND email = ?", [owner,address]);
      }
      redis.disconnect();
      await db.end();
    }
  }

  exercise().catch(error => {
    // Assertions may carry request objects: never print them or credentials.
    console.error("Workspace Account smoke failed: " + error.name);
    process.exitCode = 1;
  });
}
