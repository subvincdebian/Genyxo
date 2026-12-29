import { Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { LessThan, type Repository } from "typeorm";
import { requestToken } from "../auth/session-cookie";
import { RedisCacheService } from "../common/redis-cache.service";
import { ActivityDaily, type Surface } from "./daily.entity";
import { DAY_MS, dayOf } from "./days";

const KEEP_DAYS = 400;
const REMEMBERED = 50_000;
const TWO_DAYS_SECONDS = 2 * 24 * 60 * 60;

export interface ActiveRequest {
  headers?: Record<string, string | string[] | undefined>;
}

export function surfaceOf(request: ActiveRequest): Surface {
  const agent = request.headers?.["user-agent"];
  if (typeof agent === "string" && /\b(?:Genyxo|Tauri)\b/i.test(agent))
    return "desktop";
  const bearer = request.headers?.authorization;
  return typeof bearer === "string" &&
    bearer.startsWith("Bearer ") &&
    bearer.slice(7) === requestToken(request)
    ? "api"
    : "web";
}

@Injectable()
export class ActivityService {
  private readonly logger = new Logger(ActivityService.name);
  private readonly known = new Set<string>();
  private knownDay = "";

  constructor(
    @InjectRepository(ActivityDaily)
    private readonly rows: Repository<ActivityDaily>,
    private readonly cache: RedisCacheService,
  ) {}

  async seen(userId: number, surface: Surface, now = Date.now()) {
    const day = dayOf(now);
    if (day !== this.knownDay || this.known.size > REMEMBERED) {
      this.known.clear();
      this.knownDay = day;
    }
    const key = `activity:${day}:${userId}:${surface}`;
    if (this.known.has(key)) return;
    this.known.add(key);
    try {
      if (await this.cache.get(key)) return;
      await this.rows
        .createQueryBuilder()
        .insert()
        .values({ day, userId, surface })
        .orIgnore()
        .execute();
      await this.cache.set(key, 1, TWO_DAYS_SECONDS);
    } catch {
      this.known.delete(key);
      this.logger.warn("Daily activity was not saved");
    }
  }

  async forgetOld(now = Date.now()) {
    const { affected } = await this.rows.delete({
      day: LessThan(dayOf(now - KEEP_DAYS * DAY_MS)),
    });
    return affected ?? 0;
  }
}
