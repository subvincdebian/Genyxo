/** Explicit Windows Docker lab sidecar executable; not used by AppModule. */
import "reflect-metadata";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { JwtService } from "@nestjs/jwt";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { DataSource } from "typeorm";
import Redis from "ioredis";
import { registerChatLabRoutes } from "../../chat/native-reconciliation/native-chat-lab";
import { User } from "../../users/user.entity";
import { readCookie } from "../session-cookie";
import {
  EphemeralLabNativeSessions,
  LabNativeAccountSessions,
  PrimaryAccountBrowserSessions,
} from "./lab-account-sessions";
import { createNativeLabApp } from "./native-lab-app";
import { RedisNativeCodeStore } from "./redis-code-store";

const TLS_CERT = "/run/genyxo-native-lab/server.pem";
const TLS_KEY = "/run/genyxo-native-lab/server.key";
const DB = "genyxo_desktop_lab";
const ACCOUNT = "http://backend:3000";
let bootStage = "configuration";

export function checkNativeLabEnvironment(env: NodeJS.ProcessEnv): void {
  if (
    env.GENYXO_NATIVE_LAB !== "1" ||
    env.NODE_ENV !== "test" ||
    env.DB_TYPE !== "mysql" ||
    env.MYSQLHOST !== "mysql" ||
    env.MYSQLDATABASE !== DB ||
    env.MYSQLUSER !== "genyxo_lab" ||
    env.REDISHOST !== "redis" ||
    env.GENYXO_NATIVE_LAB_TLS_CERT !== TLS_CERT ||
    env.GENYXO_NATIVE_LAB_TLS_KEY !== TLS_KEY ||
    env.VERCEL ||
    env.DATABASE_URL ||
    env.MYSQL_TIDB_HOST ||
    env.MYSQL_REPLICA_HOST ||
    env.REDIS_URL ||
    env.SENTRY_DSN ||
    env.OTEL_EXPORTER_OTLP_ENDPOINT ||
    !env.LAB_MYSQL_PASSWORD ||
    !env.LAB_REDIS_PASSWORD ||
    (env.LAB_JWT_SECRET?.length ?? 0) < 32
  )
    throw new Error("isolated_native_lab_required");
}

async function boot() {
  const e = process.env;
  checkNativeLabEnvironment(e);
  if (process.platform !== "linux" || !existsSync("/.dockerenv")) {
    throw new Error("disposable_docker_container_required");
  }
  bootStage = "TLS material";
  const https = {
    cert: readFileSync(TLS_CERT),
    key: readFileSync(TLS_KEY),
    minVersion: "TLSv1.2" as const,
  };
  // The Docker wrapper verifies the lab identity and network before starting us.
  const db = new DataSource({
    type: "mysql",
    host: "mysql",
    port: 3306,
    username: "genyxo_lab",
    password: e.LAB_MYSQL_PASSWORD,
    database: DB,
    timezone: "Z",
    synchronize: false,
    migrationsRun: false,
    logging: false,
    entities: [join(__dirname, "../../**/*.entity.js")],
  });
  const redis = new Redis({
    host: "redis",
    port: 6379,
    password: e.LAB_REDIS_PASSWORD,
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
    connectTimeout: 3000,
    commandTimeout: 1500,
    retryStrategy: () => null,
  });
  redis.on("error", () => {});
  let app: NestFastifyApplication | undefined;
  let owned: { id: number; email: string } | undefined;
  const cleanup = async () => {
    await app?.close().catch(() => {});
    redis.disconnect();
    if (!db.isInitialized) return;
    if (owned)
      await db
        .getRepository(User)
        .delete(owned)
        .catch(() => {});
    await db.destroy().catch(() => {});
  };

  try {
    bootStage = "MySQL schema";
    await db.initialize();
    const names = await db.query<Array<{ name: string }>>(
      "SELECT DATABASE() AS name",
    );
    if (names[0]?.name !== DB) throw new Error("wrong_native_lab_database");
    bootStage = "Redis";
    await redis.connect();
    if ((await redis.ping()) !== "PONG")
      throw new Error("native_lab_redis_unavailable");
    bootStage = "Account readiness";
    const health = await fetch(ACCOUNT + "/health/readiness", {
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    if (!health.ok) throw new Error("native_lab_account_unavailable");

    bootStage = "synthetic account";
    const password = randomBytes(24).toString("base64url");
    const email =
      "desktop-lab-" + randomBytes(12).toString("hex") + "@example.invalid";
    const users = db.getRepository(User);
    // User's existing BeforeInsert hook hashes this isolated random password.
    const account = await users.save(
      users.create({
        email,
        password,
        name: "Disposable Genyxo Desktop Lab",
        isEmailVerified: true,
        credits: 0,
      }),
    );
    owned = { id: account.id, email };
    const browser = new PrimaryAccountBrowserSessions(db);
    const jwt = new JwtService({ secret: e.LAB_JWT_SECRET });
    const sessions = new LabNativeAccountSessions(
      jwt,
      browser,
      new EphemeralLabNativeSessions(),
    );
    const codes = new RedisNativeCodeStore(redis);
    bootStage = "native HTTPS listener";
    app = await createNativeLabApp(
      new FastifyAdapter({
        https,
        logger: false,
        trustProxy: false,
        bodyLimit: 4096,
      }),
      {
        codes,
        identity: sessions,
        sessions,
        async loginSyntheticAccount() {
          // No opt-out of real Account verification and no arbitrary browser credentials.
          const login = await fetch(ACCOUNT + "/auth/login", {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(4000),
            headers: {
              "Content-Type": "application/json",
              Origin: "http://127.0.0.1:3001",
            },
            body: JSON.stringify({ email, password }),
          });
          if (!login.ok) return null;
          const header = login.headers
            .getSetCookie()
            .find((x) => x.startsWith("gx_session="));
          const cookie = header && readCookie(header, "gx_session");
          await login.body?.cancel();
          const verified = cookie && (await sessions.fromBrowserCookie(cookie));
          return verified && verified.accountId === account.id
            ? verified
            : null;
        },
        async isActiveBrowserSession(principal) {
          return (
            principal.accountId === account.id &&
            !!(await browser.findActive(
              principal.accountId,
              principal.sessionId,
              Date.now(),
            ))
          );
        },
      },
      (instance, verify) => registerChatLabRoutes(instance, verify),
    );
    await app.listen(38443, "127.0.0.1");
    process.stdout.write(
      "Native Account lab listener ready; fixture mode only.\n",
    );
    let closing = false;
    const stop = () => {
      if (closing) return;
      closing = true;
      void cleanup().catch(() => {
        process.exitCode = 1;
      });
    };
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
  } catch {
    await cleanup();
    throw new Error("disposable_native_lab_startup_failed");
  }
}

if (require.main === module) {
  void boot().catch(() => {
    // Do not echo errors, environment, secrets, input values or connection URLs.
    process.stderr.write(
      "Native Account lab failed closed at " + bootStage + ".\n",
    );
    process.exitCode = 1;
  });
}
