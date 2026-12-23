import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import * as bcrypt from "bcrypt";
import { User } from "../users/user.entity";
import { UsersService } from "../users/users.service";
import { Transaction } from "../transactions/transaction.entity";
import { readAccountUsage } from "./profile-usage";
import { NotificationsGateway } from "../notifications/notifications.gateway";

@Injectable()
export class ProfileService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Transaction)
    private readonly transactions: Repository<Transaction>,
    private readonly userService: UsersService,
    private readonly notifications: NotificationsGateway,
  ) {}

  disconnectSession(id: string) {
    this.notifications.revokeSession(id);
  }
  async updateInteractionSettings(
    userId: number,
    patch: Record<string, unknown>,
  ) {
    const settings = await this.userService.updateInteractionSettings(
      userId,
      patch,
    );
    this.notifications.sendInteractionSettings(userId, settings);
    return settings;
  }

  async security(userId: number) {
    const user = await this.users.findOne({
      where: { id: userId },
      select: ["id", "password", "isEmailVerified", "googleId", "facebookId"],
    });
    if (!user) throw new UnauthorizedException();
    return {
      hasPassword: Boolean(user.password),
      emailVerified: user.isEmailVerified,
      providers: [
        user.googleId ? "Google" : null,
        user.facebookId ? "Facebook" : null,
      ].filter(Boolean),
    };
  }

  async changePassword(
    userId: number,
    currentPassword: string,
    newPassword: string,
  ) {
    if (Buffer.byteLength(newPassword, "utf8") > 72)
      throw new BadRequestException(
        "New password must be at most 72 UTF-8 bytes.",
      );
    // Lock the account so concurrent changes cannot both accept an old password.
    await this.users.manager.transaction(async (manager) => {
      const user = await manager.findOne(User, {
        where: { id: userId },
        select: ["id", "password"],
        lock: { mode: "pessimistic_write" },
      });
      if (
        !user?.password ||
        !(await bcrypt.compare(currentPassword, user.password))
      )
        throw new BadRequestException("Current password is incorrect.");
      if (await bcrypt.compare(newPassword, user.password))
        throw new BadRequestException("Choose a different password.");
      await manager.update(User, userId, {
        password: await bcrypt.hash(newPassword, 12),
        resetPasswordToken: null,
        resetPasswordExpires: null,
      });
      await manager.increment(User, { id: userId }, "sessionVersion", 1);
    });
    await this.userService.invalidateUserCache(userId);
    this.notifications.revokeSessions(userId);
    return { status: "success" };
  }

  async revokeSessions(userId: number) {
    await this.users.increment({ id: userId }, "sessionVersion", 1);
    await this.userService.invalidateUserCache(userId);
    this.notifications.revokeSessions(userId);
    return { status: "success" };
  }

  async usage(userId: number, period = 30) {
    if (![7, 30, 90].includes(period))
      throw new BadRequestException("Period must be 7, 30 or 90 days.");
    return readAccountUsage(this.transactions, userId, period as 7 | 30 | 90);
  }
}
