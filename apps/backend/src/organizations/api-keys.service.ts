import { createHash, randomBytes } from "crypto";
import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Optional,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { RedisService } from "@liaoliaots/nestjs-redis";
import { ApiKey } from "@genyxo/db";

export interface CreateApiKeyInput {
  orgId: string;
  workspaceId?: string | null;
  createdByUserId: number;
  name: string;
  scopes: string[];
  spendLimitCents?: number | null;
  rateLimitRpm?: number | null;
  expiresAt?: Date | null;
}

export interface ValidatedApiKeyResult {
  apiKey: ApiKey;
  orgId: string;
  workspaceId?: string | null;
  scopes: string[];
}

const API_KEY_PREFIX = "gx_live_";
const REVOKED_KEY_CACHE_PREFIX = "genyxo:apikey:revoked:";
const RATE_LIMIT_KEY_PREFIX = "genyxo:apikey:rpm:";

export function hashApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey, "utf8").digest("hex");
}

export function publicApiKey(key: ApiKey): Omit<ApiKey, "keyHash"> {
  const { keyHash: _hidden, ...shown } = key;
  return shown;
}

@Injectable()
export class ApiKeysService {
  // In-memory revocation set fallback when Redis is unavailable (e.g. unit tests)
  private readonly localRevokedHashes = new Set<string>();
  private readonly localRpmWindows = new Map<
    string,
    { count: number; windowEnd: number }
  >();

  constructor(
    @InjectRepository(ApiKey)
    private readonly apiKeyRepo: Repository<ApiKey>,
    @Optional()
    private readonly redisService?: RedisService,
  ) {}

  private getRedis() {
    try {
      return this.redisService?.getOrNil() ?? null;
    } catch {
      return null;
    }
  }

  async createKey(
    input: CreateApiKeyInput,
  ): Promise<{ apiKey: ApiKey; rawKey: string }> {
    const secret = randomBytes(24).toString("hex");
    const rawKey = `${API_KEY_PREFIX}${secret}`;
    const keyPrefix = rawKey.slice(0, API_KEY_PREFIX.length + 8);
    const keyHash = hashApiKey(rawKey);

    const entity = this.apiKeyRepo.create({
      orgId: input.orgId,
      workspaceId: input.workspaceId ?? null,
      createdByUserId: input.createdByUserId,
      name: input.name,
      keyPrefix,
      keyHash,
      scopes: input.scopes,
      spendLimitCents: input.spendLimitCents ?? null,
      spentCents: 0,
      rateLimitRpm: input.rateLimitRpm ?? null,
      expiresAt: input.expiresAt ?? null,
      revokedAt: null,
    });

    const saved = await this.apiKeyRepo.save(entity);
    return { apiKey: saved, rawKey };
  }

  async listKeys(orgId: string): Promise<ApiKey[]> {
    return this.apiKeyRepo.find({
      where: { orgId },
      order: { createdAt: "DESC" },
    });
  }

  async rotateKey(
    orgId: string,
    keyId: string,
    actorUserId: number,
  ): Promise<{ apiKey: ApiKey; rawKey: string; revokedKeyId: string }> {
    const existing = await this.apiKeyRepo.findOne({
      where: { id: keyId, orgId },
    });
    if (!existing) {
      throw new UnauthorizedException("API key not found");
    }
    const created = await this.createKey({
      orgId,
      workspaceId: existing.workspaceId ?? null,
      createdByUserId: actorUserId,
      name: existing.name,
      scopes: existing.scopes,
      spendLimitCents: existing.spendLimitCents ?? null,
      rateLimitRpm: existing.rateLimitRpm ?? null,
      expiresAt: existing.expiresAt ?? null,
    });
    await this.revokeKey(orgId, keyId);
    return { ...created, revokedKeyId: keyId };
  }

  async revokeKey(orgId: string, keyId: string): Promise<ApiKey> {
    const key = await this.apiKeyRepo.findOne({
      where: { id: keyId, orgId },
    });
    if (!key) {
      throw new UnauthorizedException("API key not found");
    }

    const revokedAt = new Date();
    await this.apiKeyRepo.update({ id: keyId, orgId }, { revokedAt });
    const saved = { ...key, revokedAt };

    // Real-time revocation: mark hash immediately in Redis & local memory
    this.localRevokedHashes.add(key.keyHash);
    const redis = this.getRedis();
    if (redis) {
      await redis.set(
        `${REVOKED_KEY_CACHE_PREFIX}${key.keyHash}`,
        "1",
        "EX",
        86400 * 30,
      );
    }

    return saved;
  }

  async recordSpend(
    keyId: string,
    orgId: string,
    deltaCents: number,
  ): Promise<void> {
    if (deltaCents <= 0) return;
    await this.apiKeyRepo
      .createQueryBuilder()
      .update(ApiKey)
      .set({ spentCents: () => `spent_cents + ${Math.floor(deltaCents)}` })
      .where("id = :keyId AND org_id = :orgId", { keyId, orgId })
      .execute();
  }

  async validateKey(
    rawKey: string,
    requiredScope?: string,
  ): Promise<ValidatedApiKeyResult> {
    if (!rawKey || !rawKey.startsWith(API_KEY_PREFIX)) {
      throw new UnauthorizedException("Invalid API key format");
    }

    const keyHash = hashApiKey(rawKey);

    // 1. Fast real-time revocation check (O(1) before DB hit)
    if (this.localRevokedHashes.has(keyHash)) {
      throw new UnauthorizedException("API key has been revoked");
    }
    const redis = this.getRedis();
    if (redis) {
      const revoked = await redis.get(`${REVOKED_KEY_CACHE_PREFIX}${keyHash}`);
      if (revoked) {
        throw new UnauthorizedException("API key has been revoked");
      }
    }

    const apiKey = await this.apiKeyRepo.findOne({ where: { keyHash } });
    if (!apiKey) {
      throw new UnauthorizedException("API key not found");
    }

    if (apiKey.revokedAt) {
      this.localRevokedHashes.add(keyHash);
      throw new UnauthorizedException("API key has been revoked");
    }

    if (apiKey.expiresAt && apiKey.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException("API key has expired");
    }

    if (
      apiKey.spendLimitCents !== null &&
      apiKey.spendLimitCents !== undefined &&
      apiKey.spentCents >= apiKey.spendLimitCents
    ) {
      throw new ForbiddenException("API key spend limit exceeded");
    }

    if (
      requiredScope &&
      !apiKey.scopes.includes("*") &&
      !apiKey.scopes.includes(requiredScope)
    ) {
      throw new ForbiddenException(
        `API key missing required scope: ${requiredScope}`,
      );
    }

    // 2. Per-key RPM rate limit check
    if (apiKey.rateLimitRpm && apiKey.rateLimitRpm > 0) {
      await this.enforceRateLimit(apiKey.id, apiKey.rateLimitRpm);
    }

    await this.apiKeyRepo.update(apiKey.id, { lastUsedAt: new Date() });

    return {
      apiKey,
      orgId: apiKey.orgId,
      workspaceId: apiKey.workspaceId,
      scopes: apiKey.scopes,
    };
  }

  private async enforceRateLimit(
    keyId: string,
    limitRpm: number,
  ): Promise<void> {
    const redis = this.getRedis();
    const minuteBucket = Math.floor(Date.now() / 60000);
    if (redis) {
      const redisKey = `${RATE_LIMIT_KEY_PREFIX}${keyId}:${minuteBucket}`;
      const count = await redis.incr(redisKey);
      if (count === 1) {
        await redis.expire(redisKey, 65);
      }
      if (count > limitRpm) {
        throw new HttpException(
          "API key rate limit exceeded",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      return;
    }

    const now = Date.now();
    const existing = this.localRpmWindows.get(keyId);
    if (!existing || existing.windowEnd <= now) {
      this.localRpmWindows.set(keyId, { count: 1, windowEnd: now + 60000 });
      return;
    }
    existing.count += 1;
    if (existing.count > limitRpm) {
      throw new HttpException(
        "API key rate limit exceeded",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
