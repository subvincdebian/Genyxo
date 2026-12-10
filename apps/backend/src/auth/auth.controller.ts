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
import { FacebookOAuthGuard, GoogleOAuthGuard } from "./guards/oauth.guard";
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
import { frontendUrl } from "../common/frontend-url";
import { ApiTags, ApiOperation, ApiResponse } from "@nestjs/swagger";
import { IsEmail, IsString, MaxLength, MinLength } from "class-validator";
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
  token!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;
}

class OAuthExchangeDto {
  @IsString()
  code!: string;
}

interface CookieReply {
  header(name: string, value: string): unknown;
}

/** Puts the JWT in the httpOnly cookie; the response body carries only the marker. */
function withSessionCookie<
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
    const user = await this.authService.validateUser(body.email, body.password);
    if (!user) {
      throw new UnauthorizedException("Invalid credentials");
    }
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
  async verify(@Query("token") token: string, @Res() res) {
    const result = await this.authService.verifyEmail(token);
    const code = this.authService.issueOAuthExchangeCode(result);
    const target = frontendUrl("/sign-in");
    target.searchParams.set("code", code);
    return res.redirect(target.href, HttpStatus.FOUND);
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post("exchange")
  oauthExchange(
    @Body() body: OAuthExchangeDto,
    @Res({ passthrough: true }) reply: CookieReply,
  ) {
    const result = this.authService.exchangeOAuthCode(body.code);
    return withSessionCookie(reply, result);
  }

  @Get("google")
  @UseGuards(GoogleOAuthGuard)
  async googleAuth(@Req() _req) {}

  @Get("google/callback")
  @UseGuards(GoogleOAuthGuard)
  async googleAuthRedirect(@Req() req, @Res() res) {
    const code = this.authService.issueOAuthExchangeCode(req.user);
    const target = frontendUrl("/sign-in");
    target.searchParams.set("code", code);
    return res.redirect(target.href, HttpStatus.FOUND);
  }

  @Get("facebook")
  @UseGuards(FacebookOAuthGuard)
  async facebookLogin(@Req() _req) {}

  @Get("facebook/callback")
  @UseGuards(FacebookOAuthGuard)
  async facebookLoginCallback(@Req() req, @Res() res) {
    const code = this.authService.issueOAuthExchangeCode(req.user);
    const target = frontendUrl("/sign-in");
    target.searchParams.set("code", code);
    return res.redirect(target.href, HttpStatus.FOUND);
  }
}
