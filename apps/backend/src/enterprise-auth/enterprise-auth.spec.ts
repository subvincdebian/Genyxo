import { generateKeyPairSync, type KeyObject } from "node:crypto";
import { JwtService } from "@nestjs/jwt";
import { OrgRole, SsoProviderType } from "@genyxo/db";
import { seal } from "../billing/field-crypto";
import { Role } from "../users/role.enum";
import { EnterpriseSignInGuard } from "./enterprise-sign-in.guard";
import { ScimService, scimBoolean } from "./scim.service";
import { EnterpriseSsoService } from "./sso.service";

const ORG = "11111111-1111-4111-8111-111111111111";
const ISSUER = "https://login.acme.example";
const CLIENT = "genyxo-client";
const pair = () => generateKeyPairSync("rsa", { modulusLength: 2048 });

describe("company sign-in", () => {
  const before = process.env.JWT_SECRET;
  beforeAll(() => (process.env.JWT_SECRET = "company-sign-in-test-secret"));
  afterAll(() => {
    if (before === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = before;
  });

  const setup = (person?: Record<string, unknown>) => {
    const { privateKey, publicKey } = pair();
    const store = new Map<string, unknown>();
    const members: Record<string, unknown>[] = [];
    const created: Record<string, unknown>[] = [];
    const org = {
      id: ORG,
      slug: "acme",
      domain: "acme.example",
      domainVerified: true,
    };
    const answer = { idToken: "" };
    const calls: { url: string; body: string }[] = [];
    const service = new EnterpriseSsoService(
      { findOne: async () => org } as never,
      {
        findOne: async () => ({
          id: "sso-1",
          orgId: ORG,
          provider: SsoProviderType.OIDC,
          enabled: true,
          domain: org.domain,
          oidcIssuer: ISSUER,
          oidcClientId: CLIENT,
          oidcClientSecretEncrypted: seal("client-secret", `sso:${ORG}`),
        }),
      } as never,
      {
        findOne: async () => members[0] ?? null,
        create: (row: object) => row,
        save: async (row: Record<string, unknown>) => {
          members.push(row);
          return row;
        },
      } as never,
      new JwtService({ secret: "the-site-secret" }),
      { record: jest.fn() } as never,
      {
        set: async (key: string, value: unknown) => void store.set(key, value),
        take: async (key: string) => {
          const value = store.get(key) ?? null;
          store.delete(key);
          return value;
        },
      } as never,
      {
        findOneByEmail: async () => person ?? null,
        claimUnverified: async () => true,
        create: async (row: Record<string, unknown>) => {
          created.push(row);
          return { id: 9, ...row };
        },
      } as never,
    );
    Object.assign(service, {
      send: async (url: string, init: { body: string }) => {
        calls.push({ url, body: init.body });
        const body = url.endsWith("openid-configuration")
          ? {
              issuer: ISSUER,
              authorization_endpoint: `${ISSUER}/authorize`,
              token_endpoint: `${ISSUER}/token`,
              jwks_uri: `${ISSUER}/keys`,
            }
          : url.endsWith("/keys")
            ? {
                keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1" }],
              }
            : { id_token: answer.idToken };
        return { ok: true, status: 200, body: JSON.stringify(body) };
      },
    });
    const begin = async () => {
      const { redirectUrl, browser } = await service.start("acme");
      const url = new URL(redirectUrl);
      return {
        browser,
        state: url.searchParams.get("state"),
        nonce: url.searchParams.get("nonce"),
      };
    };
    const token = (claims: object, key: KeyObject = privateKey) =>
      new JwtService({}).sign(claims, {
        privateKey: key.export({ type: "pkcs8", format: "pem" }).toString(),
        algorithm: "RS256",
        keyid: "k1",
        expiresIn: 300,
      });
    const claims = (nonce: string | null, more: object = {}) => ({
      sub: "u-1",
      iss: ISSUER,
      aud: CLIENT,
      email: "Bob@acme.example",
      nonce,
      ...more,
    });
    const finish = (state: string | null, browser: string) =>
      service.finish({ slug: "acme", state, code: "code", browser });
    return {
      service,
      org,
      answer,
      calls,
      members,
      created,
      begin,
      token,
      claims,
      finish,
    };
  };

  it("lets in a colleague whose identity token is confirmed", async () => {
    const it = setup();
    const { state, nonce, browser } = await it.begin();
    it.answer.idToken = it.token(it.claims(nonce));
    const user = await it.finish(state, browser);
    expect(user).toMatchObject({ id: 9, email: "bob@acme.example" });
    expect(it.created[0]).toMatchObject({ isEmailVerified: true });
    expect(it.members[0]).toMatchObject({ role: OrgRole.MEMBER, userId: 9 });
    expect(it.calls.find(({ url }) => url.endsWith("/token"))?.body).toContain(
      "code_verifier=",
    );
    await expect(it.finish(state, browser)).rejects.toThrow("out of date");
  });

  it("refuses a forged, foreign or replayed identity", async () => {
    const it = setup();
    const attempt = async (
      build: (nonce: string | null) => string,
      other?: string,
    ) => {
      const { state, nonce, browser } = await it.begin();
      it.answer.idToken = build(nonce);
      return it.finish(state, other ?? browser);
    };
    await expect(
      attempt((nonce) => it.token(it.claims(nonce), pair().privateKey)),
    ).rejects.toThrow("could not be confirmed");
    await expect(
      attempt((nonce) =>
        new JwtService({}).sign(it.claims(nonce), {
          secret: "the-site-secret",
          keyid: "k1",
          expiresIn: 300,
        }),
      ),
    ).rejects.toThrow("could not be confirmed");
    await expect(
      attempt(() => it.token(it.claims("another-nonce"))),
    ).rejects.toThrow("could not be confirmed");
    await expect(
      attempt((nonce) => it.token(it.claims(nonce, { aud: "other" }))),
    ).rejects.toThrow("could not be confirmed");
    await expect(
      attempt((nonce) => it.token(it.claims(nonce, { iss: "https://evil" }))),
    ).rejects.toThrow("could not be confirmed");
    await expect(
      attempt((nonce) =>
        it.token(it.claims(nonce, { email: "bob@other.example" })),
      ),
    ).rejects.toThrow("company domain");
    await expect(
      attempt((nonce) => it.token(it.claims(nonce, { email_verified: false }))),
    ).rejects.toThrow("company domain");
    await expect(
      attempt((nonce) => it.token(it.claims(nonce)), "another-browser"),
    ).rejects.toThrow("out of date");
    expect(it.created).toHaveLength(0);
  });

  it("never signs in an administrator or a switched-off colleague", async () => {
    const admin = setup({ id: 1, role: Role.ADMIN, isEmailVerified: true });
    let start = await admin.begin();
    admin.answer.idToken = admin.token(admin.claims(start.nonce));
    await expect(admin.finish(start.state, start.browser)).rejects.toThrow(
      "administrator",
    );
    const off = setup({ id: 2, role: Role.USER, isEmailVerified: true });
    off.members.push({ active: false });
    start = await off.begin();
    off.answer.idToken = off.token(off.claims(start.nonce));
    await expect(off.finish(start.state, start.browser)).rejects.toThrow(
      "turned off",
    );
  });

  it("works only for a verified domain", async () => {
    const it = setup();
    it.org.domainVerified = false;
    await expect(it.service.start("acme")).rejects.toThrow("no sign-in");
  });

  it("is hidden until it is switched on", () => {
    const guard = (value?: string) =>
      new EnterpriseSignInGuard({ get: () => value } as never);
    expect(() => guard().canActivate({} as never)).toThrow();
    expect(() => guard("1").canActivate({} as never)).toThrow();
    expect(guard("true").canActivate({} as never)).toBe(true);
  });
});

describe("company directory", () => {
  const setup = (role?: OrgRole) => {
    const tokens: Record<string, unknown>[] = [];
    const row = role && {
      id: "m-1",
      orgId: ORG,
      userId: 5,
      role,
      active: true,
    };
    const ended: number[] = [];
    const saved: Record<string, unknown>[] = [];
    const scim = new ScimService(
      {
        create: (item: object) => ({ id: "t-1", ...item }),
        save: async (item: Record<string, unknown>) => {
          tokens.push(item);
          return item;
        },
        update: async (where: { id?: string }, next: object) => {
          if (typeof where === "object") Object.assign(tokens[0], next);
          return { affected: 1 };
        },
        findOne: async ({ where }: { where: { tokenHash: string } }) =>
          tokens.find(
            (item) => item.active && item.tokenHash === where.tokenHash,
          ) ?? null,
      } as never,
      {
        findOne: async () => row ?? null,
        create: (item: object) => ({ id: "m-1", ...item }),
        save: async (item: Record<string, unknown>) => {
          saved.push(item);
          return item;
        },
        update: async () => ({ affected: 1 }),
        manager: { find: async () => [{ id: 5, email: "c@acme.example" }] },
      } as never,
      {
        findOne: async () => ({ domain: "acme.example", domainVerified: true }),
      } as never,
      { record: jest.fn() } as never,
      {
        findOneByEmail: async () => ({ id: 5 }),
        endAllSessions: async (id: number) => void ended.push(id),
      } as never,
    );
    return { scim, saved, ended };
  };

  it("reads the text False as a no", () => {
    expect(["False", "true", false, "x"].map(scimBoolean)).toEqual([
      false,
      true,
      false,
      undefined,
    ]);
  });

  it("shows a token once and stops it when revoked", async () => {
    const { scim } = setup();
    const { token, rawToken } = await scim.createToken(ORG, "Okta");
    expect(token).not.toHaveProperty("tokenHash");
    expect(await scim.authenticateBearer(`Bearer ${rawToken}`)).toBe(ORG);
    await scim.revokeToken(ORG, "t-1");
    await expect(scim.authenticateBearer(`Bearer ${rawToken}`)).rejects.toThrow(
      "revoked",
    );
  });

  it("adds only addresses of the company and never an owner", async () => {
    const { scim, saved } = setup();
    await expect(
      scim.provisionUser(ORG, { userName: "x@gmail.com" }),
    ).rejects.toThrow("company domain");
    await scim.provisionUser(ORG, {
      userName: "C@acme.example",
      roles: [{ value: "owner" }],
    });
    expect(saved[0]).toMatchObject({ role: OrgRole.MEMBER, active: true });
  });

  it("signs a switched-off colleague out everywhere", async () => {
    const { scim, ended } = setup(OrgRole.MEMBER);
    const off = await scim.patchUser(ORG, "m-1", {
      Operations: [{ op: "Replace", path: "active", value: "False" }],
    });
    expect(off).toMatchObject({ active: false, userName: "c@acme.example" });
    expect(ended).toEqual([5]);
    await expect(
      setup(OrgRole.OWNER).scim.patchUser(ORG, "m-1", { active: false }),
    ).rejects.toThrow("owner");
  });
});
