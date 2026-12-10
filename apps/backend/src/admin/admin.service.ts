import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { User } from "../users/user.entity";
import {
  Transaction,
  TransactionStatus,
  TransactionType,
} from "../transactions/transaction.entity";
import { SupportTicket } from "../support/support.entity";
import { PaginationQueryDto } from "../common/dto/pagination-query.dto";
import { NotificationsService } from "../notifications/notifications.service";
import { NotificationType } from "../notifications/notification.entity";
import { RedisCacheService } from "../common/redis-cache.service";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    @InjectRepository(User)
    private userRepo: Repository<User>,
    @InjectRepository(Transaction)
    private transactionRepo: Repository<Transaction>,
    @InjectRepository(SupportTicket)
    private ticketRepo: Repository<SupportTicket>,
    private readonly notificationsService: NotificationsService,
    private readonly redisCache: RedisCacheService,
    private readonly auditService: AuditService,
  ) {}

  async getAllUsers(paginationQuery: PaginationQueryDto) {
    const { page = 1, limit = 10 } = paginationQuery;
    const skip = (page - 1) * limit;

    const [data, total] = await this.userRepo.findAndCount({
      select: ["id", "email", "name", "role", "credits"],
      order: { id: "DESC" },
      take: limit,
      skip: skip,
    });

    return {
      data,
      meta: {
        total,
        page,
        lastPage: Math.ceil(total / limit),
      },
    };
  }

  async getAllTransactions(paginationQuery: PaginationQueryDto) {
    const { page = 1, limit = 20 } = paginationQuery;
    const skip = (page - 1) * limit;

    const [data, total] = await this.transactionRepo.findAndCount({
      relations: {
        user: true,
      },
      select: {
        id: true,
        amount: true,
        creditsAmount: true,
        status: true,
        type: true,
        provider: true,
        createdAt: true,
        userId: true,
        description: true,
        user: {
          id: true,
          email: true,
          name: true,
          role: true,
        },
      },
      order: { id: "DESC" },
      take: limit,
      skip: skip,
    });

    return {
      data,
      meta: {
        total,
        page,
        lastPage: Math.ceil(total / limit),
      },
    };
  }

  async getAllTickets(paginationQuery: PaginationQueryDto) {
    const { page = 1, limit = 10 } = paginationQuery;
    const skip = (page - 1) * limit;

    const [data, total] = await this.ticketRepo.findAndCount({
      relations: {
        user: true,
      },
      select: {
        id: true,
        subject: true,
        message: true,
        status: true,
        priority: true,
        adminResponse: true,
        createdAt: true,
        updatedAt: true,
        userId: true,
        user: {
          id: true,
          email: true,
          name: true,
          role: true,
        },
      },
      order: { id: "DESC" },
      take: limit,
      skip: skip,
    });

    return {
      data,
      meta: {
        total,
        page,
        lastPage: Math.ceil(total / limit),
      },
    };
  }

  async manualAddCredits(
    userId: number,
    amount: number,
    actorId?: number,
    auditMeta?: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const creditsToAdd = Number(amount);
    if (
      !Number.isFinite(creditsToAdd) ||
      creditsToAdd <= 0 ||
      creditsToAdd > 1_000_000
    ) {
      throw new BadRequestException(
        "Amount must be a positive number up to 1,000,000",
      );
    }

    const { user, previousCredits } = await this.userRepo.manager.transaction(
      async (manager) => {
        const lockedUser = await manager.findOne(User, {
          where: { id: userId },
          select: ["id", "credits"],
          lock: { mode: "pessimistic_write" },
        });
        if (!lockedUser) {
          throw new NotFoundException(`User with ID ${userId} not found`);
        }

        const prev = Number(lockedUser.credits || 0);
        await manager.increment(User, { id: userId }, "credits", creditsToAdd);
        const ledger = manager.create(Transaction, {
          userId,
          creditsAmount: creditsToAdd,
          amount: 0,
          status: TransactionStatus.APPROVED,
          type: TransactionType.PURCHASE,
          description: `Manual credit allocation by admin${actorId ? ` #${actorId}` : ""}`,
          provider: "ADMIN_MANUAL",
        });
        await manager.save(Transaction, ledger);
        lockedUser.credits = prev + creditsToAdd;
        return { user: lockedUser, previousCredits: prev };
      },
    );

    await this.redisCache.invalidate(userId);

    try {
      await this.notificationsService.notify(userId, {
        category: "billing",
        title: "Credits added",
        message: `${creditsToAdd} credits were added to your account by our team.`,
        type: NotificationType.SYSTEM,
        link: "/profile#billing",
        action: "View billing",
      });
    } catch (err: any) {
      this.logger.warn(
        `Failed to send credit notification to user ${userId}: ${err?.message}`,
      );
    }

    await this.auditService.record({
      action: AuditAction.CREDITS_MANUAL_ADD,
      actorId: actorId ?? null,
      userId,
      resource: "users",
      resourceId: String(userId),
      oldValues: { credits: previousCredits },
      newValues: { credits: user.credits },
      ipAddress: auditMeta?.ipAddress ?? null,
      userAgent: auditMeta?.userAgent ?? null,
      metadata: { amount: creditsToAdd },
    });

    return user;
  }
}
