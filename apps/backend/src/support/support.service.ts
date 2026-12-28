import {
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ConflictException,
  Optional,
  Logger,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Not, Repository } from "typeorm";
import { SupportTicket, TicketStatus, TicketPriority } from "./support.entity";
import { PaginationQueryDto } from "../common/dto/pagination-query.dto";
import { NotificationType } from "../notifications/notification.entity";
import { NotificationsService } from "../notifications/notifications.service";
import { EmailService } from "../email/email.service";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";

const MAX_OPEN_TICKETS = 10;

@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    @InjectRepository(SupportTicket)
    private ticketRepo: Repository<SupportTicket>,
    private notificationsService: NotificationsService,
    private emailService: EmailService,
    @Optional() private auditService?: AuditService,
  ) {}

  async create(
    userId: number,
    subject: string,
    message: string,
    priority?: TicketPriority,
  ) {
    const open = await this.ticketRepo.count({
      where: { userId, status: Not(TicketStatus.CLOSED) },
    });
    if (open >= MAX_OPEN_TICKETS)
      throw new HttpException(
        "You have 10 open requests. Wait for an answer to one of them.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const ticket = this.ticketRepo.create({
      subject,
      message,
      priority: priority || TicketPriority.MEDIUM,
      userId,
    });
    return this.ticketRepo.save(ticket);
  }

  async getUserTickets(userId: number) {
    return this.ticketRepo.find({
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
        },
      },
      order: {
        status: "ASC",
        priority: "DESC",
        createdAt: "DESC",
      },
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

  async resolveTicket(
    ticketId: number,
    response: string,
    actorId?: number,
    auditMeta?: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const ticket = await this.ticketRepo.findOne({
      where: { id: ticketId },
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
        userId: true,
        user: {
          id: true,
          email: true,
          name: true,
        },
      },
    });

    if (!ticket) {
      throw new NotFoundException(`Ticket with ID ${ticketId} not found`);
    }

    const updateResult = await this.ticketRepo.update(
      { id: ticketId, status: Not(TicketStatus.CLOSED) },
      {
        adminResponse: response,
        status: TicketStatus.CLOSED,
      },
    );

    if (!updateResult.affected) {
      throw new ConflictException(
        `Ticket with ID ${ticketId} is already resolved`,
      );
    }

    ticket.adminResponse = response;
    ticket.status = TicketStatus.CLOSED;

    try {
      await this.notificationsService.notify(ticket.user.id, {
        category: "support",
        title: "Support replied",
        message: `Our team replied to your request "${ticket.subject}".`,
        type: NotificationType.SUPPORT,
        link: "/support",
        // The reply email below carries the full answer.
        email: false,
      });
    } catch (err: any) {
      this.logger.warn(
        `Failed to send support notification for ticket ${ticketId}: ${err?.message}`,
      );
    }

    if (
      ticket.user.email &&
      (await this.notificationsService.wantsEmail(ticket.user.id, "support"))
    ) {
      await this.emailService
        .sendSupportReply(
          ticket.user.email,
          ticket.user.name || "User",
          ticket.subject,
          response,
        )
        .catch(() => this.logger.error("Failed to send support reply email"));
    }

    await this.auditService?.record({
      action: AuditAction.TICKET_RESOLVED,
      actorId: actorId ?? null,
      userId: ticket.user.id,
      resource: "support_tickets",
      resourceId: String(ticketId),
      newValues: { status: TicketStatus.CLOSED },
      ipAddress: auditMeta?.ipAddress ?? null,
      userAgent: auditMeta?.userAgent ?? null,
    });

    return ticket;
  }
}
