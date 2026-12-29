import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Throttle } from "@nestjs/throttler";
import type { FastifyReply, FastifyRequest } from "fastify";
import { AuthService } from "../auth/auth.service";
import { exchangeCookie } from "../auth/guards/oauth.guard";
import { readCookie } from "../auth/session-cookie";
import { frontendUrl } from "../common/frontend-url";
import {
  OrgAccessGuard,
  OrgPermission,
  RequireOrgPermissions,
} from "../organizations/rbac-abac.policy";
import {
  ConfigureOidcDto,
  ScimPageDto,
  ScimPatchDto,
  ScimTokenDto,
  ScimUserDto,
} from "./enterprise-auth.dto";
import { EnterpriseSignInGuard } from "./enterprise-sign-in.guard";
import { ScimService } from "./scim.service";
import { EnterpriseSsoService } from "./sso.service";

const COOKIE = "gx_sso";
const browserCookie = (value: string, seconds: number) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${process.env.NODE_ENV === "production" || process.env.VERCEL ? "; Secure" : ""}`;

type OrgRequest = { user: { id: number } };

@Controller()
@UseGuards(EnterpriseSignInGuard)
export class EnterpriseAuthController {
  constructor(
    private readonly sso: EnterpriseSsoService,
    private readonly scim: ScimService,
    private readonly auth: AuthService,
  ) {}

  @Post("organizations/:orgId/sso/connections")
  @UseGuards(AuthGuard("jwt"), OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.SSO_MANAGE)
  configureSso(
    @Req() req: OrgRequest,
    @Param("orgId") orgId: string,
    @Body() body: ConfigureOidcDto,
  ) {
    return this.sso.configure({ ...body, orgId, actorId: req.user.id });
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get("enterprise/sso/oidc/:orgSlug/login")
  async oidcLogin(
    @Param("orgSlug") orgSlug: string,
    @Res() reply: FastifyReply,
  ) {
    const { redirectUrl, browser } = await this.sso.start(orgSlug);
    reply.header("Cache-Control", "no-store");
    reply.header("Set-Cookie", browserCookie(browser, 600));
    return reply.redirect(redirectUrl, HttpStatus.FOUND);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get("enterprise/sso/oidc/:orgSlug/callback")
  async oidcCallback(
    @Param("orgSlug") slug: string,
    @Query() query: Record<string, unknown>,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ) {
    const user = await this.sso.finish({
      slug,
      state: query.state,
      code: query.code,
      browser: readCookie(req.headers.cookie, COOKIE),
    });
    const { code, browser } = await this.auth.issueOAuthExchangeCode(
      await this.auth.login(user, req),
    );
    const target = frontendUrl("/sign-in");
    target.searchParams.set("code", code);
    reply.header("Cache-Control", "no-store");
    reply.header("Set-Cookie", [browserCookie("", 0), exchangeCookie(browser)]);
    return reply.redirect(target.href, HttpStatus.FOUND);
  }

  @Post("organizations/:orgId/scim/tokens")
  @UseGuards(AuthGuard("jwt"), OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.SCIM_MANAGE)
  createScimToken(@Param("orgId") orgId: string, @Body() body: ScimTokenDto) {
    return this.scim.createToken(orgId, body.name);
  }

  @Get("organizations/:orgId/scim/tokens")
  @UseGuards(AuthGuard("jwt"), OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.SCIM_MANAGE)
  scimTokens(@Param("orgId") orgId: string) {
    return this.scim.listTokens(orgId);
  }

  @Delete("organizations/:orgId/scim/tokens/:tokenId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AuthGuard("jwt"), OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.SCIM_MANAGE)
  async revokeScimToken(
    @Param("orgId") orgId: string,
    @Param("tokenId") tokenId: string,
  ) {
    if (!(await this.scim.revokeToken(orgId, tokenId)))
      throw new NotFoundException("SCIM token not found");
  }

  @Get("scim/v2/Users")
  async scimListUsers(
    @Headers("authorization") auth: string | undefined,
    @Query() page: ScimPageDto,
  ) {
    return this.scim.listUsers(await this.scim.authenticateBearer(auth), page);
  }

  @Post("scim/v2/Users")
  async scimCreateUser(
    @Headers("authorization") auth: string | undefined,
    @Body() body: ScimUserDto,
  ) {
    return this.scim.provisionUser(
      await this.scim.authenticateBearer(auth),
      body,
    );
  }

  @Patch("scim/v2/Users/:id")
  async scimPatchUser(
    @Headers("authorization") auth: string | undefined,
    @Param("id") id: string,
    @Body() body: ScimPatchDto,
  ) {
    return this.scim.patchUser(
      await this.scim.authenticateBearer(auth),
      id,
      body,
    );
  }
}
