import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Req,
  UseGuards,
  Optional,
  ForbiddenException,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { RedisService } from "@liaoliaots/nestjs-redis";
import { OrganizationsService } from "./organizations.service";
import { ApiKeysService, publicApiKey } from "./api-keys.service";
import { seal } from "../billing/field-crypto";
import {
  CreateApiKeyDto,
  CreateOrganizationDto,
  CreateWorkspaceDto,
  EnterpriseSettingsDto,
  PutEnterpriseSettingsDto,
  UpdateZdrDto,
  UpsertMemberDto,
} from "./organizations.dto";
import {
  OrgAccessGuard,
  OrgPermission,
  RequireOrgPermissions,
  permissionsOf,
} from "./rbac-abac.policy";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";
import {
  McpPolicyEngine,
  McpPolicyStatement,
  PolicyEvaluationInput,
} from "./mcp-policy.engine";

export type EnterprisePortalSettings = EnterpriseSettingsDto;

const KEPT_SECRET = "••••••••";

const ENTERPRISE_SETTINGS_PREFIX = "genyxo:org:enterprise_settings:";

const hideSecret = (
  settings: EnterprisePortalSettings,
): EnterprisePortalSettings => ({
  ...settings,
  siem: {
    ...settings.siem,
    authHeader: settings.siem?.authHeader ? KEPT_SECRET : "",
  },
});

@Controller("organizations")
@UseGuards(AuthGuard("jwt"))
export class OrganizationsController {
  private readonly localEnterpriseSettings = new Map<
    string,
    EnterprisePortalSettings
  >();

  constructor(
    private readonly orgsService: OrganizationsService,
    private readonly apiKeysService: ApiKeysService,
    private readonly auditService: AuditService,
    private readonly mcpPolicyEngine: McpPolicyEngine,
    @Optional() private readonly redisService?: RedisService,
  ) {}

  private getRedis() {
    try {
      return this.redisService?.getOrNil() ?? null;
    } catch {
      return null;
    }
  }

  @Get(":orgId/enterprise/settings")
  @UseGuards(OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.ORG_READ)
  async getEnterpriseSettings(@Param("orgId") orgId: string) {
    const settings = await this.readSettings(orgId);
    return { orgId, settings: settings && hideSecret(settings) };
  }

  private async readSettings(orgId: string) {
    const raw = await this.getRedis()?.get(
      `${ENTERPRISE_SETTINGS_PREFIX}${orgId}`,
    );
    return raw
      ? (JSON.parse(raw) as EnterprisePortalSettings)
      : (this.localEnterpriseSettings.get(orgId) ?? null);
  }

  @Put(":orgId/enterprise/settings")
  @UseGuards(OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.ORG_UPDATE)
  async putEnterpriseSettings(
    @Req() req: any,
    @Param("orgId") orgId: string,
    @Body() body: PutEnterpriseSettingsDto,
  ) {
    const typed = body.settings.siem.authHeader;
    const known = (await this.readSettings(orgId))?.siem.authHeader ?? "";
    const settings: EnterprisePortalSettings = {
      ...body.settings,
      siem: {
        ...body.settings.siem,
        authHeader:
          typed === KEPT_SECRET
            ? known
            : typed && seal(typed, `org-siem:${orgId}`),
      },
    };
    this.localEnterpriseSettings.set(orgId, settings);
    const redis = this.getRedis();
    if (redis) {
      await redis.set(
        `${ENTERPRISE_SETTINGS_PREFIX}${orgId}`,
        JSON.stringify(settings),
      );
    }
    await this.auditService.record({
      orgId,
      actorId: req.user.id,
      action: AuditAction.ORG_ZDR_UPDATED,
      resource: "enterprise_settings",
      resourceId: orgId,
      newValues: {
        dlpMode: settings.dlpMode,
        siemEnabled: settings.siem?.enabled,
        departmentBudgets: settings.budgets?.length ?? 0,
      },
    });
    return { orgId, settings: hideSecret(settings) };
  }

  @Get(":orgId/mcp-policies")
  @UseGuards(OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.ORG_READ)
  async getMcpPolicies(@Param("orgId") orgId: string) {
    return {
      orgId,
      policies: await this.mcpPolicyEngine.loadOrgPolicies(orgId),
    };
  }

  @Put(":orgId/mcp-policies")
  @UseGuards(OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.ORG_UPDATE)
  async putMcpPolicies(
    @Param("orgId") orgId: string,
    @Body() body: { policies: McpPolicyStatement[] },
  ) {
    const saved = await this.mcpPolicyEngine.saveOrgPolicies(
      orgId,
      Array.isArray(body?.policies) ? body.policies : [],
    );
    return { orgId, policies: saved };
  }

  @Post(":orgId/mcp-policies/evaluate")
  @UseGuards(OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.ORG_READ)
  async evaluateMcpPolicy(
    @Param("orgId") orgId: string,
    @Body()
    body: Omit<PolicyEvaluationInput, "principal"> & {
      principal: Omit<PolicyEvaluationInput["principal"], "orgId">;
    },
  ) {
    return this.mcpPolicyEngine.evaluate({
      ...body,
      principal: { ...body.principal, orgId },
    });
  }

  @Post()
  async create(@Req() req: any, @Body() body: CreateOrganizationDto) {
    const result = await this.orgsService.createOrganization({
      ...body,
      ownerUserId: req.user.id,
    });
    await this.auditService.record({
      orgId: result.organization.id,
      actorId: req.user.id,
      action: AuditAction.ORG_CREATED,
      resource: "organization",
      resourceId: result.organization.id,
      newValues: { name: body.name, slug: body.slug, domain: body.domain },
    });
    return result;
  }

  @Post(":orgId/domain/verify")
  @UseGuards(OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.ORG_UPDATE)
  async verifyDomain(@Req() req: any, @Param("orgId") orgId: string) {
    const org = await this.orgsService.verifyDomain(orgId);
    await this.auditService.record({
      orgId,
      actorId: req.user.id,
      action: AuditAction.ORG_DOMAIN_VERIFIED,
      resource: "organization",
      resourceId: orgId,
      newValues: { domain: org.domain, domainVerified: true },
    });
    return org;
  }

  @Patch(":orgId/compliance/zdr")
  @UseGuards(OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.ZDR_MANAGE)
  async updateZdr(
    @Req() req: any,
    @Param("orgId") orgId: string,
    @Body() body: UpdateZdrDto,
  ) {
    const org = await this.orgsService.setZdrPolicy(
      orgId,
      body.zdrEnabled,
      body.byokKmsKeyArn,
    );
    await this.auditService.record({
      orgId,
      actorId: req.user.id,
      action: AuditAction.ORG_ZDR_UPDATED,
      resource: "organization",
      resourceId: orgId,
      newValues: {
        zdrEnabled: org.zdrEnabled,
        byokKmsKeyArn: org.byokKmsKeyArn ? "[CONFIGURED]" : null,
      },
    });
    return org;
  }

  @Post(":orgId/members")
  @UseGuards(OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.MEMBERS_MANAGE)
  async upsertMember(
    @Req() req: any,
    @Param("orgId") orgId: string,
    @Body() body: UpsertMemberDto,
  ) {
    const member = await this.orgsService.setMember(req.orgMembership.role, {
      orgId,
      userId: body.userId,
      role: body.role,
      attributes: body.attributes && { ...body.attributes },
    });
    await this.auditService.record({
      orgId,
      actorId: req.user.id,
      userId: body.userId,
      action: AuditAction.ORG_MEMBER_UPDATED,
      resource: "org_membership",
      resourceId: member.id,
      newValues: { role: body.role },
    });
    return member;
  }

  @Post(":orgId/workspaces")
  @UseGuards(OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.WORKSPACES_WRITE)
  async createWorkspace(
    @Req() req: any,
    @Param("orgId") orgId: string,
    @Body() body: CreateWorkspaceDto,
  ) {
    const ws = await this.orgsService.createWorkspace({ ...body, orgId });
    await this.auditService.record({
      orgId,
      actorId: req.user.id,
      action: AuditAction.WORKSPACE_CREATED,
      resource: "workspace",
      resourceId: ws.id,
      newValues: { name: ws.name, slug: ws.slug },
    });
    return ws;
  }

  @Get(":orgId/workspaces")
  @UseGuards(OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.WORKSPACES_READ)
  async listWorkspaces(@Param("orgId") orgId: string) {
    return this.orgsService.listWorkspaces(orgId);
  }

  @Post(":orgId/api-keys")
  @UseGuards(OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.API_KEYS_MANAGE)
  async createApiKey(
    @Req() req: any,
    @Param("orgId") orgId: string,
    @Body() body: CreateApiKeyDto,
  ) {
    const own = permissionsOf(req.orgMembership.role);
    if (!body.scopes.every((scope) => own.has(scope)))
      throw new ForbiddenException("A key cannot do more than you can");
    const { apiKey, rawKey } = await this.apiKeysService.createKey({
      orgId,
      workspaceId: body.workspaceId ?? null,
      createdByUserId: req.user.id,
      name: body.name,
      scopes: body.scopes,
      spendLimitCents: body.spendLimitCents ?? null,
      rateLimitRpm: body.rateLimitRpm ?? null,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
    });
    await this.auditService.record({
      orgId,
      actorId: req.user.id,
      action: AuditAction.API_KEY_CREATED,
      resource: "api_key",
      resourceId: apiKey.id,
      newValues: {
        name: apiKey.name,
        keyPrefix: apiKey.keyPrefix,
        scopes: apiKey.scopes,
      },
    });
    return { apiKey: publicApiKey(apiKey), rawKey };
  }

  @Get(":orgId/api-keys")
  @UseGuards(OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.API_KEYS_MANAGE)
  async listApiKeys(@Param("orgId") orgId: string) {
    return (await this.apiKeysService.listKeys(orgId)).map(publicApiKey);
  }

  @Post(":orgId/api-keys/:keyId/rotate")
  @UseGuards(OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.API_KEYS_MANAGE)
  async rotateApiKey(
    @Req() req: any,
    @Param("orgId") orgId: string,
    @Param("keyId") keyId: string,
  ) {
    const result = await this.apiKeysService.rotateKey(
      orgId,
      keyId,
      req.user.id,
    );
    await this.auditService.record({
      orgId,
      actorId: req.user.id,
      action: AuditAction.API_KEY_CREATED,
      resource: "api_key",
      resourceId: result.apiKey.id,
      newValues: {
        rotatedFrom: result.revokedKeyId,
        keyPrefix: result.apiKey.keyPrefix,
      },
    });
    return { ...result, apiKey: publicApiKey(result.apiKey) };
  }

  @Delete(":orgId/api-keys/:keyId")
  @UseGuards(OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.API_KEYS_MANAGE)
  async revokeApiKey(
    @Req() req: any,
    @Param("orgId") orgId: string,
    @Param("keyId") keyId: string,
  ) {
    const revoked = await this.apiKeysService.revokeKey(orgId, keyId);
    await this.auditService.record({
      orgId,
      actorId: req.user.id,
      action: AuditAction.API_KEY_REVOKED,
      resource: "api_key",
      resourceId: keyId,
      newValues: { revokedAt: revoked.revokedAt },
    });
    return publicApiKey(revoked);
  }
}
