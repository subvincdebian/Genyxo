import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import {
  Brackets,
  type EntityManager,
  IsNull,
  MoreThan,
  MoreThanOrEqual,
  type Repository,
} from "typeorm";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";
import { Conversation } from "../chat/conversation.entity";
import { RedisCacheService } from "../common/redis-cache.service";
import { ActivityDaily } from "../metrics/daily.entity";
import { DAY_MS, dayOf, dayStart } from "../metrics/days";
import { ProductMetrics } from "../metrics/product-metrics.service";
import { NotificationType } from "../notifications/notification.entity";
import { NotificationsGateway } from "../notifications/notifications.gateway";
import { NotificationsService } from "../notifications/notifications.service";
import { toCsv } from "../staff/csv";
import type { StaffActor } from "../staff/staff.guard";
import { StaffMember } from "../staff/staff-member.entity";
import { allows } from "../staff/staff-roles";
import { SupportTicket } from "../support/support.entity";
import {
  Transaction,
  TransactionStatus,
  TransactionType,
} from "../transactions/transaction.entity";
import { AuthSession } from "../users/auth-session.entity";
import { User } from "../users/user.entity";
import { UsersService } from "../users/users.service";
import type { PaymentsQueryDto, UsersQueryDto } from "./dto/admin.dto";

export const SUPPORT_GIFT_LIMIT = 500;
export const SUPPORT_GIFT_DAY_LIMIT = 2_000;
const GIFT = "ADMIN_MANUAL";
const EXPORT_ROWS = 10_000;

const contains = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;
const asId = (text: string) =>
  /^#?\d{1,9}$/.test(text) ? Number(text.replace("#", "")) : null;
const paged = (total: number, page: number, limit: number) => ({
  total,
  page,
  lastPage: Math.max(1, Math.ceil(total / limit)),
});

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Transaction)
    private readonly transactions: Repository<Transaction>,
    private readonly notifications: NotificationsService,
    private readonly gateway: NotificationsGateway,
    private readonly cache: RedisCacheService,
    private readonly audit: AuditService,
    private readonly accounts: UsersService,
    private readonly metrics: ProductMetrics,
  ) {}

  private findUsers(query: UsersQueryDto) {
    const search = this.users
      .createQueryBuilder("u")
      .select([
        "u.id",
        "u.email",
        "u.name",
        "u.role",
        "u.credits",
        "u.isEmailVerified",
      ])
      .addSelect(["u.createdAt", "u.blockedAt"]);
    if (query.q)
      search.andWhere(
        new Brackets((where) => {
          where
            .where("LOWER(u.email) LIKE LOWER(:q)", { q: contains(query.q!) })
            .orWhere("LOWER(u.name) LIKE LOWER(:q)");
          const id = asId(query.q!);
          if (id) where.orWhere("u.id = :id", { id });
        }),
      );
    const related = (
      entity: typeof StaffMember | typeof Transaction | typeof ActivityDaily,
      condition: string,
      wanted: boolean,
      parameters: Record<string, unknown> = {},
    ) => {
      const inner = search
        .subQuery()
        .select("r.userId")
        .from(entity, "r")
        .where("r.userId = u.id")
        .andWhere(condition)
        .getQuery();
      search.andWhere(`${wanted ? "" : "NOT "}EXISTS ${inner}`, parameters);
    };
    if (query.role) related(StaffMember, "1 = 1", query.role === "staff");
    if (query.verified !== undefined)
      search.andWhere("u.isEmailVerified = :verified", {
        verified: query.verified,
      });
    if (query.blocked !== undefined)
      search.andWhere(
        query.blocked ? "u.blockedAt IS NOT NULL" : "u.blockedAt IS NULL",
      );
    if (query.paying !== undefined)
      related(
        Transaction,
        "r.type = :bought AND r.status = :paid AND r.provider <> :gift AND r.amount > 0",
        query.paying,
        {
          bought: TransactionType.PURCHASE,
          paid: TransactionStatus.APPROVED,
          gift: GIFT,
        },
      );
    if (query.activeDays)
      related(ActivityDaily, "r.day >= :since", true, {
        since: dayOf(Date.now() - (query.activeDays - 1) * DAY_MS),
      });
    if (query.minBalance !== undefined)
      search.andWhere("u.credits >= :balance", { balance: query.minBalance });
    const [column, order] = (
      {
        newest: ["u.id", "DESC"],
        oldest: ["u.id", "ASC"],
        balance: ["u.credits", "DESC"],
        name: ["u.name", "ASC"],
      } as const
    )[query.sort ?? "newest"];
    search.orderBy(column, order);
    if (column !== "u.id") search.addOrderBy("u.id", "DESC");
    return search;
  }

  async getAllUsers(query: UsersQueryDto) {
    const { page = 1, limit = 20 } = query;
    const [rows, total] = await this.findUsers(query)
      .take(limit)
      .skip((page - 1) * limit)
      .getManyAndCount();
    return {
      data: rows.map((user) => ({
        id: user.id,
        email: user.email,
        name: user.name ?? null,
        verified: user.isEmailVerified,
        credits: Number(user.credits),
        createdAt: user.createdAt ?? null,
        blocked: Boolean(user.blockedAt),
      })),
      meta: paged(total, page, limit),
    };
  }

  async contacts(query: UsersQueryDto) {
    const { data, meta } = await this.getAllUsers({
      q: query.q,
      page: query.page,
      limit: query.limit,
    });
    return {
      data: data.map(({ id, email, name }) => ({ id, email, name })),
      meta,
    };
  }

  async user(actor: StaffActor, id: number) {
    const manager = this.users.manager;
    const user = await this.findUsers({})
      .andWhere("u.id = :userId", { userId: id })
      .getOne();
    if (!user) throw new NotFoundException("This person was not found.");
    const [
      sessions,
      chats,
      tickets,
      lastActive,
      staff,
      payments,
      recent,
      gifts,
    ] = await Promise.all([
      manager.count(AuthSession, {
        where: {
          userId: id,
          revokedAt: IsNull(),
          expiresAt: MoreThan(new Date()),
        },
      }),
      manager.count(Conversation, { where: { userId: id } }),
      manager.find(SupportTicket, {
        where: { userId: id },
        select: { id: true, subject: true, status: true, createdAt: true },
        order: { id: "DESC" },
        take: 10,
      }),
      manager.findOne(ActivityDaily, {
        where: { userId: id },
        order: { day: "DESC" },
      }),
      manager.exists(StaffMember, { where: { userId: id } }),
      allows(actor.role, "payments.read")
        ? this.metrics.paidOrdersOf(id)
        : null,
      allows(actor.role, "payments.read")
        ? this.transactions.find({
            where: { userId: id, type: TransactionType.PURCHASE },
            select: {
              id: true,
              amount: true,
              creditsAmount: true,
              status: true,
              provider: true,
              createdAt: true,
            },
            order: { id: "DESC" },
            take: 10,
          })
        : null,
      this.transactions.find({
        where: { userId: id, provider: GIFT },
        select: {
          id: true,
          creditsAmount: true,
          description: true,
          createdAt: true,
        },
        order: { id: "DESC" },
        take: 5,
      }),
    ]);
    return {
      id: user.id,
      email: user.email,
      name: user.name ?? null,
      verified: user.isEmailVerified,
      credits: Number(user.credits),
      createdAt: user.createdAt ?? null,
      blockedAt: user.blockedAt ?? null,
      lastActiveDay: lastActive?.day ?? null,
      staff,
      sessions,
      chats,
      tickets,
      gifts,
      payments: payments && { ...payments, recent },
      giftLimit:
        actor.role === "support"
          ? { each: SUPPORT_GIFT_LIMIT, day: SUPPORT_GIFT_DAY_LIMIT }
          : null,
    };
  }

  private findPayments(query: PaymentsQueryDto) {
    const search = this.transactions
      .createQueryBuilder("t")
      .leftJoin("t.user", "u")
      .select([
        "t.id",
        "t.amount",
        "t.creditsAmount",
        "t.status",
        "t.type",
        "t.provider",
        "t.createdAt",
        "t.userId",
        "t.description",
        "u.id",
        "u.email",
        "u.name",
      ]);
    if (query.q)
      search.andWhere(
        new Brackets((where) => {
          where
            .where("LOWER(u.email) LIKE LOWER(:q)", { q: contains(query.q!) })
            .orWhere("LOWER(u.name) LIKE LOWER(:q)")
            .orWhere("t.externalId = :exact", { exact: query.q })
            .orWhere("t.paymentId = :exact");
          const id = asId(query.q!);
          if (id) where.orWhere("t.id = :id", { id });
        }),
      );
    if (query.status)
      search.andWhere("t.status = :status", { status: query.status });
    const kind = query.kind ?? "purchase";
    if (kind === "gift") search.andWhere("t.provider = :gift", { gift: GIFT });
    else
      search
        .andWhere("t.type = :type", {
          type: {
            purchase: TransactionType.PURCHASE,
            spend: TransactionType.SPEND,
            refund: TransactionType.REFUND,
          }[kind],
        })
        .andWhere("t.provider <> :gift", { gift: GIFT });
    if (query.from)
      search.andWhere("t.createdAt >= :from", {
        from: dayStart(query.from.slice(0, 10)),
      });
    if (query.to)
      search.andWhere("t.createdAt < :to", {
        to: new Date(dayStart(query.to.slice(0, 10)).getTime() + DAY_MS),
      });
    const [column, order] = (
      {
        newest: ["t.id", "DESC"],
        oldest: ["t.id", "ASC"],
        amount: ["t.amount", "DESC"],
      } as const
    )[query.sort ?? "newest"];
    search.orderBy(column, order);
    if (column !== "t.id") search.addOrderBy("t.id", "DESC");
    return search;
  }

  async getAllTransactions(query: PaymentsQueryDto) {
    const { page = 1, limit = 20 } = query;
    const [data, total] = await this.findPayments(query)
      .take(limit)
      .skip((page - 1) * limit)
      .getManyAndCount();
    return { data, meta: paged(total, page, limit) };
  }

  async paymentsFile(actor: StaffActor, query: PaymentsQueryDto) {
    const rows = await this.findPayments(query).take(EXPORT_ROWS).getMany();
    await this.record(actor, AuditAction.DATA_EXPORTED, null, {
      resource: "transactions",
      newValues: { rows: rows.length },
    });
    return toCsv(
      [
        "order",
        "date",
        "email",
        "status",
        "type",
        "provider",
        "usd",
        "credits",
        "description",
      ],
      rows.map((row) => [
        row.id,
        row.createdAt,
        row.user?.email,
        row.status,
        row.type,
        row.provider,
        row.amount,
        row.creditsAmount,
        row.description,
      ]),
    );
  }

  async search(actor: StaffActor, q: string) {
    if (q.length < 2 && !asId(q))
      return { users: [], payments: [], tickets: [] };
    const page = { q, page: 1, limit: 5 };
    const [users, payments, tickets] = await Promise.all([
      allows(actor.role, "users.read") || allows(actor.role, "users.contacts")
        ? this.contacts(page)
        : null,
      allows(actor.role, "payments.read")
        ? this.getAllTransactions(page)
        : null,
      allows(actor.role, "tickets.read")
        ? this.users.manager
            .getRepository(SupportTicket)
            .createQueryBuilder("t")
            .select(["t.id", "t.subject", "t.status"])
            .where("LOWER(t.subject) LIKE LOWER(:q) OR t.id = :id", {
              q: contains(q),
              id: asId(q) ?? 0,
            })
            .orderBy("t.id", "DESC")
            .take(5)
            .getMany()
        : [],
    ]);
    return {
      users: users?.data ?? [],
      payments: (payments?.data ?? []).map((row) => ({
        id: row.id,
        amount: row.amount,
        status: row.status,
        email: row.user?.email ?? null,
      })),
      tickets,
    };
  }

  async giveCredits(actor: StaffActor, userId: number, amount: number) {
    if (!Number.isInteger(amount) || amount < 1 || amount > 1_000_000)
      throw new BadRequestException(
        "The amount must be a whole number from 1 to 1,000,000.",
      );
    if (actor.role !== "support") return this.credit(actor, userId, amount);
    if (amount > SUPPORT_GIFT_LIMIT)
      throw new ForbiddenException(
        `You can give up to ${SUPPORT_GIFT_LIMIT} credits at a time.`,
      );
    if (actor.userId === userId)
      throw new ForbiddenException("You can not give credits to yourself.");
    const release = await this.cache.lock(
      `staff-gift:${actor.userId}`,
      30_000,
      5_000,
    );
    if (!release)
      throw new ConflictException("Another gift is in progress. Try again.");
    try {
      const given = await this.transactions.sum("creditsAmount", {
        provider: GIFT,
        description: this.giftNote(actor),
        createdAt: MoreThanOrEqual(dayStart(dayOf(Date.now()))),
      });
      if (Number(given ?? 0) + amount > SUPPORT_GIFT_DAY_LIMIT)
        throw new ForbiddenException(
          `You can give up to ${SUPPORT_GIFT_DAY_LIMIT} credits a day.`,
        );
      return await this.credit(actor, userId, amount);
    } finally {
      await release();
    }
  }

  private giftNote(actor: StaffActor) {
    return `Manual credit allocation by admin #${actor.userId}`;
  }

  private async credit(actor: StaffActor, userId: number, amount: number) {
    const before = await this.users.manager.transaction(async (manager) => {
      const user = await this.lockUser(manager, userId);
      await manager.increment(User, { id: userId }, "credits", amount);
      await manager.insert(Transaction, {
        userId,
        creditsAmount: amount,
        amount: 0,
        status: TransactionStatus.APPROVED,
        type: TransactionType.PURCHASE,
        description: this.giftNote(actor),
        provider: GIFT,
      });
      return Number(user.credits || 0);
    });
    await this.cache.invalidate(userId);
    await this.notifications
      .notify(userId, {
        category: "billing",
        title: "Credits added",
        message: `${amount} credits were added to your account by our team.`,
        type: NotificationType.SYSTEM,
        link: "/profile#billing",
        action: "View billing",
      })
      .catch(() => this.logger.warn("A credit notice was not sent"));
    await this.record(actor, AuditAction.CREDITS_MANUAL_ADD, userId, {
      oldValues: { credits: before },
      newValues: { credits: before + amount },
      metadata: { amount },
    });
    return { id: userId, credits: before + amount };
  }

  private async lockUser(manager: EntityManager, id: number) {
    const user = await manager.findOne(User, {
      where: { id },
      select: ["id", "credits"],
      lock: { mode: "pessimistic_write" },
    });
    if (!user) throw new NotFoundException("This person was not found.");
    return user;
  }

  async block(actor: StaffActor, userId: number) {
    await this.users.manager.transaction(async (manager) => {
      await this.lockUser(manager, userId);
      if (
        await manager.exists(StaffMember, {
          where: { userId, status: "active" },
        })
      )
        throw new ConflictException(
          "This person is on the team. Suspend them on the Team page first.",
        );
      await manager.update(User, userId, { blockedAt: new Date() });
    });
    await this.endSessions(userId);
    await this.record(actor, AuditAction.USER_BLOCKED, userId);
  }

  async unblock(actor: StaffActor, userId: number) {
    const { affected } = await this.users.update(userId, { blockedAt: null });
    if (!affected) throw new NotFoundException("This person was not found.");
    await this.record(actor, AuditAction.USER_UNBLOCKED, userId);
  }

  async signOut(actor: StaffActor, userId: number) {
    await this.endSessions(userId);
    await this.record(actor, AuditAction.USER_SIGNED_OUT, userId);
  }

  private async endSessions(userId: number) {
    await this.accounts.endAllSessions(userId);
    await this.users.manager.update(
      AuthSession,
      { userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    this.gateway.revokeSessions(userId);
  }

  private record(
    actor: StaffActor,
    action: AuditAction,
    userId: number | null,
    extra: {
      resource?: string;
      oldValues?: Record<string, unknown>;
      newValues?: Record<string, unknown>;
      metadata?: Record<string, unknown>;
    } = {},
  ) {
    return this.audit.record({
      action,
      actorId: actor.userId,
      userId,
      resource: "users",
      resourceId: userId === null ? null : String(userId),
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
      ...extra,
    });
  }
}
