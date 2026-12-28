import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { randomUUID } from "node:crypto";
import {
  Brackets,
  In,
  Not,
  type EntityManager,
  type Repository,
} from "typeorm";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";
import { StorageQuota } from "../common/limits/storage-quota.service";
import { EmailService } from "../email/email.service";
import { NotificationType } from "../notifications/notification.entity";
import { NotificationsService } from "../notifications/notifications.service";
import type { StaffActor } from "../staff/staff.guard";
import { StaffMember } from "../staff/staff-member.entity";
import { allows } from "../staff/staff-roles";
import { User } from "../users/user.entity";
import type {
  ChangeTicketDto,
  MyTicketsDto,
  StaffTicketsDto,
} from "./dto/ticket-message.dto";
import {
  type ReadyFile,
  readSupportFiles,
  type SupportUpload,
} from "./support-files";
import {
  SupportFile,
  SupportMessage,
  type SupportAuthor,
} from "./support-message.entity";
import { SupportTicket, TicketPriority, TicketStatus } from "./support.entity";

const MAX_OPEN_TICKETS = 10;
const PAGE = 20;

const contains = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    @InjectRepository(SupportTicket)
    private readonly tickets: Repository<SupportTicket>,
    @InjectRepository(SupportMessage)
    private readonly messages: Repository<SupportMessage>,
    @InjectRepository(SupportFile)
    private readonly files: Repository<SupportFile>,
    private readonly notifications: NotificationsService,
    private readonly email: EmailService,
    private readonly audit: AuditService,
    private readonly quota: StorageQuota,
  ) {}

  private async assertRoom(userId: number) {
    const open = await this.tickets.count({
      where: { userId, status: Not(TicketStatus.CLOSED) },
    });
    if (open >= MAX_OPEN_TICKETS)
      throw new HttpException(
        "You have 10 open requests. Wait for an answer to one of them.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
  }

  private async read(userId: number, uploads?: SupportUpload[]) {
    const files = readSupportFiles(uploads);
    const size = files.reduce((sum, file) => sum + file.bytes.length, 0);
    if (size) await this.quota.reserve(userId, size);
    return files;
  }

  private async write(
    manager: EntityManager,
    ticket: Pick<SupportTicket, "id" | "userId">,
    author: SupportAuthor,
    authorId: number,
    body: string,
    files: ReadyFile[],
  ) {
    const message = await manager.save(
      manager.create(SupportMessage, {
        ticketId: ticket.id,
        userId: ticket.userId,
        author,
        authorId,
        body,
      }),
    );
    if (files.length)
      await manager.insert(
        SupportFile,
        files.map((file) => ({
          id: randomUUID(),
          ticketId: ticket.id,
          messageId: message.id,
          userId: ticket.userId,
          name: file.name,
          mimeType: file.mimeType,
          size: file.bytes.length,
          data: file.bytes,
        })),
      );
  }

  async create(
    userId: number,
    subject: string,
    message: string,
    priority?: TicketPriority,
    uploads?: SupportUpload[],
  ) {
    await this.assertRoom(userId);
    const files = await this.read(userId, uploads);
    return this.tickets.manager.transaction(async (manager) => {
      const ticket = await manager.save(
        manager.create(SupportTicket, {
          subject,
          message,
          priority: priority || TicketPriority.MEDIUM,
          userId,
        }),
      );
      await this.write(manager, ticket, "user", userId, message, files);
      return ticket;
    });
  }

  getUserTickets(userId: number) {
    return this.tickets.find({
      where: { userId },
      select: [
        "id",
        "subject",
        "message",
        "adminResponse",
        "status",
        "priority",
        "createdAt",
        "updatedAt",
      ],
      order: { createdAt: "DESC" },
      take: 50,
    });
  }

  async mine(userId: number, query: MyTicketsDto) {
    const search = this.tickets
      .createQueryBuilder("t")
      .select([
        "t.id",
        "t.subject",
        "t.status",
        "t.priority",
        "t.createdAt",
        "t.updatedAt",
      ])
      .where("t.userId = :userId", { userId });
    if (query.status)
      search.andWhere("t.status = :status", { status: query.status });
    if (query.q)
      search.andWhere(
        "(LOWER(t.subject) LIKE LOWER(:q) OR LOWER(t.message) LIKE LOWER(:q))",
        { q: contains(query.q) },
      );
    if (query.before)
      search.andWhere("t.id < :before", { before: query.before });
    const rows = await search
      .orderBy("t.id", "DESC")
      .take(PAGE + 1)
      .getMany();
    const items = rows.slice(0, PAGE);
    return {
      items,
      next: rows.length > PAGE ? items[items.length - 1].id : null,
    };
  }

  private async thread(ticketId: number, showAuthors: boolean) {
    const [messages, files] = await Promise.all([
      this.messages.find({ where: { ticketId }, order: { id: "ASC" } }),
      this.files.find({
        where: { ticketId },
        select: {
          id: true,
          messageId: true,
          name: true,
          mimeType: true,
          size: true,
        },
      }),
    ]);
    const staff = showAuthors
      ? await this.names(
          messages.flatMap((message) =>
            message.author === "staff" && message.authorId
              ? [message.authorId]
              : [],
          ),
        )
      : new Map<number, string>();
    return messages.map((message) => ({
      id: message.id,
      author: message.author,
      ...(showAuthors
        ? { authorName: staff.get(message.authorId ?? 0) ?? null }
        : {}),
      body: message.body,
      createdAt: message.createdAt,
      files: files
        .filter((file) => file.messageId === message.id)
        .map(({ id, name, mimeType, size }) => ({ id, name, mimeType, size })),
    }));
  }

  private async names(ids: number[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map<number, string>();
    const users = await this.tickets.manager.find(User, {
      where: { id: In(unique) },
      select: ["id", "name", "email"],
    });
    return new Map(users.map((user) => [user.id, user.name || user.email]));
  }

  async conversation(userId: number, ticketId: number) {
    const ticket = await this.tickets.findOne({
      where: { id: ticketId, userId },
      select: ["id", "subject", "status", "priority", "createdAt", "updatedAt"],
    });
    if (!ticket) throw new NotFoundException("This request was not found.");
    return { ...ticket, messages: await this.thread(ticketId, false) };
  }

  async reply(
    userId: number,
    ticketId: number,
    body: string,
    uploads?: SupportUpload[],
  ) {
    const known = await this.tickets.findOne({
      where: { id: ticketId, userId },
      select: ["id", "status"],
    });
    if (!known) throw new NotFoundException("This request was not found.");
    if (known.status === TicketStatus.CLOSED) await this.assertRoom(userId);
    const files = await this.read(userId, uploads);
    await this.tickets.manager.transaction(async (manager) => {
      await this.write(
        manager,
        { id: ticketId, userId },
        "user",
        userId,
        body,
        files,
      );
      await manager.update(SupportTicket, ticketId, {
        status: TicketStatus.OPEN,
      });
    });
    return this.conversation(userId, ticketId);
  }

  async setOpen(userId: number, ticketId: number, open: boolean) {
    if (open) await this.assertRoom(userId);
    const { affected } = await this.tickets.update(
      {
        id: ticketId,
        userId,
        status: open ? TicketStatus.CLOSED : Not(TicketStatus.CLOSED),
      },
      { status: open ? TicketStatus.OPEN : TicketStatus.CLOSED },
    );
    if (!affected)
      throw new ConflictException(
        open ? "This request is already open." : "This request is closed.",
      );
    return this.conversation(userId, ticketId);
  }

  async file(id: string, userId?: number) {
    const file = await this.files.findOne({
      where: { id, ...(userId === undefined ? {} : { userId }) },
      select: { id: true, name: true, mimeType: true, data: true },
    });
    if (!file) throw new NotFoundException("This file was not found.");
    return file;
  }

  async queue(actor: StaffActor, query: StaffTicketsDto) {
    const { page = 1, limit = 20 } = query;
    const search = this.tickets
      .createQueryBuilder("t")
      .leftJoin("t.user", "u")
      .select([
        "t.id",
        "t.subject",
        "t.status",
        "t.priority",
        "t.assigneeId",
        "t.createdAt",
        "t.updatedAt",
        "t.userId",
        "u.id",
        "u.email",
        "u.name",
      ]);
    if (query.status)
      search.andWhere("t.status = :status", { status: query.status });
    if (query.priority)
      search.andWhere("t.priority = :priority", { priority: query.priority });
    if (query.assignee === "me")
      search.andWhere("t.assigneeId = :me", { me: actor.userId });
    if (query.assignee === "none") search.andWhere("t.assigneeId IS NULL");
    if (query.q)
      search.andWhere(
        new Brackets((where) => {
          where
            .where("LOWER(t.subject) LIKE LOWER(:q)", { q: contains(query.q!) })
            .orWhere("LOWER(u.email) LIKE LOWER(:q)")
            .orWhere("LOWER(u.name) LIKE LOWER(:q)");
          if (/^#?\d{1,9}$/.test(query.q!))
            where.orWhere("t.id = :id", {
              id: Number(query.q!.replace("#", "")),
            });
        }),
      );
    const [column, order] = (
      {
        updated: ["t.updatedAt", "DESC"],
        newest: ["t.id", "DESC"],
        oldest: ["t.id", "ASC"],
        priority: ["t.priority", "DESC"],
      } as const
    )[query.sort ?? "updated"];
    const [rows, total] = await search
      .orderBy(column, order)
      .addOrderBy("t.id", "DESC")
      .take(limit)
      .skip((page - 1) * limit)
      .getManyAndCount();
    const names = await this.names(rows.flatMap((row) => row.assigneeId ?? []));
    return {
      data: rows.map((row) => ({
        ...row,
        assigneeName: names.get(row.assigneeId ?? 0) ?? null,
      })),
      meta: { total, page, lastPage: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async open(ticketId: number) {
    const ticket = await this.tickets.findOne({
      where: { id: ticketId },
      relations: { user: true },
      select: {
        id: true,
        subject: true,
        status: true,
        priority: true,
        assigneeId: true,
        createdAt: true,
        updatedAt: true,
        userId: true,
        user: { id: true, email: true, name: true },
      },
    });
    if (!ticket) throw new NotFoundException("This request was not found.");
    const [messages, assignees] = await Promise.all([
      this.thread(ticketId, true),
      this.assignees(),
    ]);
    return { ...ticket, messages, assignees };
  }

  private async assignees() {
    const members = await this.tickets.manager.find(StaffMember, {
      where: { status: "active" },
      select: { id: true, userId: true, role: true },
    });
    const names = await this.names(
      members
        .filter((member) => allows(member.role, "tickets.write"))
        .map((member) => member.userId),
    );
    return [...names].map(([id, name]) => ({ id, name }));
  }

  async answer(
    actor: StaffActor,
    ticketId: number,
    body: string,
    close: boolean,
    uploads?: SupportUpload[],
  ) {
    const ticket = await this.open(ticketId);
    const files = readSupportFiles(uploads);
    const status = close ? TicketStatus.CLOSED : TicketStatus.IN_PROGRESS;
    await this.tickets.manager.transaction(async (manager) => {
      await this.write(manager, ticket, "staff", actor.userId, body, files);
      await manager.update(SupportTicket, ticketId, {
        adminResponse: body,
        status,
        assigneeId: ticket.assigneeId ?? actor.userId,
      });
    });
    await this.tellAnswered(ticket, body);
    await this.record(actor, ticket, close, {
      status,
      previous: ticket.status,
    });
    return this.open(ticketId);
  }

  async change(actor: StaffActor, ticketId: number, patch: ChangeTicketDto) {
    const ticket = await this.open(ticketId);
    if (
      patch.assigneeId &&
      !ticket.assignees.some((person) => person.id === patch.assigneeId)
    )
      throw new BadRequestException("This person can not take requests.");
    const values = {
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.priority ? { priority: patch.priority } : {}),
      ...(patch.assigneeId !== undefined
        ? { assigneeId: patch.assigneeId }
        : {}),
    };
    if (!Object.keys(values).length)
      throw new BadRequestException("Nothing to change.");
    await this.tickets.update(ticketId, values);
    await this.audit.record({
      action: AuditAction.TICKET_UPDATED,
      actorId: actor.userId,
      userId: ticket.userId,
      resource: "support_tickets",
      resourceId: String(ticketId),
      oldValues: {
        status: ticket.status,
        priority: ticket.priority,
        assigneeId: ticket.assigneeId,
      },
      newValues: values,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    return this.open(ticketId);
  }

  private async record(
    actor: StaffActor,
    ticket: Pick<SupportTicket, "id" | "userId">,
    closed: boolean,
    values: { status: TicketStatus; previous: TicketStatus },
  ) {
    await this.audit.record({
      action: closed
        ? AuditAction.TICKET_RESOLVED
        : AuditAction.TICKET_ANSWERED,
      actorId: actor.userId,
      userId: ticket.userId,
      resource: "support_tickets",
      resourceId: String(ticket.id),
      oldValues: { status: values.previous },
      newValues: { status: values.status },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  }

  private async tellAnswered(
    ticket: Pick<SupportTicket, "id" | "subject" | "user">,
    body: string,
  ) {
    try {
      await this.notifications.notify(ticket.user.id, {
        category: "support",
        title: "Support replied",
        message: `Our team replied to your request "${ticket.subject}".`,
        type: NotificationType.SUPPORT,
        link: `/support?ticket=${ticket.id}`,
        email: false,
      });
      if (await this.notifications.wantsEmail(ticket.user.id, "support"))
        await this.email.sendSupportReply(
          ticket.user.email,
          ticket.user.name || "User",
          ticket.subject,
          body,
        );
    } catch {
      this.logger.warn(`The person was not told about ticket ${ticket.id}`);
    }
  }
}
