import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import Redis from "ioredis";
import { RedisNativeCodeStore } from "./redis-code-store";

// Deliberately never accept a connection URL. Use a private socket or explicit
// non-default localhost port for a separately provisioned disposable Redis.
const executable = process.env.NATIVE_GRANT_TEST_REDIS_SERVER;
const withRedis = process.platform !== "win32" && executable ? it : it.skip;
const localPort = process.env.NATIVE_GRANT_TEST_REDIS_LOOPBACK_PORT;
const withLoopbackRedis = localPort !== undefined ? it : it.skip;

async function verifyAtomicBehavior(aClient: Redis, bClient: Redis) {
  const a = new RedisNativeCodeStore(aClient);
  const b = new RedisNativeCodeStore(bClient);
  const key = "test-" + randomBytes(32).toString("hex");
  const value = "row-" + randomBytes(16).toString("hex");
  const short = "short-" + randomBytes(16).toString("hex");
  // No flush, glob, database-wide operations, or touching pre-existing keys.
  try {
    expect(await a.create(key, value, 5000)).toBe(true);
    expect(await b.create(key, "other", 5000)).toBe(false);
    expect(await b.readLive(key)).toBe(value);
    expect(await b.deleteIfLiveAndEqual(key, "other")).toBe(false);
    const won = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        (i % 2 === 0 ? a : b).deleteIfLiveAndEqual(key, value),
      ),
    );
    expect(won.filter(Boolean)).toHaveLength(1);
    expect(await b.readLive(key)).toBe(null);
    expect(await a.create(key, short, 25)).toBe(true);
    await new Promise((r) => setTimeout(r, 100));
    expect(await b.readLive(key)).toBe(null);
    expect(await b.deleteIfLiveAndEqual(key, short)).toBe(false);
  } finally {
    // Either our random marker still matches or Redis expires the key.
    // Deliberately cannot delete any other payload even on collision.
    await a.deleteIfLiveAndEqual(key, value).catch(() => {});
    await a.deleteIfLiveAndEqual(key, short).catch(() => {});
  }
}

describe("RedisNativeCodeStore", () => {
  it("uses a namespaced key, NX and PX and an atomic same-key compare-and-delete", async () => {
    const client = {
      set: jest.fn().mockResolvedValueOnce("OK").mockResolvedValueOnce(null),
      get: jest.fn().mockResolvedValue("row"),
      eval: jest.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(1),
    };
    const store = new RedisNativeCodeStore(client);
    const key = "genyxo:account:native-login:v1:digest";
    await expect(store.create("digest", "row", 60000)).resolves.toBe(true);
    await expect(store.create("digest", "row", 60000)).resolves.toBe(false);
    expect(client.set).toHaveBeenCalledWith(key, "row", "PX", 60000, "NX");
    await expect(store.readLive("digest")).resolves.toBe("row");
    expect(client.get).toHaveBeenCalledWith(key);
    await expect(store.deleteIfLiveAndEqual("digest", "other")).resolves.toBe(
      false,
    );
    await expect(store.deleteIfLiveAndEqual("digest", "row")).resolves.toBe(
      true,
    );
    expect(client.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('GET', KEYS[1]) == ARGV[1]"),
      1,
      key,
      "row",
    );
  });

  withRedis(
    "shares one-time consumption and TTL across two isolated clients",
    async () => {
      const dir = await mkdtemp(join(tmpdir(), "native-grants-"));
      const socket = join(dir, "r.sock");
      const server = spawn(
        executable!,
        [
          "--port",
          "0",
          "--unixsocket",
          socket,
          "--unixsocketperm",
          "700",
          "--save",
          "",
          "--appendonly",
          "no",
          "--dir",
          dir,
        ],
        { stdio: "ignore" },
      );
      // Register before readiness checks so a failed spawn cannot emit an unhandled error.
      let spawnError: Error | undefined;
      server.on("error", (e) => {
        spawnError = e;
      });
      const clients = Array.from(
        { length: 2 },
        () =>
          new Redis(socket, {
            lazyConnect: true,
            maxRetriesPerRequest: 0,
            retryStrategy: () => null,
          }),
      );
      for (const c of clients) c.on("error", () => {});
      try {
        // Use filesystem readiness first: no connection to any host/port or preexisting keyspace.
        const { access } = await import("node:fs/promises");
        let ready = false;
        for (let i = 0; i < 150 && !ready; i++) {
          if (spawnError) throw spawnError;
          if (server.exitCode !== null)
            throw new Error("private redis server exited");
          try {
            await access(socket);
            ready = true;
          } catch {
            await new Promise((r) => setTimeout(r, 20));
          }
        }
        if (!ready) throw new Error("private redis socket did not appear");
        await Promise.all(clients.map((c) => c.connect()));
        await verifyAtomicBehavior(clients[0], clients[1]);
      } finally {
        for (const c of clients) c.disconnect();
        if (
          server.pid &&
          server.exitCode === null &&
          server.signalCode === null
        ) {
          const exit = once(server, "exit");
          server.kill("SIGTERM");
          await exit;
        }
        await rm(dir, { recursive: true, force: true });
      }
    },
    10000,
  );

  withLoopbackRedis(
    "validates real TTL and one-time claim on a disposable loopback Redis",
    async () => {
      const port = Number(localPort);
      if (
        !localPort ||
        !/^[1-9][0-9]{3,4}$/.test(localPort) ||
        port < 1024 ||
        port > 65535 ||
        port === 6379
      ) {
        throw new Error(
          "Use a disposable Redis published on a non-default IPv4 loopback port",
        );
      }
      const clients = Array.from(
        { length: 2 },
        () =>
          new Redis({
            host: "127.0.0.1",
            port,
            password: process.env.NATIVE_GRANT_TEST_REDIS_PASSWORD,
            lazyConnect: true,
            enableOfflineQueue: false,
            maxRetriesPerRequest: 0,
            connectTimeout: 2500,
            commandTimeout: 1500,
            retryStrategy: () => null,
          }),
      );
      for (const c of clients) c.on("error", () => {});
      try {
        await Promise.all(clients.map((c) => c.connect()));
        await verifyAtomicBehavior(clients[0], clients[1]);
      } finally {
        for (const c of clients) c.disconnect();
      }
    },
    10_000,
  );
});
