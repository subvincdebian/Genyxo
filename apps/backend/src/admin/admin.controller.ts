import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseInterceptors,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { AlertsService } from "../alerts/alerts.service";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";
import { Idempotent } from "../common/decorators/idempotent.decorator";
import { IdempotencyInterceptor } from "../common/interceptors/idempotency.interceptor";
import { invoiceFile } from "../invoices/invoices.controller";
import { InvoicesService } from "../invoices/invoices.service";
import { AiUsageService } from "../metrics/ai-usage.service";
import { PaymentService } from "../payment/payment.service";
import type { StaffActor } from "../staff/staff.guard";
import {
  Staff,
  StaffOnly,
  StaffPermission,
  StaffSensitive,
  StaffSignedIn,
} from "../staff/staff-permission.decorator";
import { TransactionStatus } from "../transactions/transaction.entity";
import { AdminService } from "./admin.service";
import { AdminAddCreditsDto } from "./dto/admin-add-credits.dto";
import {
  PaymentDecisionDto,
  PaymentsQueryDto,
  SearchDto,
  SpendLimitsDto,
  UsersQueryDto,
} from "./dto/admin.dto";
import { SystemService } from "./system.service";

@ApiTags("Admin")
@ApiBearerAuth("JWT-auth")
@Controller(["staff-api", "are-you-sure-you-want-to-admin"])
@StaffOnly()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly payments: PaymentService,
    private readonly alerts: AlertsService,
    private readonly invoices: InvoicesService,
    private readonly system: SystemService,
    private readonly usage: AiUsageService,
    private readonly audit: AuditService,
  ) {}

  @Get("search")
  @StaffSignedIn("elevated")
  search(@Staff() actor: StaffActor, @Query() query: SearchDto) {
    return this.admin.search(actor, query.q);
  }

  @Get("users")
  @StaffPermission("users.read")
  getUsers(@Query() query: UsersQueryDto) {
    return this.admin.getAllUsers(query);
  }

  @Get("contacts")
  @StaffPermission("users.contacts")
  getContacts(@Query() query: UsersQueryDto) {
    return this.admin.contacts(query);
  }

  @Get("users/:id")
  @StaffPermission("users.read")
  getUser(@Staff() actor: StaffActor, @Param("id", ParseIntPipe) id: number) {
    return this.admin.user(actor, id);
  }

  @Post("users/:id/block")
  @StaffSensitive("users.manage")
  @HttpCode(200)
  async block(
    @Staff() actor: StaffActor,
    @Param("id", ParseIntPipe) id: number,
  ) {
    await this.admin.block(actor, id);
    return this.admin.user(actor, id);
  }

  @Post("users/:id/unblock")
  @StaffSensitive("users.manage")
  @HttpCode(200)
  async unblock(
    @Staff() actor: StaffActor,
    @Param("id", ParseIntPipe) id: number,
  ) {
    await this.admin.unblock(actor, id);
    return this.admin.user(actor, id);
  }

  @Post("users/:id/sign-out")
  @StaffSensitive("users.manage")
  @HttpCode(200)
  async signOut(
    @Staff() actor: StaffActor,
    @Param("id", ParseIntPipe) id: number,
  ) {
    await this.admin.signOut(actor, id);
    return this.admin.user(actor, id);
  }

  @Post("add-credits")
  @StaffSensitive("credits.give")
  @UseInterceptors(IdempotencyInterceptor)
  @Idempotent({ required: false, ttlSeconds: 86_400 })
  addCredits(@Staff() actor: StaffActor, @Body() dto: AdminAddCreditsDto) {
    return this.admin.giveCredits(actor, dto.userId, dto.amount);
  }

  @Get("transactions")
  @StaffPermission("payments.read")
  getTransactions(@Query() query: PaymentsQueryDto) {
    return this.admin.getAllTransactions(query);
  }

  @Get("transactions/export")
  @StaffSensitive("payments.export")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="payments.csv"')
  exportTransactions(
    @Staff() actor: StaffActor,
    @Query() query: PaymentsQueryDto,
  ) {
    return this.admin.paymentsFile(actor, query);
  }

  @Get("transactions/:id/payment-events")
  @StaffPermission("payments.read")
  paymentEvents(@Param("id", ParseIntPipe) id: number) {
    return this.payments.paymentEvents(id);
  }

  @Get("transactions/:id/invoice")
  @StaffPermission("payments.read")
  async invoice(@Param("id", ParseIntPipe) id: number) {
    const { invoice, pdf } = await this.invoices.pdfByTransaction(id);
    return invoiceFile(invoice.number, pdf);
  }

  @Get("invoices/audit")
  @StaffPermission("payments.read")
  invoiceAudit(@Query("series") series?: unknown) {
    const name = typeof series === "string" ? series.slice(0, 20) : "";
    return this.invoices.audit(name || undefined);
  }

  @Post("approve-transaction")
  @StaffSensitive("payments.decide")
  @UseInterceptors(IdempotencyInterceptor)
  @Idempotent({ required: false, ttlSeconds: 86_400 })
  @HttpCode(200)
  approveTransaction(
    @Staff() actor: StaffActor,
    @Body() dto: PaymentDecisionDto,
  ) {
    return this.payments.updateTransactionStatus(
      dto.txId,
      TransactionStatus.APPROVED,
      actor.userId,
    );
  }

  @Post("decline-transaction")
  @StaffSensitive("payments.decide")
  @UseInterceptors(IdempotencyInterceptor)
  @Idempotent({ required: false, ttlSeconds: 86_400 })
  @HttpCode(200)
  declineTransaction(
    @Staff() actor: StaffActor,
    @Body() dto: PaymentDecisionDto,
  ) {
    return this.payments.updateTransactionStatus(
      dto.txId,
      TransactionStatus.DECLINED,
      actor.userId,
    );
  }

  @Get("attention")
  @StaffPermission("metrics.read")
  attention() {
    return this.system.attention();
  }

  @Get("system")
  @StaffPermission("system.read")
  state() {
    return this.system.state();
  }

  @Post("alerts/test")
  @StaffPermission("system.manage")
  @HttpCode(200)
  async testAlert(@Staff() actor: StaffActor) {
    const result = await this.alerts.alert({
      key: `test:${Date.now()}`,
      severity: "warning",
      title: "Test alert from the Genyxo admin portal",
      details: { "requested by": actor.userId },
    });
    await this.record(actor, AuditAction.ALERT_TESTED, null);
    return { configured: this.alerts.channels(), result };
  }

  @Put("spend-limits")
  @StaffSensitive("spend.manage")
  async setSpendLimits(
    @Staff() actor: StaffActor,
    @Body() dto: SpendLimitsDto,
  ) {
    if (dto.accountUsd && dto.serviceUsd && dto.accountUsd > dto.serviceUsd)
      throw new BadRequestException(
        "The limit for one account can not be above the limit for the service.",
      );
    const before = await this.usage.limits();
    const limits = await this.usage.setLimits(dto, actor.userId);
    await this.record(actor, AuditAction.SPEND_LIMIT_CHANGED, limits, before);
    return this.system.state();
  }

  private record(
    actor: StaffActor,
    action: AuditAction,
    newValues: object | null,
    oldValues: object | null = null,
  ) {
    return this.audit.record({
      action,
      actorId: actor.userId,
      resource: "service",
      newValues: newValues && { ...newValues },
      oldValues: oldValues && { ...oldValues },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  }
}
