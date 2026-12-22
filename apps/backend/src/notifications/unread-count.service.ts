import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { RedisCacheService } from "../common/redis-cache.service";
import { Notification } from "./notification.entity";

@Injectable()
export class UnreadCountService {
  constructor(
    @InjectRepository(Notification)
    private readonly repo: Repository<Notification>,
    private readonly redisCache: RedisCacheService,
  ) {}

  async getUnreadCount(userId: number): Promise<number> {
    const cacheKey = `unread_count:${userId}`;
    const cached = await this.redisCache.get<number>(cacheKey);
    if (cached !== null && typeof cached === "number") {
      return cached;
    }

    const count = await this.repo.count({
      where: { userId, isRead: false },
    });

    await this.redisCache.set(cacheKey, count, 60);
    return count;
  }
}
