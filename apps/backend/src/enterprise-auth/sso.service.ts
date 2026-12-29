import {
  createHash,
  createPublicKey,
  randomBytes,
  type JsonWebKey,
} from "node:crypto";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { JwtService } from "@nestjs/jwt";
import { Repository } from "typeorm";
import {
  Organization,
  OrgMembership,
  OrgRole,
  SsoConnection,
  SsoProviderType,
} from "@genyxo/db";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";
import { open, seal } from "../billing/field-crypto";
import { publicSend } from "../chat/web/public-fetch";
import { frontendUrl } from "../common/frontend-url";
import { RedisCacheService } from "../common/redis-cache.service";
import { emailDomain } from "../organizations/organization-domains";
import { Role } from "../users/role.enum";
import { UsersService } from "../users/users.service";

type Algorithm = "RS256" | "RS384" | "RS512" | "PS256" | "ES256" | "ES384";
const ALGORITHMS: Record<Algorithm, "RSA" | "EC"> = {
  RS256: "RSA",
  RS384: "RSA",
  RS512: "RSA",
  PS256: "RSA",
  ES256: "EC",
  ES384: "EC",
};
const STATE_SECONDS = 600;

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  token_endpoint_auth_methods_supported?: string[];
}
interface SavedState {
  orgId: string;
  nonce: string;
  codeVerifier: string;
  browser: string;
}
interface IdToken {
  sub?: string;
  aud?: string | string[];
  azp?: string;
  nonce?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
}

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
export const ssoCallback = (slug: string) =>
  frontendUrl(`/api/enterprise/sso/oidc/${encodeURIComponent(slug)}/callback`)
    .href;

@Injectable()
export class EnterpriseSsoService {
  private readonly send = publicSend;

  constructor(
    @InjectRepository(Organization)
    private readonly orgRepo: Repository<Organization>,
    @InjectRepository(SsoConnection)
    private readonly ssoRepo: Repository<SsoConnection>,
    @InjectRepository(OrgMembership)
    private readonly membershipRepo: Repository<OrgMembership>,
    private readonly jwtService: JwtService,
    private readonly auditService: AuditService,
    private readonly cache: RedisCacheService,
    private readonly users: UsersService,
  ) {}

  private async json<T>(
    url: string,
    init: { method: string; headers: Record<string, string>; body: string } = {
      method: "GET",
      headers: { Accept: "application/json" },
      body: "",
    },
  ): Promise<T> {
    const answer = await this.send(url, init).catch(() => null);
    if (!answer?.ok)
      throw new UnauthorizedException("The company sign-in did not answer");
    try {
      return JSON.parse(answer.body) as T;
    } catch {
      throw new UnauthorizedException("The company sign-in did not answer");
    }
  }

  private async discover(issuer: string): Promise<Discovery> {
    const found = await this.json<Discovery>(
      `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`,
    );
    const addresses = [
      found?.authorization_endpoint,
      found?.token_endpoint,
      found?.jwks_uri,
    ];
    if (
      found?.issuer !== issuer ||
      !addresses.every(
        (item) => typeof item === "string" && item.startsWith("https://"),
      )
    )
      throw new BadRequestException("The issuer address is not correct");
    return found;
  }

  async configure(params: {
    orgId: string;
    actorId: number;
    issuer: string;
    clientId: string;
    clientSecret: string;
  }) {
    const { orgId, actorId, issuer, clientId } = params;
    const org = await this.orgRepo.findOne({ where: { id: orgId } });
    if (!org) throw new NotFoundException("Organization not found");
    if (!org.domainVerified || !org.domain)
      throw new BadRequestException("Verify the organization domain first");
    const found = await this.discover(issuer);
    const known = await this.ssoRepo.findOne({
      where: { orgId, provider: SsoProviderType.OIDC },
    });
    const saved = await this.ssoRepo.save(
      Object.assign(
        known ?? this.ssoRepo.create({ orgId, provider: SsoProviderType.OIDC }),
        {
          enabled: true,
          domain: org.domain,
          oidcIssuer: found.issuer,
          oidcClientId: clientId,
          oidcClientSecretEncrypted: seal(params.clientSecret, `sso:${orgId}`),
          oidcAuthorizationUrl: found.authorization_endpoint,
          oidcTokenUrl: found.token_endpoint,
        },
      ),
    );
    await this.auditService.record({
      orgId,
      actorId,
      action: AuditAction.SSO_CONFIGURED,
      resource: "sso_connection",
      resourceId: saved.id,
      newValues: { provider: saved.provider, domain: saved.domain },
    });
    return {
      id: saved.id,
      provider: saved.provider,
      domain: saved.domain,
      issuer: saved.oidcIssuer,
      clientId: saved.oidcClientId,
      callbackUrl: ssoCallback(org.slug),
    };
  }

  private async connection(slug: string) {
    const org = await this.orgRepo.findOne({ where: { slug } });
    const conn =
      org?.domainVerified && org.domain
        ? await this.ssoRepo.findOne({
            where: {
              orgId: org.id,
              provider: SsoProviderType.OIDC,
              enabled: true,
              domain: org.domain,
            },
          })
        : null;
    if (
      !org ||
      !conn?.oidcIssuer ||
      !conn.oidcClientId ||
      !conn.oidcClientSecretEncrypted
    )
      throw new NotFoundException("This company has no sign-in of its own");
    return {
      org,
      conn,
      issuer: conn.oidcIssuer,
      clientId: conn.oidcClientId,
      clientSecret: open<string>(
        conn.oidcClientSecretEncrypted,
        `sso:${org.id}`,
      ),
    };
  }

  async start(slug: string) {
    const { org, issuer, clientId } = await this.connection(slug);
    const found = await this.discover(issuer);
    const state = secret();
    const browser = secret();
    const nonce = secret();
    const codeVerifier = secret();
    const key = `oidc-state:${digest(state)}`;
    const saved: SavedState = {
      orgId: org.id,
      nonce,
      codeVerifier,
      browser: digest(browser),
    };
    await this.cache.set(key, saved, STATE_SECONDS);
    const url = new URL(found.authorization_endpoint);
    for (const [name, value] of Object.entries({
      response_type: "code",
      client_id: clientId,
      redirect_uri: ssoCallback(slug),
      scope: "openid email profile",
      state,
      nonce,
      code_challenge: createHash("sha256")
        .update(codeVerifier)
        .digest("base64url"),
      code_challenge_method: "S256",
    }))
      url.searchParams.set(name, value);
    return { redirectUrl: url.href, browser };
  }

  async finish(params: {
    slug: string;
    state: unknown;
    code: unknown;
    browser: string | null;
  }) {
    const { slug, state, code, browser } = params;
    if (typeof state !== "string" || typeof code !== "string" || !browser)
      throw new UnauthorizedException("The sign-in is out of date, try again");
    const saved = await this.cache.take<SavedState>(
      `oidc-state:${digest(state)}`,
    );
    const { org, conn, issuer, clientId, clientSecret } =
      await this.connection(slug);
    if (saved?.orgId !== org.id || saved.browser !== digest(browser))
      throw new UnauthorizedException("The sign-in is out of date, try again");

    const found = await this.discover(issuer);
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: ssoCallback(slug),
      code_verifier: saved.codeVerifier,
      client_id: clientId,
    });
    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    };
    if (
      found.token_endpoint_auth_methods_supported?.includes(
        "client_secret_post",
      )
    )
      form.set("client_secret", clientSecret);
    else
      headers.Authorization = `Basic ${Buffer.from(
        `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`,
      ).toString("base64")}`;
    const tokens = await this.json<{ id_token?: string }>(
      found.token_endpoint,
      { method: "POST", headers, body: form.toString() },
    );
    const claims = await this.verify(tokens.id_token, found, {
      clientId,
      nonce: saved.nonce,
    });

    const email = claims.email?.trim().toLowerCase() ?? "";
    if (
      !email.includes("@") ||
      emailDomain(email) !== org.domain ||
      claims.email_verified === false ||
      claims.email_verified === "false"
    )
      throw new ForbiddenException(
        "This address does not belong to the company domain",
      );
    const user = await this.person(email, claims.name);
    const membership = await this.member(org.id, user.id);
    await this.auditService.record({
      orgId: org.id,
      actorId: user.id,
      userId: user.id,
      action: AuditAction.SSO_LOGIN,
      resource: "sso_connection",
      resourceId: conn.id,
      metadata: { provider: SsoProviderType.OIDC, role: membership.role },
    });
    return user;
  }

  private async verify(
    token: unknown,
    found: Discovery,
    expected: { clientId: string; nonce: string },
  ): Promise<IdToken> {
    const refuse = () =>
      new UnauthorizedException("The company sign-in could not be confirmed");
    if (typeof token !== "string") throw refuse();
    const header = this.jwtService.decode<{
      header?: { alg?: string; kid?: string };
    } | null>(token, { complete: true })?.header;
    const alg = header?.alg as Algorithm;
    if (!Object.hasOwn(ALGORITHMS, String(alg))) throw refuse();
    const { keys } = await this.json<{
      keys?: (JsonWebKey & { kid?: string; use?: string })[];
    }>(found.jwks_uri);
    const fitting = (Array.isArray(keys) ? keys : []).filter(
      (key) =>
        key.kty === ALGORITHMS[alg] &&
        (key.use === undefined || key.use === "sig") &&
        (header?.kid === undefined || key.kid === header.kid),
    );
    if (fitting.length !== 1) throw refuse();
    try {
      const claims = await this.jwtService.verifyAsync<IdToken>(token, {
        secret: createPublicKey({ key: fitting[0], format: "jwk" })
          .export({ type: "spki", format: "pem" })
          .toString(),
        algorithms: [alg],
        issuer: found.issuer,
        audience: expected.clientId,
        nonce: expected.nonce,
        maxAge: "15m",
        clockTolerance: 60,
      });
      if (
        !claims.sub ||
        (Array.isArray(claims.aud) &&
          claims.aud.length > 1 &&
          claims.azp !== expected.clientId)
      )
        throw refuse();
      return claims;
    } catch {
      throw refuse();
    }
  }

  private async person(email: string, name?: string) {
    const known = await this.users.findOneByEmail(email);
    if (!known)
      return this.users.create({
        email,
        name: String(name || email.split("@")[0]).slice(0, 100),
        isEmailVerified: true,
      });
    if (known.role === Role.ADMIN)
      throw new ForbiddenException("An administrator signs in directly");
    if (
      !known.isEmailVerified &&
      !(await this.users.claimUnverified(known.id, {
        password: null as unknown as undefined,
        isEmailVerified: true,
        verificationToken: null,
        verificationExpires: null,
        resetPasswordToken: null,
        resetPasswordExpires: null,
      }))
    )
      throw new ServiceUnavailableException("Try to sign in again");
    return known;
  }

  private async member(orgId: string, userId: number) {
    const known = await this.membershipRepo.findOne({
      where: { orgId, userId },
    });
    if (known && !known.active)
      throw new ForbiddenException("Your access to the company is turned off");
    return (
      known ??
      this.membershipRepo.save(
        this.membershipRepo.create({
          orgId,
          userId,
          role: OrgRole.MEMBER,
          active: true,
        }),
      )
    );
  }
}
