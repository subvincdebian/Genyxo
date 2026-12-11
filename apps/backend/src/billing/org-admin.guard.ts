import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";

export interface AuthenticatedOrgUser {
  id?: string | number;
  userId?: string | number;
  role?: string;
  orgId?: string;
  orgRole?: string;
}

@Injectable()
export class OrgAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{
      user?: AuthenticatedOrgUser;
      params?: { orgId?: string };
    }>();

    const user = req.user;
    if (!user) {
      throw new ForbiddenException("Authentication required");
    }

    const role = (user.role ?? "").toLowerCase();
    const orgRole = (user.orgRole ?? "").toLowerCase();

    // Global platform admins can inspect any org
    if (role === "admin" || role === "superadmin") {
      return true;
    }

    const targetOrgId = req.params?.orgId;
    const isOrgAdmin =
      role === "org_admin" || orgRole === "admin" || orgRole === "owner";

    if (!isOrgAdmin) {
      throw new ForbiddenException("Organization admin privileges required");
    }

    if (targetOrgId && user.orgId && user.orgId !== targetOrgId) {
      throw new ForbiddenException(
        "Cross-organization billing access is forbidden",
      );
    }

    return true;
  }
}
