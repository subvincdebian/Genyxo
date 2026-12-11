import { createHash, randomBytes } from "crypto";
import {
  Injectable,
  UnauthorizedException,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { OrgMembership, OrgRole, ScimToken } from "@genyxo/db";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";

export interface ScimUserPayload {
  schemas?: string[];
  externalId?: string;
  userName: string;
  active?: boolean;
  displayName?: string;
  roles?: Array<{ value: string }>;
}

export interface ScimUserResource {
  schemas: string[];
  id: string;
  externalId?: string | null;
  userName: string;
  active: boolean;
  meta: {
    resourceType: "User";
    created: string;
    lastModified: string;
  };
}

const SCIM_USER_SCHEMA = "urn:ietf:params:scim:schemas:core:2.0:User";
const SCIM_LIST_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:ListResponse";

export function hashScimToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

@Injectable()
export class ScimService {
  constructor(
    @InjectRepository(ScimToken)
    private readonly scimTokenRepo: Repository<ScimToken>,
    @InjectRepository(OrgMembership)
    private readonly membershipRepo: Repository<OrgMembership>,
    private readonly auditService: AuditService,
  ) {}

  async createToken(
    orgId: string,
    name: string,
  ): Promise<{ token: ScimToken; rawToken: string }> {
    const rawToken = `gx_scim_${randomBytes(24).toString("hex")}`;
    const entity = this.scimTokenRepo.create({
      orgId,
      name,
      tokenHash: hashScimToken(rawToken),
      active: true,
    });
    const saved = await this.scimTokenRepo.save(entity);
    return { token: saved, rawToken };
  }

  async authenticateBearer(authHeader?: string): Promise<string> {
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new UnauthorizedException("Missing SCIM Bearer token");
    }
    const rawToken = authHeader.slice("Bearer ".length).trim();
    const tokenHash = hashScimToken(rawToken);
    const record = await this.scimTokenRepo.findOne({
      where: { tokenHash, active: true },
    });
    if (!record) {
      throw new UnauthorizedException("Invalid or revoked SCIM token");
    }
    record.lastUsedAt = new Date();
    await this.scimTokenRepo.save(record);
    return record.orgId;
  }

  async listUsers(orgId: string): Promise<{
    schemas: string[];
    totalResults: number;
    Resources: ScimUserResource[];
  }> {
    const members = await this.membershipRepo.find({ where: { orgId } });
    return {
      schemas: [SCIM_LIST_SCHEMA],
      totalResults: members.length,
      Resources: members.map((m) => this.toScimResource(m, `user-${m.userId}`)),
    };
  }

  async provisionUser(
    orgId: string,
    payload: ScimUserPayload,
    resolveOrCreateUserId: (email: string) => Promise<number>,
  ): Promise<ScimUserResource> {
    const email = payload.userName.trim().toLowerCase();
    const userId = await resolveOrCreateUserId(email);
    const requestedRole = this.mapScimRole(payload.roles?.[0]?.value);
    const isActive = payload.active !== false;

    let membership = await this.membershipRepo.findOne({
      where: { orgId, userId },
    });
    if (membership) {
      membership.active = isActive;
      membership.role = requestedRole;
      membership.scimExternalId =
        payload.externalId ?? membership.scimExternalId;
    } else {
      membership = this.membershipRepo.create({
        orgId,
        userId,
        role: requestedRole,
        active: isActive,
        scimExternalId: payload.externalId ?? null,
      });
    }

    const saved = await this.membershipRepo.save(membership);

    await this.auditService.record({
      orgId,
      userId,
      action: isActive
        ? AuditAction.SCIM_USER_PROVISIONED
        : AuditAction.SCIM_USER_DEACTIVATED,
      resource: "org_membership",
      resourceId: saved.id,
      newValues: {
        email,
        role: saved.role,
        active: saved.active,
        scimExternalId: saved.scimExternalId,
      },
    });

    return this.toScimResource(saved, email);
  }

  async updateUserActiveStatus(
    orgId: string,
    membershipId: string,
    active: boolean,
    onDeactivate?: (userId: number) => Promise<void>,
  ): Promise<ScimUserResource> {
    const membership = await this.membershipRepo.findOne({
      where: { id: membershipId, orgId },
    });
    if (!membership) {
      throw new NotFoundException("SCIM user not found in organization");
    }

    membership.active = active;
    const saved = await this.membershipRepo.save(membership);

    if (!active && onDeactivate) {
      await onDeactivate(membership.userId);
    }

    await this.auditService.record({
      orgId,
      userId: membership.userId,
      action: active
        ? AuditAction.SCIM_USER_PROVISIONED
        : AuditAction.SCIM_USER_DEACTIVATED,
      resource: "org_membership",
      resourceId: saved.id,
      newValues: { active: saved.active },
    });

    return this.toScimResource(saved, `user-${saved.userId}`);
  }

  private mapScimRole(rawRole?: string): OrgRole {
    if (!rawRole) return OrgRole.MEMBER;
    const normalized = rawRole.toLowerCase();
    if (Object.values(OrgRole).includes(normalized as OrgRole)) {
      return normalized as OrgRole;
    }
    return OrgRole.MEMBER;
  }

  private toScimResource(
    membership: OrgMembership,
    userName: string,
  ): ScimUserResource {
    return {
      schemas: [SCIM_USER_SCHEMA],
      id: membership.id,
      externalId: membership.scimExternalId ?? null,
      userName,
      active: membership.active,
      meta: {
        resourceType: "User",
        created: membership.createdAt
          ? new Date(membership.createdAt).toISOString()
          : new Date().toISOString(),
        lastModified: membership.updatedAt
          ? new Date(membership.updatedAt).toISOString()
          : new Date().toISOString(),
      },
    };
  }
}
