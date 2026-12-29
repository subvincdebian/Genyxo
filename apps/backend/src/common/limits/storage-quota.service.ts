import {
  HttpException,
  HttpStatus,
  Injectable,
  Optional,
} from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import type { DataSource } from "typeorm";
import { RedisCacheService } from "../redis-cache.service";

export const STORAGE_BYTES = 1024 * 1024 * 1024;
const REMEMBER_SECONDS = 600;

@Injectable()
export class StorageQuota {
  constructor(
    @InjectDataSource() private readonly source: DataSource,
    @Optional() private readonly cache?: RedisCacheService,
  ) {}

  private async measure(userId: number) {
    const postgres = this.source.options.type === "postgres";
    const owner = postgres ? '"userId" = $1' : "userId = ?";
    const sizes = await Promise.all(
      [
        ["chat_library_items", "content"],
        ["generated_media", "data"],
        ["chat_artifact_versions", "content"],
        ["support_files", "data"],
      ].map(([table, column]) =>
        this.source.query(
          `SELECT COALESCE(SUM(${postgres ? "OCTET_LENGTH" : "LENGTH"}(${column})), 0) AS size FROM ${table} WHERE ${owner}`,
          [userId],
        ),
      ),
    );
    return sizes.reduce(
      (total: number, rows) => total + Number(rows?.[0]?.size ?? 0),
      0,
    );
  }

  async reserve(userId: number, bytes: number) {
    const key = `storage:${userId}`;
    const known = await this.cache?.get<number>(key);
    const used = typeof known === "number" ? known : await this.measure(userId);
    if (typeof known !== "number")
      await this.cache?.set(key, used, REMEMBER_SECONDS);
    if (used + bytes > STORAGE_BYTES)
      throw new HttpException(
        "Your 1 GB of storage is full. Delete files you no longer need and empty the trash.",
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
    await this.cache?.count(key, REMEMBER_SECONDS, Math.ceil(bytes));
  }
}
