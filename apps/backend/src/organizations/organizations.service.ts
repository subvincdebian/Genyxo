import { randomBytes } from "crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  NotImplementedException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import {
  Organization,
  OrgMembership,
  OrgPlan,
  OrgRole,
  Workspace,
} from "@genyxo/db";
import { User } from "../users/user.entity";
import {
  emailDomain,
  isSharedMailDomain,
  readDomainRecords,
} from "./organization-domains";
import { mayAssignRole } from "./rbac-abac.policy";

const MAX_OWNED = 5;

@Injectable()
export class OrganizationsService {
  private readonly readRecords = readDomainRecords;

  constructor(
    @InjectRepository(Organization)
    private readonly orgRepo: Repository<Organization>,
    @InjectRepository(OrgMembership)
    private readonly membershipRepo: Repository<OrgMembership>,
    @InjectRepository(Workspace)
    private readonly workspaceRepo: Repository<Workspace>,
  ) {}

  async createOrganization(params: {
    name: string;
    slug: string;
    ownerUserId: number;
    domain?: string;
  }): Promise<{ organization: Organization; membership: OrgMembership }> {
    const existing = await this.orgRepo.findOne({
      where: { slug: params.slug },
    });
    if (existing) {
      throw new ConflictException(
        `Organization slug "${params.slug}" already exists`,
      );
    }

    const owned = await this.membershipRepo.count({
      where: { userId: params.ownerUserId, role: OrgRole.OWNER },
    });
    if (owned >= MAX_OWNED)
      throw new ForbiddenException(
        `One person can own up to ${MAX_OWNED} organizations`,
      );
    const domain = params.domain?.trim().toLowerCase() || null;
    if (domain && isSharedMailDomain(domain))
      throw new BadRequestException("A shared mail domain cannot be claimed");

    const org = this.orgRepo.create({
      name: params.name,
      slug: params.slug,
      domain,
      domainVerified: false,
      domainVerificationToken: domain
        ? `genyxo-verify=${randomBytes(16).toString("hex")}`
        : null,
      plan: OrgPlan.FREE,
      zdrEnabled: false,
      ssoEnforced: false,
    });
    const savedOrg = await this.orgRepo.save(org);

    const membership = this.membershipRepo.create({
      orgId: savedOrg.id,
      userId: params.ownerUserId,
      role: OrgRole.OWNER,
      active: true,
    });
    const savedMembership = await this.membershipRepo.save(membership);

    return { organization: savedOrg, membership: savedMembership };
  }

  async findById(orgId: string): Promise<Organization> {
    const org = await this.orgRepo.findOne({ where: { id: orgId } });
    if (!org) throw new NotFoundException("Organization not found");
    return org;
  }

  async findBySlug(slug: string): Promise<Organization> {
    const org = await this.orgRepo.findOne({ where: { slug } });
    if (!org) throw new NotFoundException("Organization not found");
    return org;
  }

  async verifyDomain(orgId: string): Promise<Organization> {
    const org = await this.findById(orgId);
    if (!org.domain || !org.domainVerificationToken)
      throw new BadRequestException("The organization has no domain to verify");
    if (isSharedMailDomain(org.domain))
      throw new BadRequestException("A shared mail domain cannot be claimed");
    const taken = await this.orgRepo.findOne({
      where: { domain: org.domain, domainVerified: true },
    });
    if (taken && taken.id !== org.id)
      throw new ConflictException(
        "This domain is already verified by another organization",
      );
    const records = await this.readRecords(org.domain);
    if (!records.includes(org.domainVerificationToken))
      throw new ConflictException(
        `Add a TXT record with the value ${org.domainVerificationToken} to ${org.domain} and try again. New records can take an hour to appear.`,
      );
    await this.orgRepo.update(org.id, { domainVerified: true });
    return { ...org, domainVerified: true };
  }

  async setZdrPolicy(
    orgId: string,
    zdrEnabled: boolean,
    byokKmsKeyArn?: string | null,
  ): Promise<Organization> {
    if (zdrEnabled || byokKmsKeyArn)
      throw new NotImplementedException(
        "Zero data retention and your own encryption key are not available yet",
      );
    const org = await this.findById(orgId);
    await this.orgRepo.update(org.id, {
      zdrEnabled: false,
      byokKmsKeyArn: null,
    });
    return { ...org, zdrEnabled: false, byokKmsKeyArn: null };
  }

  async setMember(
    actorRole: OrgRole,
    params: {
      orgId: string;
      userId: number;
      role: OrgRole;
      attributes?: Record<string, unknown> | null;
    },
  ): Promise<OrgMembership> {
    const { orgId, userId, role } = params;
    const current = await this.membershipRepo.findOne({
      where: { orgId, userId },
    });
    if (!mayAssignRole(actorRole, role, current?.role))
      throw new ForbiddenException("You cannot give or change this role");
    if (current?.role === OrgRole.OWNER && role !== OrgRole.OWNER) {
      const owners = await this.membershipRepo.count({
        where: { orgId, role: OrgRole.OWNER, active: true },
      });
      if (owners < 2)
        throw new ConflictException("The last owner cannot be changed");
    }
    if (!current) {
      const org = await this.findById(orgId);
      const person = await this.membershipRepo.manager.findOne(User, {
        where: { id: userId },
        select: { id: true, email: true, isEmailVerified: true },
      });
      if (
        !org.domainVerified ||
        !person?.isEmailVerified ||
        emailDomain(person.email) !== org.domain
      )
        throw new ForbiddenException(
          "Only people with an email on your verified domain can be added",
        );
    }
    return this.upsertMember(params);
  }

  async upsertMember(params: {
    orgId: string;
    userId: number;
    role: OrgRole;
    scimExternalId?: string | null;
    attributes?: Record<string, unknown> | null;
  }): Promise<OrgMembership> {
    let member = await this.membershipRepo.findOne({
      where: { orgId: params.orgId, userId: params.userId },
    });
    if (member) {
      member.role = params.role;
      member.active = true;
      if (params.scimExternalId !== undefined) {
        member.scimExternalId = params.scimExternalId;
      }
      if (params.attributes !== undefined) {
        member.attributes = params.attributes;
      }
    } else {
      member = this.membershipRepo.create({
        orgId: params.orgId,
        userId: params.userId,
        role: params.role,
        active: true,
        scimExternalId: params.scimExternalId ?? null,
        attributes: params.attributes ?? null,
      });
    }
    return this.membershipRepo.save(member);
  }

  async createWorkspace(params: {
    orgId: string;
    name: string;
    slug: string;
    description?: string;
  }): Promise<Workspace> {
    const ws = this.workspaceRepo.create({
      orgId: params.orgId,
      name: params.name,
      slug: params.slug,
      description: params.description ?? null,
    });
    return this.workspaceRepo.save(ws);
  }

  async listWorkspaces(orgId: string): Promise<Workspace[]> {
    return this.workspaceRepo.find({ where: { orgId } });
  }
}
