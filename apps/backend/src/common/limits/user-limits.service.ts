import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  Optional,
} from "@nestjs/common";
import { RedisCacheService } from "../redis-cache.service";

export type UserLimit = Readonly<{
  name: string;
  minute?: number;
  day?: number;
}>;

const MINUTE = 60;
const DAY = 24 * 60 * 60;
const LOCAL_KEYS = 20_000;

export class LimitReached extends HttpException {
  constructor(message: string) {
    super(message, HttpStatus.TOO_MANY_REQUESTS);
  }
}

@Injectable()
export class UserLimits {
  private readonly logger = new Logger(UserLimits.name);
  private readonly local = new Map<string, { total: number; until: number }>();

  constructor(@Optional() private readonly cache?: RedisCacheService) {}

  private countHere(key: string, ttlSeconds: number, by: number) {
    const now = Date.now();
    if (this.local.size > LOCAL_KEYS) this.local.clear();
    const known = this.local.get(key);
    const entry =
      known && known.until > now
        ? known
        : { total: 0, until: now + ttlSeconds * 1000 };
    entry.total += by;
    this.local.set(key, entry);
    return entry.total;
  }

  private async count(key: string, ttlSeconds: number, by = 1) {
    return (
      (await this.cache?.count(key, ttlSeconds, by)) ??
      this.countHere(key, ttlSeconds, by)
    );
  }

  async spend(userId: number, limit: UserLimit) {
    const now = Math.floor(Date.now() / 1000);
    const windows = [
      { max: limit.minute, size: MINUTE, text: "Wait a minute and try again." },
      { max: limit.day, size: DAY, text: "You reached today's limit." },
    ];
    for (const { max, size, text } of windows) {
      if (!max) continue;
      const slot = Math.floor(now / size);
      const total = await this.count(
        `limit:${limit.name}:${userId}:${size}:${slot}`,
        size,
      );
      if (total > max) {
        if (total === max + 1)
          this.logger.warn(`Limit ${limit.name}/${size}s reached by ${userId}`);
        throw new LimitReached(`Too many requests. ${text}`);
      }
    }
  }

  async holding<Result>(
    userId: number,
    name: string,
    max: number,
    ttlSeconds: number,
    work: () => Promise<Result>,
  ): Promise<Result> {
    const key = `open:${name}:${userId}`;
    const total = await this.count(key, ttlSeconds);
    try {
      if (total > max)
        throw new LimitReached(
          `Up to ${max} at the same time. Wait for one of them to finish.`,
        );
      return await work();
    } finally {
      await this.count(key, ttlSeconds, -1);
    }
  }
}
