import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  ForbiddenException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { Observable } from "rxjs";
import { Organization, OrgMembership, OrgRole } from "@genyxo/db";
import { TenantContextService } from "./tenant-context.service";
import { ApiKeysService } from "./api-keys.service";

/**
 * Resolves organization tenant context from either:
 * 1. `Authorization: Bearer gx_live_...` (Scoped API Key), or
 * 2. `x-org-id` header / `:orgId` route param + authenticated JWT user.
 *
 * Populates `req.org`, `req.orgMembership`, `req.apiKey`, enforces ZDR
 * `Cache-Control: no-store` headers, and wraps execution in
 * `TenantContextService.run(...)` so downstream DB queries bind `app.current_org_id`.
 */
@Injectable()
export class TenantContextInterceptor implements NestInterceptor {
  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly apiKeysService: ApiKeysService,
    @InjectRepository(Organization)
    private readonly orgRepo: Repository<Organization>,
    @InjectRepository(OrgMembership)
    private readonly membershipRepo: Repository<OrgMembership>,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    const http = context.switchToHttp();
    const req = http.getRequest();
    const res = http.getResponse();

    const authHeader: string | undefined = req.headers?.authorization;
    let orgId: string | undefined =
      req.params?.orgId || req.headers?.["x-org-id"];
    let orgRole: OrgRole | undefined;
    let apiKeyId: string | undefined;
    let scopes: string[] | undefined;

    // 1. API Key authentication (`Bearer gx_live_...`)
    if (authHeader?.startsWith("Bearer gx_live_")) {
      const rawKey = authHeader.slice("Bearer ".length).trim();
      const validated = await this.apiKeysService.validateKey(rawKey);
      if (orgId && orgId !== validated.orgId)
        throw new ForbiddenException(
          "Access denied: the API key belongs to another organization",
        );
      orgId = validated.orgId;
      apiKeyId = validated.apiKey.id;
      scopes = validated.scopes;
      orgRole = OrgRole.ADMIN; // Further intersected by apiKey.scopes in OrgAccessGuard
      req.apiKey = validated.apiKey;
      req.orgMembership = {
        orgId: validated.orgId,
        userId: validated.apiKey.createdByUserId,
        role: orgRole,
        active: true,
        attributes: validated.workspaceId
          ? { allowedWorkspaceIds: [validated.workspaceId] }
          : null,
      };
    }

    if (!orgId) {
      return next.handle();
    }

    // 2. JWT user membership resolution
    if (!req.orgMembership && req.user?.id) {
      const membership = await this.membershipRepo.findOne({
        where: { orgId, userId: req.user.id, active: true },
      });
      if (!membership) {
        throw new ForbiddenException(
          "Access denied: Not an active member of this organization",
        );
      }
      req.orgMembership = membership;
      orgRole = membership.role;
    }

    const org = await this.orgRepo.findOne({ where: { id: orgId } });
    if (org) {
      req.org = org;
      if (org.zdrEnabled && res && typeof res.header === "function") {
        res.header("Cache-Control", "no-store, no-cache, must-revalidate");
      }
    }

    return new Observable((subscriber) => {
      this.tenantContext.run(
        {
          orgId: orgId,
          userId: req.user?.id,
          orgRole,
          apiKeyId,
          scopes,
          zdrEnabled: org?.zdrEnabled ?? false,
          byokKmsKeyArn: org?.byokKmsKeyArn ?? null,
        },
        () => {
          next.handle().subscribe({
            next: (val) => subscriber.next(val),
            error: (err) => subscriber.error(err),
            complete: () => subscriber.complete(),
          });
        },
      );
    });
  }
}
