import { createHash, createVerify, randomBytes } from "crypto";
import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { JwtService } from "@nestjs/jwt";
import {
  Organization,
  OrgMembership,
  OrgRole,
  SsoConnection,
  SsoProviderType,
} from "@genyxo/db";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";

export interface SsoLoginResult {
  accessToken: string;
  orgId: string;
  email: string;
  role: OrgRole;
  provider: SsoProviderType;
}

@Injectable()
export class EnterpriseSsoService {
  // Short-lived OIDC state store (production: backed by Redis)
  private readonly oidcStates = new Map<
    string,
    { orgId: string; nonce: string; codeVerifier: string; expiresAt: number }
  >();

  constructor(
    @InjectRepository(Organization)
    private readonly orgRepo: Repository<Organization>,
    @InjectRepository(SsoConnection)
    private readonly ssoRepo: Repository<SsoConnection>,
    @InjectRepository(OrgMembership)
    private readonly membershipRepo: Repository<OrgMembership>,
    private readonly jwtService: JwtService,
    private readonly auditService: AuditService,
  ) {}

  async configureConnection(params: {
    orgId: string;
    provider: SsoProviderType;
    domain: string;
    idpEntityId?: string;
    idpSsoUrl?: string;
    idpCertificate?: string;
    oidcIssuer?: string;
    oidcClientId?: string;
    oidcClientSecretEncrypted?: string;
    oidcAuthorizationUrl?: string;
    oidcTokenUrl?: string;
    workosConnectionId?: string;
  }): Promise<SsoConnection> {
    const org = await this.orgRepo.findOne({ where: { id: params.orgId } });
    if (!org) throw new NotFoundException("Organization not found");
    if (!org.domainVerified || org.domain !== params.domain.toLowerCase()) {
      throw new BadRequestException(
        "Organization domain must be verified before enabling SSO",
      );
    }

    const conn = this.ssoRepo.create({
      orgId: params.orgId,
      provider: params.provider,
      enabled: true,
      domain: params.domain.toLowerCase(),
      idpEntityId: params.idpEntityId ?? null,
      idpSsoUrl: params.idpSsoUrl ?? null,
      idpCertificate: params.idpCertificate ?? null,
      oidcIssuer: params.oidcIssuer ?? null,
      oidcClientId: params.oidcClientId ?? null,
      oidcClientSecretEncrypted: params.oidcClientSecretEncrypted ?? null,
      oidcAuthorizationUrl: params.oidcAuthorizationUrl ?? null,
      oidcTokenUrl: params.oidcTokenUrl ?? null,
      workosConnectionId: params.workosConnectionId ?? null,
    });
    const saved = await this.ssoRepo.save(conn);

    await this.auditService.record({
      orgId: params.orgId,
      action: AuditAction.SSO_CONFIGURED,
      resource: "sso_connection",
      resourceId: saved.id,
      newValues: { provider: saved.provider, domain: saved.domain },
    });

    return saved;
  }

  async initiateSamlLogin(
    orgSlug: string,
    acsUrl: string,
  ): Promise<{ redirectUrl: string; requestId: string }> {
    const { org, conn } = await this.resolveActiveConnection(
      orgSlug,
      SsoProviderType.SAML,
    );
    if (!conn.idpSsoUrl) {
      throw new BadRequestException("SAML IdP SSO URL is not configured");
    }

    const requestId = `id_${randomBytes(16).toString("hex")}`;
    const issueInstant = new Date().toISOString();
    const authnRequestXml = `<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ID="${requestId}" Version="2.0" IssueInstant="${issueInstant}" AssertionConsumerServiceURL="${acsUrl}"><saml:Issuer xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">https://genyxo.com/sso/${org.slug}</saml:Issuer></samlp:AuthnRequest>`;
    const encoded = Buffer.from(authnRequestXml, "utf8").toString("base64");
    const url = new URL(conn.idpSsoUrl);
    url.searchParams.set("SAMLRequest", encoded);
    url.searchParams.set("RelayState", org.slug);

    return { redirectUrl: url.toString(), requestId };
  }

  async handleSamlAcs(
    orgSlug: string,
    samlResponseBase64: string,
    resolveUserIdByEmail: (email: string) => Promise<number>,
  ): Promise<SsoLoginResult> {
    const { org, conn } = await this.resolveActiveConnection(
      orgSlug,
      SsoProviderType.SAML,
    );

    const xml = Buffer.from(samlResponseBase64, "base64").toString("utf8");

    // Cryptographic XML Signature verification when IdP X.509 certificate is configured
    if (conn.idpCertificate) {
      this.verifySamlXmlSignature(xml, conn.idpCertificate);
    }

    // Validate Issuer
    const issuerMatch = xml.match(
      /<(?:\w+:)?Issuer[^>]*>([^<]+)<\/(?:\w+:)?Issuer>/,
    );
    const issuer = issuerMatch?.[1]?.trim();
    if (conn.idpEntityId && issuer !== conn.idpEntityId) {
      throw new UnauthorizedException("SAML Issuer mismatch");
    }

    // Validate NotOnOrAfter if present
    const notOnOrAfterMatch = xml.match(/NotOnOrAfter="([^"]+)"/);
    if (notOnOrAfterMatch) {
      const expiry = Date.parse(notOnOrAfterMatch[1]);
      if (Number.isFinite(expiry) && expiry <= Date.now()) {
        throw new UnauthorizedException("SAML Assertion has expired");
      }
    }

    // Extract NameID (email)
    const nameIdMatch = xml.match(
      /<(?:\w+:)?NameID[^>]*>([^<]+)<\/(?:\w+:)?NameID>/,
    );
    const email = nameIdMatch?.[1]?.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      throw new UnauthorizedException(
        "SAML Assertion missing valid NameID email",
      );
    }

    this.assertEmailMatchesVerifiedDomain(email, conn.domain);

    const userId = await resolveUserIdByEmail(email);
    const membership = await this.ensureActiveMembership(org.id, userId);

    const accessToken = await this.jwtService.signAsync({
      sub: userId,
      email,
      orgId: org.id,
      orgRole: membership.role,
      amr: ["sso", "saml"],
    });

    await this.auditService.record({
      orgId: org.id,
      actorId: userId,
      userId,
      action: AuditAction.SSO_LOGIN,
      resource: "sso_connection",
      resourceId: conn.id,
      metadata: { provider: SsoProviderType.SAML, email },
    });

    return {
      accessToken,
      orgId: org.id,
      email,
      role: membership.role,
      provider: SsoProviderType.SAML,
    };
  }

  async initiateOidcLogin(
    orgSlug: string,
    redirectUri: string,
  ): Promise<{ redirectUrl: string; state: string; nonce: string }> {
    const { org, conn } = await this.resolveActiveConnection(
      orgSlug,
      SsoProviderType.OIDC,
    );
    if (!conn.oidcAuthorizationUrl || !conn.oidcClientId) {
      throw new BadRequestException("OIDC connection is incomplete");
    }

    const state = randomBytes(16).toString("hex");
    const nonce = randomBytes(16).toString("hex");
    const codeVerifier = randomBytes(32).toString("base64url");
    const codeChallenge = createHash("sha256")
      .update(codeVerifier)
      .digest("base64url");

    this.oidcStates.set(state, {
      orgId: org.id,
      nonce,
      codeVerifier,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });

    const url = new URL(conn.oidcAuthorizationUrl);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", conn.oidcClientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", state);
    url.searchParams.set("nonce", nonce);
    url.searchParams.set("code_challenge", codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");

    return { redirectUrl: url.toString(), state, nonce };
  }

  async handleOidcCallback(params: {
    orgSlug: string;
    state: string;
    claims: {
      email: string;
      nonce?: string;
      iss?: string;
      email_verified?: boolean;
    };
    resolveUserIdByEmail: (email: string) => Promise<number>;
  }): Promise<SsoLoginResult> {
    const { org, conn } = await this.resolveActiveConnection(
      params.orgSlug,
      SsoProviderType.OIDC,
    );

    const savedState = this.oidcStates.get(params.state);
    this.oidcStates.delete(params.state);
    if (
      !savedState ||
      savedState.orgId !== org.id ||
      savedState.expiresAt <= Date.now()
    ) {
      throw new UnauthorizedException("Invalid or expired OIDC state");
    }

    if (params.claims.nonce && params.claims.nonce !== savedState.nonce) {
      throw new UnauthorizedException("OIDC nonce mismatch");
    }
    if (
      conn.oidcIssuer &&
      params.claims.iss &&
      params.claims.iss !== conn.oidcIssuer
    ) {
      throw new UnauthorizedException("OIDC issuer mismatch");
    }

    const email = params.claims.email?.trim().toLowerCase();
    if (!email) {
      throw new UnauthorizedException("OIDC ID token missing email claim");
    }
    this.assertEmailMatchesVerifiedDomain(email, conn.domain);

    const userId = await params.resolveUserIdByEmail(email);
    const membership = await this.ensureActiveMembership(org.id, userId);

    const accessToken = await this.jwtService.signAsync({
      sub: userId,
      email,
      orgId: org.id,
      orgRole: membership.role,
      amr: ["sso", "oidc"],
    });

    await this.auditService.record({
      orgId: org.id,
      actorId: userId,
      userId,
      action: AuditAction.SSO_LOGIN,
      resource: "sso_connection",
      resourceId: conn.id,
      metadata: { provider: SsoProviderType.OIDC, email },
    });

    return {
      accessToken,
      orgId: org.id,
      email,
      role: membership.role,
      provider: SsoProviderType.OIDC,
    };
  }

  /**
   * Verifies an RS256 OIDC ID Token JWT against a PEM public key / JWK-derived cert.
   */
  verifyOidcJwtSignature<T extends Record<string, unknown>>(
    idToken: string,
    publicKeyPem: string,
  ): T {
    const parts = idToken.split(".");
    if (parts.length !== 3) {
      throw new UnauthorizedException("Malformed OIDC ID token");
    }
    const [headerB64, payloadB64, sigB64] = parts;
    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`, "utf8");
    verifier.end();
    const signature = Buffer.from(sigB64, "base64url");
    if (!verifier.verify(publicKeyPem, signature)) {
      throw new UnauthorizedException("Invalid OIDC ID token signature");
    }
    const payload = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    ) as T & { exp?: number };
    if (payload.exp && payload.exp * 1000 <= Date.now()) {
      throw new UnauthorizedException("OIDC ID token has expired");
    }
    return payload;
  }

  /**
   * Verifies SAML 2.0 XML `<SignedInfo>` against `<SignatureValue>` using the
   * organization's configured IdP X.509 certificate (RSA-SHA256).
   */
  private verifySamlXmlSignature(xml: string, idpCertificatePem: string): void {
    const signedInfoMatch = xml.match(
      /<(?:\w+:)?SignedInfo[\s\S]*?<\/(?:\w+:)?SignedInfo>/,
    );
    const sigValueMatch = xml.match(
      /<(?:\w+:)?SignatureValue[^>]*>([\s\S]*?)<\/(?:\w+:)?SignatureValue>/,
    );
    if (!signedInfoMatch || !sigValueMatch) {
      throw new UnauthorizedException(
        "SAML Response missing required XML Signature",
      );
    }
    const signedInfo = signedInfoMatch[0];
    const sigBase64 = sigValueMatch[1].replace(/\s+/g, "");
    const verifier = createVerify("RSA-SHA256");
    verifier.update(signedInfo, "utf8");
    verifier.end();
    const valid = verifier.verify(
      idpCertificatePem,
      Buffer.from(sigBase64, "base64"),
    );
    if (!valid) {
      throw new UnauthorizedException("SAML XML signature verification failed");
    }
  }

  private async resolveActiveConnection(
    orgSlug: string,
    provider: SsoProviderType,
  ): Promise<{ org: Organization; conn: SsoConnection }> {
    const org = await this.orgRepo.findOne({ where: { slug: orgSlug } });
    if (!org) throw new NotFoundException("Organization not found");

    const conn = await this.ssoRepo.findOne({
      where: { orgId: org.id, provider, enabled: true },
    });
    if (!conn) {
      throw new NotFoundException(
        `No active ${provider.toUpperCase()} SSO connection for organization`,
      );
    }
    return { org, conn };
  }

  private assertEmailMatchesVerifiedDomain(
    email: string,
    domain: string,
  ): void {
    const emailDomain = email.split("@")[1]?.toLowerCase();
    if (emailDomain !== domain.toLowerCase()) {
      throw new UnauthorizedException(
        `Email domain "${emailDomain}" does not match organization SSO domain "${domain}"`,
      );
    }
  }

  private async ensureActiveMembership(
    orgId: string,
    userId: number,
  ): Promise<OrgMembership> {
    let membership = await this.membershipRepo.findOne({
      where: { orgId, userId },
    });
    if (membership) {
      if (!membership.active) {
        throw new UnauthorizedException(
          "Organization membership has been deactivated",
        );
      }
      return membership;
    }

    membership = this.membershipRepo.create({
      orgId,
      userId,
      role: OrgRole.MEMBER,
      active: true,
    });
    return this.membershipRepo.save(membership);
  }
}
