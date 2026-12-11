import { randomBytes } from "crypto";
import {
  Injectable,
  NotFoundException,
  ConflictException,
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

@Injectable()
export class OrganizationsService {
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
    plan?: OrgPlan;
  }): Promise<{ organization: Organization; membership: OrgMembership }> {
    const existing = await this.orgRepo.findOne({
      where: { slug: params.slug },
    });
    if (existing) {
      throw new ConflictException(
        `Organization slug "${params.slug}" already exists`,
      );
    }

    const org = this.orgRepo.create({
      name: params.name,
      slug: params.slug,
      domain: params.domain?.toLowerCase() ?? null,
      domainVerified: false,
      domainVerificationToken: params.domain
        ? `genyxo-verify=${randomBytes(16).toString("hex")}`
        : null,
      plan: params.plan ?? OrgPlan.ENTERPRISE,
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

  async verifyDomain(
    orgId: string,
    providedToken: string,
  ): Promise<Organization> {
    const org = await this.findById(orgId);
    if (
      !org.domainVerificationToken ||
      org.domainVerificationToken !== providedToken
    ) {
      throw new ConflictException("Domain verification token mismatch");
    }
    org.domainVerified = true;
    return this.orgRepo.save(org);
  }

  async setZdrPolicy(
    orgId: string,
    zdrEnabled: boolean,
    byokKmsKeyArn?: string | null,
  ): Promise<Organization> {
    const org = await this.findById(orgId);
    org.zdrEnabled = zdrEnabled;
    if (byokKmsKeyArn !== undefined) {
      org.byokKmsKeyArn = byokKmsKeyArn;
    }
    return this.orgRepo.save(org);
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
