import { Controller, Get, Headers, Logger, Optional } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import { assertCron } from "../common/cron-secret";
import { InvoicesService } from "../invoices/invoices.service";
import { AuditService } from "../audit/audit.service";
import { TrashService } from "../chat/workspace/trash.service";
import { WorkspaceService } from "../chat/workspace/workspace.service";
import { NotificationsService } from "../notifications/notifications.service";
import { MaintenanceLog } from "../metrics/maintenance-log.service";
import { AccountDeletionService } from "./account-deletion.service";

@ApiExcludeController()
@SkipThrottle()
@Controller("maintenance")
export class MaintenanceController {
  private readonly logger = new Logger(MaintenanceController.name);

  constructor(
    private readonly deletion: AccountDeletionService,
    private readonly invoices: InvoicesService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly trash: TrashService,
    private readonly workspace: WorkspaceService,
    @Optional() private readonly log?: MaintenanceLog,
  ) {}

  @Get("run")
  async run(@Headers("authorization") authorization?: string) {
    assertCron(authorization);
    const whole = (await this.log?.due()) ?? true;
    const daily = { accounts: () => this.deletion.runDue() };
    const weekly = {
      invoices: () => this.invoices.eraseExpired(),
      audit: () => this.audit.forgetOld(),
      notifications: () => this.notifications.forgetOld(),
      trash: () => this.trash.purgeExpired(),
      titles: () => this.workspace.drainTitleQueue(),
      ...this.log?.steps(),
    };
    const work = whole ? { ...daily, ...weekly } : daily;
    const report: Record<string, unknown> = {};
    for (const [name, step] of Object.entries(work))
      report[name] = await step().catch((error: unknown) => {
        this.logger.error(
          `Maintenance step ${name} failed: ${error instanceof Error ? error.name : "unknown"}`,
        );
        return "failed";
      });
    this.logger.log(`Maintenance finished: ${JSON.stringify(report)}`);
    await (whole ? this.log?.save(report) : this.log?.note(report));
    return report;
  }
}
