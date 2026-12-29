import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import type { Repository } from "typeorm";
import { RedisCacheService } from "../common/redis-cache.service";
import { Role } from "../users/role.enum";
import { User } from "../users/user.entity";
import { StaffMember } from "./staff-member.entity";

export const ELEVATED_SECONDS = 12 * 60 * 60;
export const FRESH_MS = 15 * 60 * 1000;
const SEEN_MS = 5 * 60 * 1000;

interface Pass {
  userId: number;
  accessVersion: number;
  codeAt: number;
}

export interface PassHolder {
  userId: number;
  sessionId: string;
  accessVersion: number;
}

@Injectable()
export class StaffAccess {
  constructor(
    @InjectRepository(StaffMember)
    private readonly members: Repository<StaffMember>,
    private readonly cache: RedisCacheService,
  ) {}

  private key(sessionId: string) {
    return `staff_pass:${sessionId}`;
  }

  async member(userId: number) {
    const member =
      (await this.members.findOne({ where: { userId } })) ??
      (await this.firstOwner(userId));
    if (member && Date.now() - (member.lastSeenAt?.getTime() ?? 0) > SEEN_MS)
      await this.members.update(member.id, { lastSeenAt: new Date() });
    return member;
  }

  async isActive(userId: number) {
    return this.members.exists({ where: { userId, status: "active" } });
  }

  private async firstOwner(userId: number) {
    const user = await this.members.manager.findOne(User, {
      where: { id: userId },
      select: ["id", "role"],
    });
    if (user?.role !== Role.ADMIN || (await this.members.count())) return null;
    await this.members
      .createQueryBuilder()
      .insert()
      .values({ userId, role: "owner", status: "active", addedBy: null })
      .orIgnore()
      .execute();
    return this.members.findOne({ where: { userId } });
  }

  async grant(holder: PassHolder, now = Date.now()) {
    const pass: Pass = {
      userId: holder.userId,
      accessVersion: holder.accessVersion,
      codeAt: now,
    };
    await this.cache.set(this.key(holder.sessionId), pass, ELEVATED_SECONDS);
  }

  async pass(holder: PassHolder, now = Date.now()) {
    const pass = await this.cache.get<Pass>(this.key(holder.sessionId));
    if (
      !pass ||
      pass.userId !== holder.userId ||
      pass.accessVersion !== holder.accessVersion ||
      !(now - pass.codeAt < ELEVATED_SECONDS * 1000)
    )
      return null;
    return {
      fresh: now - pass.codeAt < FRESH_MS,
      freshUntil: new Date(pass.codeAt + FRESH_MS).toISOString(),
      until: new Date(pass.codeAt + ELEVATED_SECONDS * 1000).toISOString(),
    };
  }

  async drop(sessionId: string) {
    await this.cache.del(this.key(sessionId));
  }
}
