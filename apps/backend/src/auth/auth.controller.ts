import {
  Controller,
  Post,
  Body,
  Get,
  Query,
  UseGuards,
  Req,
  Res,
  UnauthorizedException,
  HttpStatus,
} from "@nestjs/common";
import {
  FacebookOAuthGuard,
  GoogleOAuthGuard,
  clearedStateCookie,
  exchangeCookie,
  readExchangeCookie,
} from "./guards/oauth.guard";
import { Throttle } from "@nestjs/throttler";
import { AuthGuard } from "@nestjs/passport";
import {
  clearedSessionCookie,
  requestToken,
  sessionCookie,
  sessionMarker,
} from "./session-cookie";
import { AuthService } from "./auth.service";
import { CreateUserDto } from "./dto/create-user.dto";
import { LoginDto } from "./dto/login.dto";
import { CurrentPassword, NewPassword } from "./dto/password";
import { frontendUrl } from "../common/frontend-url";
import { ApiTags, ApiOperation, ApiResponse } from "@nestjs/swagger";
import { IsEmail, IsString, MaxLength } from "class-validator";
import { ConfigService } from "@nestjs/config";
import { Transform } from "class-transformer";

class EmailRequestDto {
  @IsEmail()
  @MaxLength(254)
  @Transform(({ value }) =>
    typeof value === "string" ? value.toLowerCase().trim() : value,
  )
  email!: string;
}

class ResetPasswordDto {
  @IsString()
  @MaxLength(200)
  token!: string;

  @NewPassword()
  password!: string;
}

class VerifyEmailDto {
  @IsString()
  @MaxLength(200)
  token!: string;

  @CurrentPassword()
  password!: string;
}

class OAuthExchangeDto {
  @IsString()
  @MaxLength(200)
  code!: string;
}

interface CookieReply {
  header(name: string, value: string): unknown;
}

/** Puts the JWT in the httpOnly cookie; the response body carries only the marker. */
export function withSessionCookie<
  T extends { access_token: string; user: { id: number } },
>(reply: CookieReply, result: T): T {
  reply.header("Set-Cookie", sessionCookie(result.access_token));
  return { ...result, access_token: sessionMarker(result.user.id) };
}

@ApiTags("Auth")
@Controller("auth")
export class AuthController {
  constructor(
    private authService: AuthService,
    private config: ConfigService,
  ) {}

  @Get("providers")
  providers() {
    const configured = (name: string) => {
      const value = this.config.get<string>(name) || "";
      return value.length > 0 && !value.startsWith("your_");
    };
    return {
      google:
        configured("GOOGLE_CLIENT_ID") && configured("GOOGLE_CLIENT_SECRET"),
      facebook:
        configured("FACEBOOK_APP_ID") && configured("FACEBOOK_APP_SECRET"),
    };
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: "Register new user account" })
  @ApiResponse({ status: 201, description: "User successfully registered" })
  @ApiResponse({ status: 400, description: "Validation error" })
  @ApiResponse({ status: 409, description: "Email already registered" })
  @Post("register")
  async register(@Body() createUserDto: CreateUserDto) {
    return this.authService.register(createUserDto);
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: "User login with email and password" })
  @ApiResponse({ status: 200, description: "JWT access token returned" })
  @ApiResponse({ status: 401, description: "Invalid credentials" })
  @Post("login")
  async login(
    @Body() body: LoginDto,
    @Req() req,
    @Res({ passthrough: true }) reply: CookieReply,
  ) {
    const user = await this.authService.validateUser(
      body.email,
      body.password,
      req,
    );
    if (!user) {
      throw new UnauthorizedException("Invalid credentials");
    }
    await this.authService.confirmNewDevice(user, body.code, req);
    return withSessionCookie(reply, await this.authService.login(user, req));
  }

  /**
   * Moves a session that still keeps its JWT in browser storage (signed in
   * before cookie sessions) into the httpOnly cookie, and returns the marker
   * the browser keeps instead.
   */
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseGuards(AuthGuard("jwt"))
  @Post("session")
  adoptSession(@Req() req, @Res({ passthrough: true }) reply: CookieReply) {
    const token = requestToken(req);
    if (!token) throw new UnauthorizedException("Unauthorized access");
    reply.header("Set-Cookie", sessionCookie(token));
    return { access_token: sessionMarker(req.user.id) };
  }

  /** Clears the session cookie and revokes the current session if present. */
  @Post("logout")
  async logout(@Req() req, @Res({ passthrough: true }) reply: CookieReply) {
    const token = requestToken(req);
    await this.authService.logout(token, req);
    reply.header("Set-Cookie", clearedSessionCookie());
    return { status: "success" };
  }

  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @Post("resend-verification")
  resendVerification(@Body() body: EmailRequestDto) {
    return this.authService.resendVerification(body.email);
  }

  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @Post("forgot-password")
  forgotPassword(@Body() body: EmailRequestDto) {
    return this.authService.requestPasswordReset(body.email);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post("reset-password")
  resetPassword(@Body() body: ResetPasswordDto) {
    return this.authService.resetPassword(body.token, body.password);
  }

  @Get("verify")
  verify(@Query("token") token: string, @Res() res) {
    const target = frontendUrl("/sign-in");
    target.searchParams.set("mode", "verify");
    target.searchParams.set("token", String(token || "").slice(0, 200));
    return res.redirect(target.href, HttpStatus.FOUND);
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post("verify")
  async verifyEmail(
    @Body() body: VerifyEmailDto,
    @Req() req,
    @Res({ passthrough: true }) reply: CookieReply,
  ) {
    return withSessionCookie(
      reply,
      await this.authService.verifyEmail(body.token, body.password, req),
    );
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post("exchange")
  async oauthExchange(
    @Body() body: OAuthExchangeDto,
    @Req() req,
    @Res({ passthrough: true }) reply: CookieReply,
  ) {
    const result = await this.authService.exchangeOAuthCode(
      body.code,
      readExchangeCookie(req.headers?.cookie),
    );
    return withSessionCookie(reply, result);
  }

  private async finishOAuth(result: any, res: any) {
    const { code, browser } =
      await this.authService.issueOAuthExchangeCode(result);
    res.header("Set-Cookie", [clearedStateCookie(), exchangeCookie(browser)]);
    const target = frontendUrl("/sign-in");
    target.searchParams.set("code", code);
    return res.redirect(target.href, HttpStatus.FOUND);
  }

  @Get("google")
  @UseGuards(GoogleOAuthGuard)
  async googleAuth(@Req() _req) {}

  @Get("google/callback")
  @UseGuards(GoogleOAuthGuard)
  async googleAuthRedirect(@Req() req, @Res() res) {
    return this.finishOAuth(req.user, res);
  }

  @Get("facebook")
  @UseGuards(FacebookOAuthGuard)
  async facebookLogin(@Req() _req) {}

  @Get("facebook/callback")
  @UseGuards(FacebookOAuthGuard)
  async facebookLoginCallback(@Req() req, @Res() res) {
    return this.finishOAuth(req.user, res);
  }
}
