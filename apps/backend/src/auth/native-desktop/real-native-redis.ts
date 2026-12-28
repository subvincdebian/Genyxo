import { createHash } from "node:crypto";
import type Redis from "ioredis";
import type { CodeStore } from "./native-login";

type Scope = "attempt" | "grant" | "session";
type RedisCommands = Pick<Redis, "get" | "set" | "eval">;
const PREFIX = "genyxo:account:real-native:v1:";
const MAX_RECORD_BYTES = 4096;
const MAX_TTL_MS: Record<Scope, number> = {
  attempt: 900_000,
  grant: 900_000,
  session: 30 * 24 * 60 * 60 * 1000,
};

const COMPARE_DELETE = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
return redis.call('DEL', KEYS[1])
`;
const ADMIT_START = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
if n <= tonumber(ARGV[2]) then return 1 end
return 0
`;

const SIGNAL_TTL_MS = 900_000;

export interface AttemptSignals {
  write(key: string, value: string): Promise<void>;
  read(key: string): Promise<string | null>;
}

export class RealNativeRedisState {
  constructor(private readonly redis: RedisCommands) {}

  store(scope: Scope): CodeStore {
    // Always bind a separate hardcoded namespace. Existing Lab keys and web
    // session markers are never read as consent or native sessions.
    const name = (key: string) => {
      if (!/^(?:[A-Za-z0-9_-]{43}|[a-f0-9]{64})$/.test(key))
        throw new Error("invalid_native_storage_key");
      return PREFIX + scope + ":" + key;
    };
    return {
      create: async (key, value, ttlMs) => {
        if (
          !Number.isSafeInteger(ttlMs) ||
          ttlMs < 1 ||
          ttlMs > MAX_TTL_MS[scope] ||
          Buffer.byteLength(value) > MAX_RECORD_BYTES
        )
          throw new Error("invalid_native_storage_value");
        return (
          (await this.redis.set(name(key), value, "PX", ttlMs, "NX")) === "OK"
        );
      },
      readLive: (key) => this.redis.get(name(key)),
      deleteIfLiveAndEqual: async (key, expected) =>
        (await this.redis.eval(COMPARE_DELETE, 1, name(key), expected)) === 1,
    };
  }

  signals(scope: "waiting" | "outcome"): AttemptSignals {
    const name = (key: string) => {
      if (!/^[a-f0-9]{64}$/.test(key))
        throw new Error("invalid_native_storage_key");
      return PREFIX + scope + ":" + key;
    };
    return {
      write: async (key, value) => {
        await this.redis.set(name(key), value, "PX", SIGNAL_TTL_MS);
      },
      read: (key) => this.redis.get(name(key)),
    };
  }

  async allowStart(address: string | undefined): Promise<boolean> {
    const admit = (scope: string, most: number) =>
      this.redis.eval(ADMIT_START, 1, PREFIX + scope, 60_000, most);
    const own = createHash("sha256")
      .update(address || "unknown")
      .digest("hex")
      .slice(0, 32);
    return (
      (await admit("start-rate:" + own, 20)) === 1 &&
      (await admit("start-rate", 1_200)) === 1
    );
  }
}
