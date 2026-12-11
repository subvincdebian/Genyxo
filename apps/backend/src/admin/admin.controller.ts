import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Request,
  ForbiddenException,
  HttpStatus,
  HttpCode,
  Query,
  Res,
  UseInterceptors,
  Param,
  ParseIntPipe,
  Header,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Throttle } from "@nestjs/throttler";
import type { FastifyReply } from "fastify";
import { frontendUrl } from "../common/frontend-url";
import { Role } from "../users/role.enum";
import { Roles } from "../auth/decorators/roles.decorator";
import { TransactionStatus } from "../transactions/transaction.entity";
import { AdminService } from "./admin.service";
import { AlertsService } from "../alerts/alerts.service";
import { PaymentService } from "../payment/payment.service";
import { InvoicesService } from "../invoices/invoices.service";
import { invoiceFile } from "../invoices/invoices.controller";
import { PaginationQueryDto } from "../common/dto/pagination-query.dto";
import { RolesGuard } from "../auth/guards/roles.guard";
import { IdempotencyInterceptor } from "../common/interceptors/idempotency.interceptor";
import { Idempotent } from "../common/decorators/idempotent.decorator";

import { AdminAddCreditsDto } from "./dto/admin-add-credits.dto";
import { AdminTransactionActionDto } from "./dto/admin-transaction-action.dto";
import { ApiTags, ApiBearerAuth } from "@nestjs/swagger";

@ApiTags("Admin")
@ApiBearerAuth("JWT-auth")
@Controller("are-you-sure-you-want-to-admin")
@UseGuards(AuthGuard("jwt"), RolesGuard)
@Roles(Role.ADMIN)
@Throttle({ default: { limit: 30, ttl: 60000 } })
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly paymentService: PaymentService,
    private readonly alerts: AlertsService,
    private readonly invoices: InvoicesService,
  ) {}

  private checkAdmin(user: any) {
    if (user.role !== "admin") {
      throw new ForbiddenException(
        "Access denied. You are not an administrator.",
      );
    }
  }

  @Get("panel")
  async getAdminPanel(@Res({ passthrough: false }) res: FastifyReply) {
    return res.redirect(frontendUrl("/admin").href, HttpStatus.FOUND);
  }

  @Get("users")
  async getUsers(@Query() paginationQuery: PaginationQueryDto) {
    return this.adminService.getAllUsers(paginationQuery);
  }

  @Get("transactions")
  async getTransactions(@Query() paginationQuery: PaginationQueryDto) {
    return this.adminService.getAllTransactions(paginationQuery);
  }

  @Get("tickets")
  async getTickets(@Query() paginationQuery: PaginationQueryDto) {
    return this.adminService.getAllTickets(paginationQuery);
  }

  @Post("add-credits")
  @UseInterceptors(IdempotencyInterceptor)
  @Idempotent({ required: false, ttlSeconds: 86400 })
  async addCredits(@Request() req, @Body() dto: AdminAddCreditsDto) {
    this.checkAdmin(req.user);
    return this.adminService.manualAddCredits(
      dto.userId,
      dto.amount,
      req.user.id,
      {
        ipAddress: req.ip || null,
        userAgent: req.headers?.["user-agent"]
          ? String(req.headers["user-agent"]).slice(0, 512)
          : null,
      },
    );
  }

  @Post("approve-transaction")
  @UseInterceptors(IdempotencyInterceptor)
  @Idempotent({ required: false, ttlSeconds: 86400 })
  @HttpCode(HttpStatus.OK)
  async approveTransaction(
    @Request() req,
    @Body() dto: AdminTransactionActionDto,
  ) {
    return this.paymentService.updateTransactionStatus(
      dto.txId,
      TransactionStatus.APPROVED,
      req.user.id,
    );
  }

  /** Sends a test alert to every configured channel and reports each one. */
  @Post("alerts/test")
  @HttpCode(HttpStatus.OK)
  async testAlert(@Request() req) {
    return {
      configured: this.alerts.channels(),
      result: await this.alerts.alert({
        key: `test:${Date.now()}`,
        severity: "warning",
        title: "Test alert from the Genyxo admin panel",
        details: { "requested by admin": req.user.id },
      }),
    };
  }

  /** Audit trail of one order: every IPN and reconciliation answer. */
  @Get("transactions/:id/payment-events")
  paymentEvents(@Param("id", ParseIntPipe) id: number) {
    return this.paymentService.paymentEvents(id);
  }

  /** Gap check of invoice numbering: every number up to the counter is issued. */
  @Get("invoices/audit")
  invoiceAudit(@Query("series") series?: unknown) {
    // A repeated ?series= arrives as an array: only one plain string counts.
    const name = typeof series === "string" ? series.slice(0, 20) : "";
    return this.invoices.audit(name || undefined);
  }

  /** The issued invoice of any order, as a PDF. */
  @Get("transactions/:id/invoice")
  @Header("Cache-Control", "private, no-store")
  async invoice(@Param("id", ParseIntPipe) id: number) {
    const { invoice, pdf } = await this.invoices.pdfByTransaction(id);
    return invoiceFile(invoice.number, pdf);
  }

  @Post("decline-transaction")
  @UseInterceptors(IdempotencyInterceptor)
  @Idempotent({ required: false, ttlSeconds: 86400 })
  @HttpCode(HttpStatus.OK)
  async declineTransaction(
    @Request() req,
    @Body() dto: AdminTransactionActionDto,
  ) {
    return this.paymentService.updateTransactionStatus(
      dto.txId,
      TransactionStatus.DECLINED,
      req.user.id,
    );
  }
}
