import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Organization, OrgMembership, Workspace, ApiKey } from "@genyxo/db";
import { OrganizationsService } from "./organizations.service";
import { OrganizationsController } from "./organizations.controller";
import { ApiKeysService } from "./api-keys.service";
import { TenantContextService } from "./tenant-context.service";
import { TenantContextInterceptor } from "./tenant-context.interceptor";
import { OrgAccessGuard } from "./rbac-abac.policy";
import { McpPolicyEngine } from "./mcp-policy.engine";
import { AuditModule } from "../audit/audit.module";

@Module({
  imports: [
    TypeOrmModule.forFeature([Organization, OrgMembership, Workspace, ApiKey]),
    AuditModule,
  ],
  controllers: [OrganizationsController],
  providers: [
    OrganizationsService,
    ApiKeysService,
    TenantContextService,
    TenantContextInterceptor,
    OrgAccessGuard,
    McpPolicyEngine,
  ],
  exports: [
    TypeOrmModule,
    OrganizationsService,
    ApiKeysService,
    TenantContextService,
    TenantContextInterceptor,
    OrgAccessGuard,
    McpPolicyEngine,
  ],
})
export class OrganizationsModule {}
