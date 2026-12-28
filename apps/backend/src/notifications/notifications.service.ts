import {
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { afterResponse } from "../common/after-response";
import { UnreadCountService } from "./unread-count.service";
import { InjectRepository } from "@nestjs/typeorm";
import { LessThan, Repository } from "typeorm";
import { Notification, NotificationType } from "./notification.entity";
import { NotificationsGateway } from "./notifications.gateway";
import { EmailService } from "../email/email.service";
import {
  mergeNotificationPreferences,
  type NotificationCategory,
} from "./notification-preferences";

export type NotifyInput = {
  category: NotificationCategory;
  title: string;
  message: string;
  type?: NotificationType;
  /** Site path opened from the push notification or email. */
  link?: string;
  /** Email button label. */
  action?: string;
  /** false when the caller sends its own, richer email. */
  email?: boolean;
  /** A short plain-text look at the result, shown live (e.g. by the pet). */
  preview?: string;
};

export type NotificationsPage = {
  before?: number;
  limit?: number;
  category?: string;
  unread?: boolean;
};

const KEEP_DAYS = 180;

const siteLink = (link: string | undefined) =>
  link && /^\/(?!\/)/.test(link) && link.length <= 512 ? link : null;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification)
    private repo: Repository<Notification>,
    private readonly gateway: NotificationsGateway,
    private readonly unread: UnreadCountService,
    @Optional() private readonly email?: EmailService,
  ) {}

  /** The person's channel choice for a category (defaults when never saved). */
  async preferences(userId: number, category: NotificationCategory) {
    try {
      const rows = await this.repo.manager.query(
        "SELECT settings FROM user_interaction_settings WHERE userId = ?",
        [userId],
      );
      const raw = rows[0]?.settings;
      const settings = typeof raw === "string" ? JSON.parse(raw) : raw || {};
      return mergeNotificationPreferences(settings.notifications).categories[
        category
      ];
    } catch {
      return mergeNotificationPreferences(null).categories[category];
    }
  }

  async wantsEmail(userId: number, category: NotificationCategory) {
    return (await this.preferences(userId, category)).email;
  }

  /**
   * Record an in-app notification, push it to open tabs (which show a system
   * notification when the person enabled push) and email it when enabled.
   */
  async notify(userId: number, input: NotifyInput) {
    const choice = await this.preferences(userId, input.category);
    const saved = await this.create(
      userId,
      input.title,
      input.message,
      input.type || NotificationType.INFO,
      {
        category: input.category,
        link: input.link,
        push: choice.push,
        ...(input.preview ? { preview: input.preview } : {}),
      },
    );
    if (choice.email && input.email !== false && this.email) {
      const user = await this.repo.manager.query(
        "SELECT email, name FROM users WHERE id = ?",
        [userId],
      );
      if (user[0]?.email)
        afterResponse(
          this.email.sendNotificationEmail({
            email: user[0].email,
            name: user[0].name,
            title: input.title,
            message: input.message,
            link: input.link,
            action: input.action,
          }),
          () => this.logger.warn("A notification email was not sent"),
        );
    }
    return saved;
  }

  async create(
    userId: number,
    title: string,
    message: string,
    type: NotificationType,
    delivery: {
      category?: string;
      link?: string;
      push?: boolean;
      preview?: string;
    } = {},
  ) {
    const saved = await this.repo.save(
      this.repo.create({
        userId,
        title,
        message,
        type,
        link: siteLink(delivery.link),
        category: delivery.category ?? null,
      }),
    );
    const newCount = await this.getUnreadCount(userId);

    this.gateway.sendNotificationToUser(userId, {
      id: saved.id,
      title: saved.title,
      message: saved.message,
      type: saved.type,
      createdAt: saved.createdAt,
      ...delivery,
    });

    this.gateway.sendUnreadCount(userId, newCount);

    return saved;
  }

  async getUserNotifications(userId: number, page: NotificationsPage = {}) {
    return this.repo.find({
      where: {
        userId,
        ...(page.before ? { id: LessThan(page.before) } : {}),
        ...(page.category ? { category: page.category } : {}),
        ...(page.unread ? { isRead: false } : {}),
      },
      select: [
        "id",
        "title",
        "message",
        "type",
        "link",
        "category",
        "isRead",
        "createdAt",
      ],
      order: { id: "DESC" },
      take: page.limit ?? 50,
    });
  }

  getUnreadCount(userId: number): Promise<number> {
    return this.unread.getUnreadCount(userId);
  }

  async markAsRead(id: number, userId: number) {
    const result = await this.repo.update(
      { id, userId, isRead: false },
      { isRead: true },
    );
    if (result.affected) await this.tellUnread(userId);
  }

  async markAllAsRead(userId: number) {
    await this.repo.update({ userId, isRead: false }, { isRead: true });
    await this.tellUnread(userId);
  }

  async remove(id: number, userId: number) {
    const result = await this.repo.delete({ id, userId });
    if (!result.affected) throw new NotFoundException("Notification not found");
    await this.tellUnread(userId);
  }

  async removeAll(userId: number) {
    const result = await this.repo.delete({ userId });
    await this.tellUnread(userId);
    return result.affected ?? 0;
  }

  async forgetOld(now = new Date()) {
    const result = await this.repo.delete({
      createdAt: LessThan(new Date(now.getTime() - KEEP_DAYS * 86_400_000)),
    });
    return result.affected ?? 0;
  }

  private async tellUnread(userId: number) {
    this.gateway.sendUnreadCount(userId, await this.getUnreadCount(userId));
  }
}
