import type { ExecutionContext } from "@nestjs/common";
import { OrgRole } from "@genyxo/db";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { ByokCryptoService } from "../compliance/byok-crypto.service";
import { ApiKeysService, publicApiKey } from "./api-keys.service";
import { CreateApiKeyDto, CreateOrganizationDto } from "./organizations.dto";
import { OrganizationsService } from "./organizations.service";
import { OrgAccessGuard, OrgPermission } from "./rbac-abac.policy";

const ORG = "11111111-1111-4111-8111-111111111111";

describe("OrgAccessGuard", () => {
  const guard = (
    required: OrgPermission[] | undefined,
    rows: { orgId: string; userId: number; role: OrgRole }[],
  ) =>
    new OrgAccessGuard(
      { getAllAndOverride: () => required } as never,
      {
        findOne: async ({
          where,
        }: {
          where: { orgId: string; userId: number };
        }) =>
          rows.find(
            (row) => row.orgId === where.orgId && row.userId === where.userId,
          ) ?? null,
      } as never,
    );
  const request = (orgId: string, id = 1) => {
    const req = { params: { orgId }, user: { id } };
    return {
      req,
      context: {
        getHandler: () => null,
        getClass: () => null,
        switchToHttp: () => ({ getRequest: () => req }),
      } as unknown as ExecutionContext,
    };
  };
  const rows = [{ orgId: ORG, userId: 1, role: OrgRole.ADMIN }];

  it("uses the role in the organization of the address", async () => {
    const { req, context } = request(ORG);
    const it = guard([OrgPermission.ORG_UPDATE], rows);
    expect(await it.canActivate(context)).toBe(true);
    expect(req).toHaveProperty("orgMembership", rows[0]);
    await expect(it.canActivate(request("other").context)).rejects.toThrow();
    await expect(it.canActivate(request(ORG, 2).context)).rejects.toThrow();
    await expect(
      guard([OrgPermission.BILLING_MANAGE], rows).canActivate(context),
    ).rejects.toThrow();
    await expect(guard(undefined, rows).canActivate(context)).rejects.toThrow();
  });
});

describe("OrganizationsService", () => {
  const setup = (more: { role?: OrgRole; email?: string } = {}) => {
    const org = {
      id: ORG,
      domain: "acme.example",
      domainVerified: false,
      domainVerificationToken: "genyxo-verify=abc",
    };
    const saved: Record<string, unknown>[] = [];
    const service = new OrganizationsService(
      {
        findOne: async ({ where }: { where: { id?: string } }) =>
          where.id ? org : null,
        update: async (_id: string, next: object) => {
          Object.assign(org, next);
        },
        create: (row: object) => row,
        save: async (row: object) => ({ id: ORG, ...row }),
      } as never,
      {
        findOne: async () =>
          more.role ? { role: more.role, active: true } : null,
        count: async () => 1,
        create: (row: object) => row,
        save: async (row: Record<string, unknown>) => {
          saved.push(row);
          return row;
        },
        manager: {
          findOne: async () => ({
            id: 7,
            email: more.email ?? "x@acme.example",
            isEmailVerified: true,
          }),
        },
      } as never,
      {} as never,
    );
    return { service, org, saved };
  };
  const member = (role: OrgRole) => ({ orgId: ORG, userId: 7, role });

  it("believes a domain only after its TXT record", async () => {
    const { service, org } = setup();
    const records: string[] = [];
    Object.assign(service, { readRecords: async () => records });
    await expect(service.verifyDomain(ORG)).rejects.toThrow("TXT record");
    records.push("v=spf1 -all", "genyxo-verify=abc");
    await service.verifyDomain(ORG);
    expect(org.domainVerified).toBe(true);
  });

  it("does not sell a shared mail domain or a paid plan", async () => {
    const { service } = setup();
    const base = { name: "Acme", slug: "acme", ownerUserId: 1 };
    await expect(
      service.createOrganization({ ...base, domain: "Gmail.com" }),
    ).rejects.toThrow("shared mail");
    const { organization } = await service.createOrganization(base);
    expect(organization.plan).toBe("free");
  });

  it("keeps roles within the reach of the one who gives them", async () => {
    await expect(
      setup().service.setMember(OrgRole.ADMIN, member(OrgRole.OWNER)),
    ).rejects.toThrow("cannot give");
    await expect(
      setup({ role: OrgRole.OWNER }).service.setMember(
        OrgRole.ADMIN,
        member(OrgRole.MEMBER),
      ),
    ).rejects.toThrow("cannot give");
    await expect(
      setup({ role: OrgRole.OWNER }).service.setMember(
        OrgRole.OWNER,
        member(OrgRole.MEMBER),
      ),
    ).rejects.toThrow("last owner");
  });

  it("adds only colleagues from the verified domain", async () => {
    const stranger = setup({ email: "x@other.example" });
    stranger.org.domainVerified = true;
    await expect(
      stranger.service.setMember(OrgRole.ADMIN, member(OrgRole.MEMBER)),
    ).rejects.toThrow("verified domain");
    const colleague = setup();
    colleague.org.domainVerified = true;
    await colleague.service.setMember(OrgRole.ADMIN, member(OrgRole.MEMBER));
    expect(colleague.saved).toHaveLength(1);
  });

  it("does not promise what is not done", async () => {
    const { service } = setup();
    await expect(service.setZdrPolicy(ORG, true)).rejects.toThrow(
      "not available yet",
    );
    const before = process.env.BYOK_LOCAL_MASTER_SECRET;
    delete process.env.BYOK_LOCAL_MASTER_SECRET;
    await expect(
      new ByokCryptoService().encrypt(ORG, "arn:aws:kms:x", "text"),
    ).rejects.toThrow("not configured");
    if (before !== undefined) process.env.BYOK_LOCAL_MASTER_SECRET = before;
  });
});

describe("organization input", () => {
  const wrong = (type: new () => object, value: object) =>
    validateSync(plainToInstance(type, value), {
      whitelist: true,
      forbidNonWhitelisted: true,
    }).length;
  it("refuses extra fields and unknown scopes", () => {
    const org = { name: "Acme", slug: "acme" };
    expect(wrong(CreateOrganizationDto, org)).toBe(0);
    expect(wrong(CreateOrganizationDto, { ...org, plan: "enterprise" })).toBe(
      1,
    );
    const key = { name: "CI", scopes: [OrgPermission.ORG_READ] };
    expect(wrong(CreateApiKeyDto, key)).toBe(0);
    expect(wrong(CreateApiKeyDto, { ...key, scopes: ["*"] })).toBe(1);
  });
  it("never shows the hash of a key", async () => {
    const service = new ApiKeysService({
      create: (row: object) => row,
      save: async (row: object) => row,
    } as never);
    const { apiKey } = await service.createKey({
      orgId: ORG,
      createdByUserId: 1,
      name: "CI",
      scopes: [],
    });
    expect(apiKey).toHaveProperty("keyHash");
    expect(publicApiKey(apiKey)).not.toHaveProperty("keyHash");
  });
});
