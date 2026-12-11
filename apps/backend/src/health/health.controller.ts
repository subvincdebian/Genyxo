import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Logger,
  Optional,
} from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { DataSource } from "typeorm";
import { RedisService } from "@liaoliaots/nestjs-redis";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import { QUEUE_NAMES } from "../queues/queue.constants";
import { ApiTags, ApiOperation } from "@nestjs/swagger";

@ApiTags("Health")
@SkipThrottle()
@Controller("health")
export class HealthController {
  private readonly logger = new Logger(HealthController.name);
  private static readonly READINESS_CACHE_TTL_MS = 1500;

  private cachedReadiness: {
    isHealthy: boolean;
    payload: {
      status: string;
      checks: Record<string, string>;
      timestamp: string;
    };
    expiresAt: number;
  } | null = null;

  private inFlightReadiness: Promise<{
    isHealthy: boolean;
    payload: {
      status: string;
      checks: Record<string, string>;
      timestamp: string;
    };
  }> | null = null;

  constructor(
    @Optional() private readonly dataSource?: DataSource,
    @Optional() private readonly redisService?: RedisService,
    @Optional()
    @InjectQueue(QUEUE_NAMES.EMAIL)
    private readonly emailQueue?: Queue,
  ) {}

  @ApiOperation({ summary: "Kubernetes liveness probe" })
  @Get(["", "liveness", "live"])
  checkLiveness() {
    return {
      status: "ok",
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    };
  }

  @ApiOperation({ summary: "Kubernetes readiness probe" })
  @Get("readiness")
  async checkReadiness() {
    const now = Date.now();
    if (this.cachedReadiness && now < this.cachedReadiness.expiresAt) {
      if (!this.cachedReadiness.isHealthy) {
        throw new HttpException(
          this.cachedReadiness.payload,
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      return this.cachedReadiness.payload;
    }

    if (!this.inFlightReadiness) {
      this.inFlightReadiness = this.runReadinessChecks()
        .then((result) => {
          this.cachedReadiness = {
            ...result,
            expiresAt: Date.now() + HealthController.READINESS_CACHE_TTL_MS,
          };
          return result;
        })
        .finally(() => {
          this.inFlightReadiness = null;
        });
    }

    const result = await this.inFlightReadiness;

    if (!result.isHealthy) {
      throw new HttpException(result.payload, HttpStatus.SERVICE_UNAVAILABLE);
    }

    return result.payload;
  }

  private async runReadinessChecks() {
    const [database, redis, emailQueue] = await Promise.all([
      this.checkDatabase(),
      this.checkRedis(),
      this.checkEmailQueue(),
    ]);

    const checks: Record<string, string> = {
      database: database.status,
      redis: redis.status,
      emailQueue: emailQueue.status,
    };

    const isHealthy = database.healthy && redis.healthy;

    return {
      isHealthy,
      payload: {
        status: isHealthy ? "ok" : "error",
        checks,
        timestamp: new Date().toISOString(),
      },
    };
  }

  private async checkDatabase(): Promise<{ status: string; healthy: boolean }> {
    if (this.dataSource && this.dataSource.isInitialized) {
      try {
        await this.dataSource.query("SELECT 1");
        return { status: "up", healthy: true };
      } catch (err: any) {
        this.logger.error(`Database health check failed: ${err.message}`);
        return { status: "down", healthy: false };
      }
    }
    if (this.dataSource && !this.dataSource.isInitialized) {
      return { status: "down", healthy: false };
    }
    return { status: "skipped", healthy: true };
  }

  private async checkRedis(): Promise<{ status: string; healthy: boolean }> {
    if (this.redisService) {
      try {
        const client = this.redisService.getOrThrow();
        const pong = await client.ping();
        return pong === "PONG"
          ? { status: "up", healthy: true }
          : { status: "down", healthy: false };
      } catch (err: any) {
        this.logger.error(`Redis health check failed: ${err.message}`);
        return { status: "down", healthy: false };
      }
    }
    return { status: "skipped", healthy: true };
  }

  private async checkEmailQueue(): Promise<{ status: string }> {
    if (this.emailQueue) {
      try {
        const isPaused = await this.emailQueue.isPaused();
        return { status: isPaused ? "paused" : "up" };
      } catch (err: any) {
        this.logger.error(`BullMQ queue check failed: ${err.message}`);
        return { status: "down" };
      }
    }
    return { status: "skipped" };
  }
}
