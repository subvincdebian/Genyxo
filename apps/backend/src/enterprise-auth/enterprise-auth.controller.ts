import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Headers,
  Query,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { SsoProviderType } from "@genyxo/db";
import { EnterpriseSsoService } from "./sso.service";
import { ScimService } from "./scim.service";
import type { ScimUserPayload } from "./scim.service";
import { UsersService } from "../users/users.service";
import {
  OrgAccessGuard,
  OrgPermission,
  RequireOrgPermissions,
} from "../organizations/rbac-abac.policy";

@Controller()
export class EnterpriseAuthController {
  constructor(
    private readonly ssoService: EnterpriseSsoService,
    private readonly scimService: ScimService,
    private readonly usersService: UsersService,
  ) {}

  private async resolveOrCreateUserId(email: string): Promise<number> {
    const existing = await this.usersService.findOneByEmail(email);
    if (existing) return existing.id;
    const created = await this.usersService.create({
      email,
      name: email.split("@")[0],
    });
    return created.id;
  }

  // --- SSO Admin Configuration ---
  @Post("organizations/:orgId/sso/connections")
  @UseGuards(AuthGuard("jwt"), OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.SSO_MANAGE)
  async configureSso(
    @Param("orgId") orgId: string,
    @Body()
    body: {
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
    },
  ) {
    return this.ssoService.configureConnection({ orgId, ...body });
  }

  // --- SAML 2.0 SP Endpoints ---
  @Get("enterprise/sso/saml/:orgSlug/login")
  async samlLogin(
    @Param("orgSlug") orgSlug: string,
    @Query("acsUrl") acsUrl?: string,
  ) {
    return this.ssoService.initiateSamlLogin(
      orgSlug,
      acsUrl ?? `https://api.genyxo.com/enterprise/sso/saml/${orgSlug}/acs`,
    );
  }

  @Post("enterprise/sso/saml/:orgSlug/acs")
  async samlAcs(
    @Param("orgSlug") orgSlug: string,
    @Body() body: { SAMLResponse: string },
  ) {
    return this.ssoService.handleSamlAcs(orgSlug, body.SAMLResponse, (email) =>
      this.resolveOrCreateUserId(email),
    );
  }

  // --- OIDC SP Endpoints ---
  @Get("enterprise/sso/oidc/:orgSlug/login")
  async oidcLogin(
    @Param("orgSlug") orgSlug: string,
    @Query("redirectUri") redirectUri?: string,
  ) {
    return this.ssoService.initiateOidcLogin(
      orgSlug,
      redirectUri ??
        `https://api.genyxo.com/enterprise/sso/oidc/${orgSlug}/callback`,
    );
  }

  @Post("enterprise/sso/oidc/:orgSlug/callback")
  async oidcCallback(
    @Param("orgSlug") orgSlug: string,
    @Body()
    body: {
      state: string;
      claims: { email: string; nonce?: string; iss?: string };
    },
  ) {
    return this.ssoService.handleOidcCallback({
      orgSlug,
      state: body.state,
      claims: body.claims,
      resolveUserIdByEmail: (email) => this.resolveOrCreateUserId(email),
    });
  }

  // --- SCIM 2.0 Token Admin ---
  @Post("organizations/:orgId/scim/tokens")
  @UseGuards(AuthGuard("jwt"), OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.SCIM_MANAGE)
  async createScimToken(
    @Param("orgId") orgId: string,
    @Body() body: { name: string },
  ) {
    return this.scimService.createToken(orgId, body.name);
  }

  // --- SCIM 2.0 Provisioning Endpoints (Okta / Entra ID) ---
  @Get("scim/v2/Users")
  async scimListUsers(@Headers("authorization") auth?: string) {
    const orgId = await this.scimService.authenticateBearer(auth);
    return this.scimService.listUsers(orgId);
  }

  @Post("scim/v2/Users")
  async scimCreateUser(
    @Headers("authorization") auth: string | undefined,
    @Body() body: ScimUserPayload,
  ) {
    const orgId = await this.scimService.authenticateBearer(auth);
    return this.scimService.provisionUser(orgId, body, (email) =>
      this.resolveOrCreateUserId(email),
    );
  }

  @Patch("scim/v2/Users/:id")
  async scimPatchUser(
    @Headers("authorization") auth: string | undefined,
    @Param("id") id: string,
    @Body()
    body: {
      active?: boolean;
      Operations?: Array<{ op: string; path?: string; value?: any }>;
    },
  ) {
    const orgId = await this.scimService.authenticateBearer(auth);
    let active = body.active;
    if (active === undefined && Array.isArray(body.Operations)) {
      const activeOp = body.Operations.find(
        (o) =>
          o.path === "active" ||
          (typeof o.value === "object" && o.value && "active" in o.value),
      );
      if (activeOp) {
        active =
          typeof activeOp.value === "boolean"
            ? activeOp.value
            : Boolean(activeOp.value?.active);
      }
    }
    return this.scimService.updateUserActiveStatus(orgId, id, active !== false);
  }
}
