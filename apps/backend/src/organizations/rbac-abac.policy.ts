import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { OrgMembership, OrgRole } from "@genyxo/db";

export enum OrgPermission {
  ORG_READ = "org:read",
  ORG_UPDATE = "org:update",
  ORG_DELETE = "org:delete",
  MEMBERS_READ = "members:read",
  MEMBERS_MANAGE = "members:manage",
  WORKSPACES_READ = "workspaces:read",
  WORKSPACES_WRITE = "workspaces:write",
  API_KEYS_READ = "api_keys:read",
  API_KEYS_MANAGE = "api_keys:manage",
  SSO_MANAGE = "sso:manage",
  SCIM_MANAGE = "scim:manage",
  BILLING_READ = "billing:read",
  BILLING_MANAGE = "billing:manage",
  AUDIT_READ = "audit:read",
  AUDIT_EXPORT = "audit:export",
  ZDR_MANAGE = "zdr:manage",
}

const ROLE_PERMISSIONS: Record<OrgRole, ReadonlySet<OrgPermission>> = {
  [OrgRole.OWNER]: new Set(Object.values(OrgPermission)),
  [OrgRole.ADMIN]: new Set([
    OrgPermission.ORG_READ,
    OrgPermission.ORG_UPDATE,
    OrgPermission.MEMBERS_READ,
    OrgPermission.MEMBERS_MANAGE,
    OrgPermission.WORKSPACES_READ,
    OrgPermission.WORKSPACES_WRITE,
    OrgPermission.API_KEYS_READ,
    OrgPermission.API_KEYS_MANAGE,
    OrgPermission.SSO_MANAGE,
    OrgPermission.SCIM_MANAGE,
    OrgPermission.AUDIT_READ,
    OrgPermission.AUDIT_EXPORT,
    OrgPermission.ZDR_MANAGE,
  ]),
  [OrgRole.MEMBER]: new Set([
    OrgPermission.ORG_READ,
    OrgPermission.WORKSPACES_READ,
    OrgPermission.WORKSPACES_WRITE,
  ]),
  [OrgRole.BILLING_ADMIN]: new Set([
    OrgPermission.ORG_READ,
    OrgPermission.BILLING_READ,
    OrgPermission.BILLING_MANAGE,
    OrgPermission.API_KEYS_READ,
  ]),
  [OrgRole.AUDITOR]: new Set([
    OrgPermission.ORG_READ,
    OrgPermission.MEMBERS_READ,
    OrgPermission.WORKSPACES_READ,
    OrgPermission.AUDIT_READ,
    OrgPermission.AUDIT_EXPORT,
  ]),
};

export interface AbacContext {
  role: OrgRole;
  attributes?: Record<string, unknown> | null;
  targetWorkspaceId?: string;
  apiKeyScopes?: string[];
}

export function evaluateOrgAccess(
  required: OrgPermission[],
  ctx: AbacContext,
): boolean {
  // 1. RBAC check
  const allowed = ROLE_PERMISSIONS[ctx.role];
  if (!allowed) return false;
  for (const perm of required) {
    if (!allowed.has(perm)) return false;
  }

  // 2. ABAC: workspace scoping if member has explicit allowedWorkspaceIds
  if (
    ctx.targetWorkspaceId &&
    ctx.attributes &&
    Array.isArray(ctx.attributes.allowedWorkspaceIds)
  ) {
    const allowedWs = ctx.attributes.allowedWorkspaceIds as string[];
    if (
      ctx.role !== OrgRole.OWNER &&
      ctx.role !== OrgRole.ADMIN &&
      !allowedWs.includes(ctx.targetWorkspaceId)
    ) {
      return false;
    }
  }

  // 3. API Key scope intersection (if authenticated via API key)
  if (ctx.apiKeyScopes) {
    for (const perm of required) {
      if (!ctx.apiKeyScopes.includes("*") && !ctx.apiKeyScopes.includes(perm)) {
        return false;
      }
    }
  }

  return true;
}

export const ORG_PERMISSIONS_KEY = "org_permissions";

export const RequireOrgPermissions = (...permissions: OrgPermission[]) =>
  SetMetadata(ORG_PERMISSIONS_KEY, permissions);

const RANK: Record<OrgRole, number> = {
  [OrgRole.OWNER]: 3,
  [OrgRole.ADMIN]: 2,
  [OrgRole.BILLING_ADMIN]: 1,
  [OrgRole.AUDITOR]: 1,
  [OrgRole.MEMBER]: 0,
};

export const mayAssignRole = (
  actor: OrgRole,
  target: OrgRole,
  current?: OrgRole,
) =>
  RANK[actor] >= RANK[target] &&
  (current === undefined || RANK[actor] >= RANK[current]);

export const permissionsOf = (role: OrgRole) => ROLE_PERMISSIONS[role];

@Injectable()
export class OrgAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(OrgMembership)
    private readonly memberships: Repository<OrgMembership>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<OrgPermission[]>(
      ORG_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    const req = context.switchToHttp().getRequest();
    const orgId = req.params?.orgId;
    const userId = Number(req.user?.id);
    if (!required?.length)
      throw new ForbiddenException("This action has no access rule");
    if (typeof orgId !== "string" || !Number.isSafeInteger(userId))
      throw new ForbiddenException("Organization membership required");
    const membership = await this.memberships.findOne({
      where: { orgId, userId, active: true },
    });
    if (
      !membership ||
      !evaluateOrgAccess(required, {
        role: membership.role,
        attributes: membership.attributes,
        targetWorkspaceId: req.params?.workspaceId ?? req.body?.workspaceId,
      })
    )
      throw new ForbiddenException("Not allowed in this organization");
    req.orgMembership = membership;
    return true;
  }
}
