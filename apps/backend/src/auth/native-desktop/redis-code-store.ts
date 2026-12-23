import type Redis from "ioredis";
import type { CodeStore } from "./native-login";

const prefix = "genyxo:account:native-login:v1:";
const compareDelete = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

/** Existing Account Redis client, explicitly injected. Never auto-connects or falls back. */
export class RedisNativeCodeStore implements CodeStore {
  constructor(private readonly redis: Pick<Redis, "set" | "get" | "eval">) {}

  async create(key: string, value: string, ttlMs: number): Promise<boolean> {
    return (
      (await this.redis.set(prefix + key, value, "PX", ttlMs, "NX")) === "OK"
    );
  }

  readLive(key: string): Promise<string | null> {
    return this.redis.get(prefix + key);
  }

  async deleteIfLiveAndEqual(key: string, expected: string): Promise<boolean> {
    return (
      (await this.redis.eval(compareDelete, 1, prefix + key, expected)) === 1
    );
  }
}
