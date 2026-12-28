import { Controller, Get, Headers, Logger } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import { assertCron } from "../common/cron-secret";
import { InvoicesService } from "../invoices/invoices.service";
import { AuditService } from "../audit/audit.service";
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
  ) {}

  @Get("run")
  async run(@Headers("authorization") authorization?: string) {
    assertCron(authorization);
    const work = {
      accounts: () => this.deletion.runDue(),
      invoices: () => this.invoices.eraseExpired(),
      audit: () => this.audit.forgetOld(),
    };
    const report: Record<string, unknown> = {};
    for (const [name, step] of Object.entries(work))
      report[name] = await step().catch((error: unknown) => {
        this.logger.error(
          `Maintenance step ${name} failed: ${error instanceof Error ? error.name : "unknown"}`,
        );
        return "failed";
      });
    this.logger.log(`Maintenance finished: ${JSON.stringify(report)}`);
    return report;
  }
}
