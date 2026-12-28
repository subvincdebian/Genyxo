import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { IsNull, type DataSource, type EntityManager } from "typeorm";
import { AuditLog } from "../audit/entities/audit-log.entity";
import { BillingProfile } from "../billing/billing-profile.entity";
import { Conversation } from "../chat/conversation.entity";
import {
  KnowledgeChunk,
  KnowledgeSource,
} from "../chat/knowledge/knowledge.entity";
import {
  ChatArtifact,
  ChatArtifactVersion,
} from "../chat/artifacts/artifact.entity";
import { ChatHandoff } from "../chat/handoff/handoff.entity";
import { ChatLibraryItem } from "../chat/library-item.entity";
import { GeneratedMedia } from "../chat/media/generated-media.entity";
import { Message } from "../chat/message.entity";
import { ChatProject } from "../chat/project.entity";
import { WorkspaceRecord } from "../chat/workspace/workspace-record.entity";
import { IntegrationAction } from "../integrations/integration-action.entity";
import { IntegrationConnection } from "../integrations/integration-connection.entity";
import {
  Notification,
  NotificationType,
} from "../notifications/notification.entity";
import { IntegrationsService } from "../integrations/integrations.service";
import { InvoicesService } from "../invoices/invoices.service";
import { NotificationsGateway } from "../notifications/notifications.gateway";
import { NotificationsService } from "../notifications/notifications.service";
import { ActivityDaily } from "../metrics/daily.entity";
import { StaffMember } from "../staff/staff-member.entity";
import { SupportTicket } from "../support/support.entity";
import { SupportFile, SupportMessage } from "../support/support-message.entity";
import { OwnerProof } from "./owner-proof.service";
import { AuthSession } from "../users/auth-session.entity";
import { Role } from "../users/role.enum";
import { User } from "../users/user.entity";
import { UsersService } from "../users/users.service";

export const PAUSE_DAYS = 14;
const DAY = 86_400_000;
const EVERY = 3_600_000;
const FIRST = 30_000;
const KIND = "account-deletion";
const KEY = "request";

const owned = [
  KnowledgeChunk,
  KnowledgeSource,
  ChatArtifactVersion,
  ChatArtifact,
  ChatHandoff,
  ChatLibraryItem,
  GeneratedMedia,
  Message,
  Conversation,
  ChatProject,
  IntegrationAction,
  IntegrationConnection,
  Notification,
  SupportFile,
  SupportMessage,
  SupportTicket,
  ActivityDaily,
  StaffMember,
  BillingProfile,
  AuthSession,
  WorkspaceRecord,
] as const;

@Injectable()
export class AccountDeletionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AccountDeletionService.name);
  private first?: NodeJS.Timeout;
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly users: UsersService,
    private readonly notifications: NotificationsService,
    private readonly gateway: NotificationsGateway,
    private readonly integrations: IntegrationsService,
    private readonly invoices: InvoicesService,
    readonly owner: OwnerProof,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === "test" || process.env.VERCEL) return;
    const tick = () => {
      void this.runDue().catch(() => undefined);
      void this.invoices
        .eraseExpired()
        .catch(() => this.logger.error("Old invoice buyers were not erased"));
    };
    this.first = setTimeout(tick, FIRST);
    this.timer = setInterval(tick, EVERY);
    this.first.unref();
    this.timer.unref();
  }
  onModuleDestroy() {
    clearTimeout(this.first);
    clearInterval(this.timer);
  }

  private row(userId: number, manager: EntityManager = this.source.manager) {
    return manager
      .getRepository(WorkspaceRecord)
      .findOne({ where: { userId, kind: KIND, recordKey: KEY } });
  }

  async status(userId: number) {
    const row = await this.row(userId);
    return {
      pending: Boolean(row),
      requestedAt: row ? String(row.data.requestedAt) : null,
      dueAt: row ? String(row.data.dueAt) : null,
      days: PAUSE_DAYS,
    };
  }

  async request(userId: number, email: unknown, now = new Date()) {
    const user = await this.users.findOneById(userId);
    if (!user) throw new NotFoundException("Account not found");
    if (user.role === Role.ADMIN)
      throw new ForbiddenException("An administrator account stays");
    if (
      typeof email !== "string" ||
      email.trim().toLowerCase() !== user.email.toLowerCase()
    )
      throw new BadRequestException("The email does not match the account");
    if (await this.row(userId)) return this.status(userId);
    const dueAt = new Date(now.getTime() + PAUSE_DAYS * DAY);
    const data: WorkspaceRecord["data"] = {
      requestedAt: now.toISOString(),
      dueAt: dueAt.toISOString(),
    };
    await this.source.getRepository(WorkspaceRecord).upsert(
      {
        userId,
        kind: KIND,
        recordKey: KEY,
        data,
      },
      ["userId", "kind", "recordKey"],
    );
    await this.tell(
      userId,
      "Your account will be deleted",
      `Your chats, files and settings will be deleted on ${dueAt.toISOString().slice(0, 10)}. Until then everything works as usual and you can cancel the deletion in Settings, Data. If you did not ask for this, cancel it and sign out on all devices.`,
    );
    return this.status(userId);
  }

  async cancel(userId: number) {
    const { affected } = await this.source
      .getRepository(WorkspaceRecord)
      .delete({ userId, kind: KIND, recordKey: KEY });
    if (affected)
      await this.tell(
        userId,
        "Account deletion is cancelled",
        "Your account and everything in it stay as they are.",
      );
    return this.status(userId);
  }

  async tellAboutExport(userId: number, now = new Date()) {
    const today = now.toISOString().slice(0, 10);
    const records = this.source.getRepository(WorkspaceRecord);
    const where = {
      userId,
      kind: "account-export" as const,
      recordKey: "last",
    };
    const last = await records.findOne({ where });
    if (last?.data.day === today) return;
    const data: WorkspaceRecord["data"] = { day: today };
    await records.upsert({ ...where, data }, ["userId", "kind", "recordKey"]);
    await this.tell(
      userId,
      "A copy of your data was downloaded",
      "Your chats and account data were saved from Genyxo. If this was not you, sign out on all devices and change your password.",
    );
  }

  private async tell(userId: number, title: string, message: string) {
    await this.notifications
      .notify(userId, {
        category: "security",
        title,
        message,
        type: NotificationType.SYSTEM,
        link: "/profile#data",
        action: "Open settings",
      })
      .catch(() => this.logger.warn("Account deletion notice was not sent"));
  }

  async runDue(now = new Date()) {
    const rows = await this.source
      .getRepository(WorkspaceRecord)
      .find({ where: { kind: KIND }, order: { id: "ASC" }, take: 500 });
    let done = 0;
    for (const row of rows) {
      if (!(Date.parse(String(row.data.dueAt)) <= now.getTime())) continue;
      try {
        if (await this.erase(row.userId, now)) done += 1;
      } catch {
        this.logger.error("Account deletion failed and will be repeated");
      }
    }
    return done;
  }

  private async disconnectPlugins(userId: number) {
    const rows = await this.source
      .getRepository(IntegrationConnection)
      .find({ where: { userId }, select: { id: true, pluginId: true } });
    for (const { pluginId } of rows)
      await this.integrations
        .disconnect(userId, pluginId)
        .catch(() => this.logger.warn("A plugin was not disconnected"));
  }

  async erase(userId: number, now = new Date()) {
    const due = await this.row(userId);
    if (!due || Date.parse(String(due.data.dueAt)) > now.getTime())
      return false;
    await this.invoices.issueMissing(userId);
    await this.disconnectPlugins(userId);
    const gone = await this.source.transaction(async (manager) => {
      const user = await manager.findOne(User, {
        where: { id: userId },
        lock: { mode: "pessimistic_write" },
      });
      const row = await this.row(userId, manager);
      if (!user || !row || Date.parse(String(row.data.dueAt)) > now.getTime())
        return false;
      if (user.role === Role.ADMIN) return false;
      const postgres = manager.connection.options.type === "postgres";
      await manager.query(
        postgres
          ? 'DELETE FROM user_interaction_settings WHERE "userId" = $1'
          : "DELETE FROM user_interaction_settings WHERE userId = ?",
        [userId],
      );
      await manager.query(
        `DELETE FROM org_memberships WHERE user_id = ${postgres ? "$1" : "?"}`,
        [userId],
      );
      await this.invoices.forgetContacts(userId, manager);
      for (const entity of owned) await manager.delete(entity, { userId });
      for (const who of ["userId", "actorId"] as const)
        await manager.update(
          AuditLog,
          { [who]: userId },
          { ipAddress: null, userAgent: null },
        );
      await manager.update(
        AuditLog,
        { userId, orgId: IsNull() },
        { oldValues: null, newValues: null, metadata: null },
      );
      await manager.increment(User, { id: userId }, "sessionVersion", 1);
      await manager
        .createQueryBuilder()
        .update(User)
        .set({
          email: `deleted-${userId}@deleted.invalid`,
          name: () => "NULL",
          avatar: () => "NULL",
          password: () => "NULL",
          googleId: () => "NULL",
          facebookId: () => "NULL",
          referralCode: () => "NULL",
          verificationToken: null,
          verificationExpires: null,
          resetPasswordToken: null,
          resetPasswordExpires: null,
          isEmailVerified: false,
          credits: 0,
          referralBalance: 0,
          referrerId: null,
        })
        .where("id = :userId", { userId })
        .execute();
      return true;
    });
    if (gone) {
      await this.users.invalidateUserCache(userId);
      this.gateway.revokeSessions(userId);
    }
    return gone;
  }
}
