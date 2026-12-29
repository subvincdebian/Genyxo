import {
  Controller,
  Get,
  Header,
  Param,
  Query,
  NotFoundException,
} from "@nestjs/common";
import {
  Staff,
  StaffOnly,
  StaffPermission,
  StaffSensitive,
} from "../staff/staff-permission.decorator";
import type { StaffActor } from "../staff/staff.guard";
import { AuditService } from "./audit.service";
import { AuditLogQueryDto } from "./dto/audit-log-query.dto";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";

@ApiTags("Audit")
@ApiBearerAuth("JWT-auth")
@Controller([
  "staff-api/audit-logs",
  "are-you-sure-you-want-to-admin/audit-logs",
])
@StaffOnly()
@StaffPermission("audit.read")
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @ApiOperation({ summary: "Query immutable audit logs" })
  @Get()
  async getAuditLogs(@Query() query: AuditLogQueryDto) {
    const page = await this.auditService.findAll(query);
    return { ...page, people: await this.auditService.people(page.items) };
  }

  @Get("export")
  @StaffSensitive("audit.export")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="audit.csv"')
  exportAuditLogs(
    @Staff() actor: StaffActor,
    @Query() query: AuditLogQueryDto,
  ) {
    return this.auditService.exportFile(actor, query);
  }

  @Get(":id")
  async getAuditLogById(@Param("id") id: string) {
    const log = await this.auditService.findById(id);
    if (!log) {
      throw new NotFoundException(`Audit log with ID ${id} not found.`);
    }
    return log;
  }
}
