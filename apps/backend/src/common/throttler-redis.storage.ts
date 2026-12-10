import { Injectable } from "@nestjs/common";
import { ThrottlerStorage } from "@nestjs/throttler";
import Redis from "ioredis";
import * as crypto from "crypto";

export interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

const LUA_THROTTLER_SCRIPT = `
local hitKey = KEYS[1]
local blockKey = KEYS[2]
local ttl = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local blockDuration = tonumber(ARGV[3])

local blockTtl = redis.call('PTTL', blockKey)
if blockTtl > 0 then
    local current = tonumber(redis.call('GET', hitKey) or limit)
    local pttl = redis.call('PTTL', hitKey)
    if pttl < 0 then pttl = 0 end
    return {current, pttl, 1, blockTtl}
end

local current = redis.call('INCR', hitKey)
if current == 1 then
    redis.call('PEXPIRE', hitKey, ttl)
end
local pttl = redis.call('PTTL', hitKey)
if pttl < 0 then
    redis.call('PEXPIRE', hitKey, ttl)
    pttl = ttl
end

if current > limit then
    if blockDuration > 0 then
        redis.call('SET', blockKey, '1', 'PX', blockDuration)
        return {current, pttl, 1, blockDuration}
    end
    return {current, pttl, 1, pttl}
end

return {current, pttl, 0, 0}
`;

const SCRIPT_SHA = crypto
  .createHash("sha1")
  .update(LUA_THROTTLER_SCRIPT)
  .digest("hex");

@Injectable()
export class ThrottlerStorageRedisService implements ThrottlerStorage {
  constructor(private readonly redis: Redis) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    _throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const blockKey = `${key}:blocked`;
    let results: [number, number, number, number];
    try {
      results = (await this.redis.evalsha(
        SCRIPT_SHA,
        2,
        key,
        blockKey,
        ttl,
        limit,
        blockDuration,
      )) as [number, number, number, number];
    } catch (err: any) {
      if (err?.message?.includes("NOSCRIPT")) {
        results = (await this.redis.eval(
          LUA_THROTTLER_SCRIPT,
          2,
          key,
          blockKey,
          ttl,
          limit,
          blockDuration,
        )) as [number, number, number, number];
      } else {
        throw err;
      }
    }

    const totalHits = Number(results[0]);
    const pttl = Number(results[1]);
    const isBlocked = Number(results[2]) === 1;
    const blockPttl = Number(results[3]);
    const timeToExpire = Math.max(0, Math.ceil(pttl / 1000));
    const timeToBlockExpire = isBlocked
      ? Math.max(0, Math.ceil(blockPttl / 1000))
      : 0;

    return {
      totalHits,
      timeToExpire,
      isBlocked,
      timeToBlockExpire,
    };
  }
}
