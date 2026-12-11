import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { OrgRole } from "@genyxo/db";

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

@Injectable()
export class OrgAccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<OrgPermission[]>(
      ORG_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required || required.length === 0) {
      return true;
    }

    const req = context.switchToHttp().getRequest();
    const membership = req.orgMembership as
      | { role: OrgRole; attributes?: Record<string, unknown> | null }
      | undefined;

    if (!membership) {
      throw new ForbiddenException("Organization membership required");
    }

    const ok = evaluateOrgAccess(required, {
      role: membership.role,
      attributes: membership.attributes,
      targetWorkspaceId: req.params?.workspaceId ?? req.body?.workspaceId,
      apiKeyScopes: req.apiKey?.scopes,
    });

    if (!ok) {
      throw new ForbiddenException(
        "Insufficient organization RBAC/ABAC permissions",
      );
    }

    return true;
  }
}
