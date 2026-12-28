import { createHash, randomBytes } from "node:crypto";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";
import { Organization, OrgMembership, OrgRole, ScimToken } from "@genyxo/db";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";
import { emailDomain } from "../organizations/organization-domains";
import { User } from "../users/user.entity";
import { UsersService } from "../users/users.service";
import type {
  ScimPageDto,
  ScimPatchDto,
  ScimUserDto,
} from "./enterprise-auth.dto";

const SCIM_USER_SCHEMA = "urn:ietf:params:scim:schemas:core:2.0:User";
const SCIM_LIST_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
const PAGE = 100;

export function hashScimToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function scimBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return undefined;
  const text = value.trim().toLowerCase();
  return text === "true" ? true : text === "false" ? false : undefined;
}

const directoryRole = (raw?: string): OrgRole => {
  const role = Object.values(OrgRole).find(
    (item) => item === raw?.trim().toLowerCase(),
  );
  return role && role !== OrgRole.OWNER ? role : OrgRole.MEMBER;
};

@Injectable()
export class ScimService {
  constructor(
    @InjectRepository(ScimToken)
    private readonly tokens: Repository<ScimToken>,
    @InjectRepository(OrgMembership)
    private readonly memberships: Repository<OrgMembership>,
    @InjectRepository(Organization)
    private readonly organizations: Repository<Organization>,
    private readonly audit: AuditService,
    private readonly users: UsersService,
  ) {}

  async createToken(orgId: string, name: string) {
    const rawToken = `gx_scim_${randomBytes(24).toString("hex")}`;
    const { tokenHash: _hidden, ...token } = await this.tokens.save(
      this.tokens.create({
        orgId,
        name,
        tokenHash: hashScimToken(rawToken),
        active: true,
      }),
    );
    return { token, rawToken };
  }

  listTokens(orgId: string) {
    return this.tokens.find({
      where: { orgId },
      select: {
        id: true,
        name: true,
        active: true,
        lastUsedAt: true,
        createdAt: true,
      },
      order: { createdAt: "DESC" },
      take: 100,
    });
  }

  async revokeToken(orgId: string, id: string) {
    const { affected } = await this.tokens.update(
      { id, orgId },
      { active: false },
    );
    return Boolean(affected);
  }

  async authenticateBearer(authHeader?: string): Promise<string> {
    const raw = /^Bearer (gx_scim_[a-f0-9]{48})$/.exec(authHeader ?? "")?.[1];
    const record =
      raw &&
      (await this.tokens.findOne({
        where: { tokenHash: hashScimToken(raw), active: true },
      }));
    if (!record)
      throw new UnauthorizedException("Invalid or revoked SCIM token");
    await this.tokens.update(record.id, { lastUsedAt: new Date() });
    return record.orgId;
  }

  async listUsers(orgId: string, page: ScimPageDto = {}) {
    const start = page.startIndex ?? 1;
    const take = page.count ?? PAGE;
    const wanted = page.filter
      ? /^\s*userName\s+eq\s+"([^"]{3,254})"\s*$/i.exec(page.filter)?.[1]
      : undefined;
    if (page.filter && !wanted)
      throw new BadRequestException("Only a userName eq filter is supported");
    const person = wanted
      ? await this.users.findOneByEmail(wanted.toLowerCase())
      : null;
    const [rows, total] =
      wanted && !person
        ? [[], 0]
        : await this.memberships.findAndCount({
            where: { orgId, ...(person ? { userId: person.id } : {}) },
            order: { createdAt: "ASC", id: "ASC" },
            skip: start - 1,
            take,
          });
    const emails = await this.emails(rows);
    return {
      schemas: [SCIM_LIST_SCHEMA],
      totalResults: total,
      startIndex: start,
      itemsPerPage: rows.length,
      Resources: rows.map((row) => this.resource(row, emails)),
    };
  }

  private async emails(rows: readonly OrgMembership[]) {
    if (!rows.length) return new Map<number, string>();
    const people = await this.memberships.manager.find(User, {
      where: { id: In(rows.map((row) => row.userId)) },
      select: { id: true, email: true },
    });
    return new Map(people.map(({ id, email }) => [id, email]));
  }

  async provisionUser(orgId: string, payload: ScimUserDto) {
    const email = payload.userName.trim().toLowerCase();
    const org = await this.organizations.findOne({ where: { id: orgId } });
    if (
      !org?.domainVerified ||
      !org.domain ||
      !email.includes("@") ||
      emailDomain(email) !== org.domain
    )
      throw new ForbiddenException(
        "Only addresses on the verified company domain can be added",
      );
    const person =
      (await this.users.findOneByEmail(email)) ??
      (await this.users.create({
        email,
        name: (payload.displayName || email.split("@")[0]).slice(0, 100),
      }));
    const known = await this.memberships.findOne({
      where: { orgId, userId: person.id },
    });
    if (known?.role === OrgRole.OWNER)
      throw new ForbiddenException("An owner is managed in Genyxo only");
    const active = scimBoolean(payload.active) ?? true;
    const saved = await this.memberships.save(
      Object.assign(
        known ?? this.memberships.create({ orgId, userId: person.id }),
        {
          role: directoryRole(payload.roles?.[0]?.value),
          active,
          scimExternalId: payload.externalId ?? known?.scimExternalId ?? null,
        },
      ),
    );
    if (!active) await this.users.endAllSessions(person.id);
    await this.record(saved, active);
    return this.resource(saved, new Map([[person.id, email]]));
  }

  async patchUser(orgId: string, id: string, body: ScimPatchDto) {
    let active = scimBoolean(body.active);
    for (const { path, value } of body.Operations ?? []) {
      const next = scimBoolean(
        path?.toLowerCase() === "active"
          ? value
          : !path && value && typeof value === "object"
            ? (value as { active?: unknown }).active
            : undefined,
      );
      if (next !== undefined) active = next;
    }
    const row = await this.memberships.findOne({ where: { id, orgId } });
    if (!row) throw new NotFoundException("User not found");
    if (active !== undefined && active !== row.active) {
      if (row.role === OrgRole.OWNER)
        throw new ForbiddenException("An owner is managed in Genyxo only");
      await this.memberships.update({ id, orgId }, { active });
      row.active = active;
      if (!active) await this.users.endAllSessions(row.userId);
      await this.record(row, active);
    }
    return this.resource(row, await this.emails([row]));
  }

  private record(row: OrgMembership, active: boolean) {
    return this.audit.record({
      orgId: row.orgId,
      userId: row.userId,
      action: active
        ? AuditAction.SCIM_USER_PROVISIONED
        : AuditAction.SCIM_USER_DEACTIVATED,
      resource: "org_membership",
      resourceId: row.id,
      newValues: { role: row.role, active },
    });
  }

  private resource(row: OrgMembership, emails: ReadonlyMap<number, string>) {
    const time = (value?: Date) => new Date(value ?? Date.now()).toISOString();
    return {
      schemas: [SCIM_USER_SCHEMA],
      id: row.id,
      externalId: row.scimExternalId ?? null,
      userName: emails.get(row.userId) ?? `user-${row.userId}`,
      active: row.active,
      meta: {
        resourceType: "User" as const,
        created: time(row.createdAt),
        lastModified: time(row.updatedAt),
      },
    };
  }
}
