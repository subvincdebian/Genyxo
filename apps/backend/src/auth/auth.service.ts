import { avatarReference } from "../users/avatar";
import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
  Optional,
  Logger,
} from "@nestjs/common";
import { NotificationsService } from "../notifications/notifications.service";
import { NotificationsGateway } from "../notifications/notifications.gateway";
import { AnalyticsService } from "../analytics/analytics.service";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";
import { describeDevice } from "../notifications/device-label";
import { JwtService } from "@nestjs/jwt";
import * as bcrypt from "bcrypt";
import { createHash, randomBytes, randomInt, randomUUID } from "crypto";
import { UsersService } from "../users/users.service";
import { EmailService } from "../email/email.service";
import { CreateUserDto } from "./dto/create-user.dto";
import { afterResponse } from "../common/after-response";
import { requestDevice } from "./device";
import { PASSWORD_COST } from "./dto/password";
import { EXCHANGE_TTL_SECONDS } from "./guards/oauth.guard";
import { SignInAttempts } from "./sign-in-attempts";
import { RedisCacheService } from "../common/redis-cache.service";
import { Role } from "../users/role.enum";

const REGISTERED =
  "Registration successful. Please check your email to verify.";
const EMAIL_FAILED =
  "Account created, but the verification email could not be sent. Please request another email.";
const NO_PASSWORD =
  "$2b$12$pX8M4N5C4zwB2fhTB.LGTup5Lxq0JfdrG0aClAnT26S5daiAyBj.i";
const ANSWER_MS = 1_200;

@Injectable()
export class AuthService {
  private tokenHash(token: string) {
    return createHash("sha256").update(token).digest("hex");
  }

  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private emailService: EmailService,
    @Optional() private notifications?: NotificationsService,
    @Optional() private analytics?: AnalyticsService,
    @Optional() private auditService?: AuditService,
    @Optional() private notificationsGateway?: NotificationsGateway,
    @Optional() private cache?: RedisCacheService,
  ) {
    this.attempts = new SignInAttempts(cache);
  }
  private readonly attempts: SignInAttempts;
  private readonly logger = new Logger(AuthService.name);

  async validateUser(email: string, pass: string, request?: any): Promise<any> {
    const user = await this.usersService.findOneByEmail(email);
    const deviceId = requestDevice(request);
    const device =
      user &&
      deviceId &&
      (await this.usersService.knowsDevice(user.id, deviceId))
        ? deviceId
        : undefined;
    await this.attempts.check(email, device);

    const isMatch = await bcrypt.compare(pass, user?.password || NO_PASSWORD);
    if (!user?.password || !isMatch) {
      await this.attempts.failed(email, device);
      return null;
    }

    if (!user.isEmailVerified) {
      throw new UnauthorizedException("Please verify your email first.");
    }
    await this.attempts.passed(email, device);

    const { password: _password, ...result } = user;
    return result;
  }

  async confirmNewDevice(user: any, code: string | undefined, request?: any) {
    if (user.role !== Role.ADMIN || !this.cache) return;
    if (await this.usersService.knowsDevice(user.id, requestDevice(request)))
      return;
    const key = `sign_in_code:${user.id}`;
    const subject = `code:${user.id}`;
    if (code) {
      await this.attempts.check(subject);
      if ((await this.cache.get<string>(key)) === this.tokenHash(code)) {
        await this.cache.del(key);
        await this.attempts.passed(subject);
        return;
      }
      await this.attempts.failed(subject);
      throw new UnauthorizedException("This code is wrong or has expired.");
    }
    const fresh = String(randomInt(1_000_000)).padStart(6, "0");
    await this.cache.set(key, this.tokenHash(fresh), 10 * 60);
    await this.emailService.sendSignInCode(user.email, fresh);
    throw new UnauthorizedException("Enter the code we sent to your email.");
  }

  async login(user: any, request?: any) {
    const sessionVersion = await this.usersService.getSessionVersion(user.id);
    const payload = {
      email: user.email,
      sub: user.id,
      role: user.role,
      sessionVersion,
      jti: randomUUID(),
      ...(requestDevice(request) ? { deviceId: requestDevice(request) } : {}),
    };
    const token = this.jwtService.sign(payload);
    const agent = String(request?.headers?.["user-agent"] || "");
    const newDevice =
      request && this.notifications
        ? await this.usersService
            .isNewDevice(user.id, requestDevice(request), agent)
            .catch(() => false)
        : false;
    if (newDevice && this.notifications)
      afterResponse(
        this.notifications.notify(user.id, {
          category: "security",
          title: "New sign-in to your account",
          message: `Your Genyxo account was signed in from ${describeDevice(agent)}. If this wasn’t you, sign out of all devices and change your password.`,
          link: "/profile#security",
          action: "Review security",
        }),
        () => this.logger.warn("Sign-in alert could not be sent"),
      );
    if (request)
      await this.usersService.registerSession(
        user.id,
        token,
        this.jwtService.decode(token),
        request.headers?.["user-agent"] || "",
        request.ip || "",
        requestDevice(request),
      );
    void this.auditService?.record({
      actorId: user.id,
      userId: user.id,
      action: AuditAction.AUTH_LOGIN,
      resource: "user",
      resourceId: String(user.id),
      ipAddress: request?.ip || null,
      userAgent: agent ? agent.slice(0, 512) : null,
      status: "SUCCESS",
    });
    return {
      access_token: token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatar: avatarReference(user.avatar),
        credits: user.credits,
        role: user.role,
      },
    };
  }

  async register(createUserDto: CreateUserDto) {
    const { referralCode } = createUserDto;
    const [existingUser, referrer] = await Promise.all([
      this.usersService.findRegistrationConflict(createUserDto.email),
      referralCode
        ? this.usersService.findByReferralCode(referralCode)
        : Promise.resolve(null),
    ]);

    const referrerId = referrer ? referrer.id : null;

    const verificationToken = randomBytes(32).toString("hex");

    const verification = {
      verificationToken: this.tokenHash(verificationToken),
      verificationExpires: new Date(Date.now() + 24 * 60 * 60 * 1000),
    };
    if (existingUser) {
      const password = await bcrypt.hash(createUserDto.password, PASSWORD_COST);
      const unclaimed =
        !existingUser.isEmailVerified &&
        !existingUser.googleId &&
        !existingUser.facebookId &&
        (await this.usersService.claimUnverified(existingUser.id, {
          name: createUserDto.name,
          password,
          ...verification,
        }));
      try {
        await (unclaimed
          ? this.emailService.sendVerificationEmail(
              createUserDto.email,
              verificationToken,
            )
          : this.emailService.sendAccountExists(createUserDto.email));
      } catch {
        throw new ServiceUnavailableException(EMAIL_FAILED);
      }
      return { message: REGISTERED };
    }

    const newUser = await this.usersService.create({
      email: createUserDto.email,
      password: createUserDto.password,
      name: createUserDto.name,
      referrerId,
      isEmailVerified: false,
      ...verification,
    });

    void this.analytics?.track("signup_completed", "email");

    try {
      await this.emailService.sendVerificationEmail(
        newUser.email,
        verificationToken,
      );
    } catch {
      throw new ServiceUnavailableException(EMAIL_FAILED);
    }

    return { message: REGISTERED };
  }

  async logout(token: string | null, request?: any) {
    if (!token) return;
    try {
      const payload = this.jwtService.verify<{ sub?: number }>(token);
      if (typeof payload?.sub !== "number") return;
      const sessionId = await this.usersService.revokeSessionByToken(
        payload.sub,
        token,
      );
      if (sessionId) {
        this.notificationsGateway?.revokeSession(sessionId);
      }
      await this.auditService?.record({
        actorId: payload.sub,
        userId: payload.sub,
        action: AuditAction.AUTH_LOGOUT,
        resource: "session",
        resourceId: sessionId ?? undefined,
        ipAddress: request?.ip || null,
        userAgent: request?.headers?.["user-agent"]
          ? String(request.headers["user-agent"]).slice(0, 512)
          : null,
        status: "SUCCESS",
      });
    } catch {
      // Invalid or expired token: still clear cookie on controller side.
    }
  }

  async verifyEmail(token: string, password: string, request?: any) {
    const hash = this.tokenHash(String(token || "").trim());
    await this.attempts.check(hash);
    const pending = await this.usersService.findByVerificationToken(hash);
    if (!pending) throw new BadRequestException("Invalid or expired token");
    const account = await this.usersService.findOneByEmail(pending.email);
    if (
      !account?.password ||
      !(await bcrypt.compare(password, account.password))
    ) {
      await this.attempts.failed(hash);
      throw new UnauthorizedException("Invalid credentials");
    }
    const user = await this.usersService.verifyEmailWithToken(hash);
    if (!user) throw new BadRequestException("Invalid or expired token");
    void this.analytics?.track("email_verified");
    return this.login(user, request);
  }

  private async quietly(work: Promise<void>) {
    await Promise.all([
      work.catch(() => this.logger.warn("An account email could not be sent")),
      new Promise((resolve) => setTimeout(resolve, ANSWER_MS)),
    ]);
  }

  async resendVerification(email: string) {
    await this.quietly(
      (async () => {
        const user = await this.usersService.findOneByEmail(
          email.trim().toLowerCase(),
        );
        if (!user || user.isEmailVerified) return;
        const token = randomBytes(32).toString("hex");
        await this.usersService.setEmailToken(
          user.id,
          "verification",
          this.tokenHash(token),
          new Date(Date.now() + 24 * 60 * 60 * 1000),
        );
        await this.emailService.sendVerificationEmail(user.email, token);
      })(),
    );
    return {
      message: "If this address needs verification, an email has been sent.",
    };
  }

  async requestPasswordReset(email: string) {
    await this.quietly(
      (async () => {
        const user = await this.usersService.findOneByEmail(
          email.trim().toLowerCase(),
        );
        if (!user?.password) return;
        const token = randomBytes(32).toString("hex");
        await this.usersService.setEmailToken(
          user.id,
          "reset",
          this.tokenHash(token),
          new Date(Date.now() + 30 * 60 * 1000),
        );
        await this.emailService.sendPasswordResetEmail(user.email, token);
      })(),
    );
    return { message: "If an account exists, a reset link has been sent." };
  }

  async resetPassword(token: string, password: string) {
    const passwordHash = await bcrypt.hash(password, PASSWORD_COST);
    const user = await this.usersService.resetPasswordWithToken(
      this.tokenHash(token),
      passwordHash,
    );
    if (!user) {
      throw new BadRequestException("Invalid or expired reset link");
    }
    await this.attempts.passed(user.email);
    this.notificationsGateway?.revokeSessions(user.id);
    await this.auditService?.record({
      actorId: user.id,
      userId: user.id,
      action: AuditAction.AUTH_PASSWORD_RESET,
      resource: "user",
      resourceId: String(user.id),
      status: "SUCCESS",
    });
    return { message: "Password updated. You can sign in now." };
  }

  async issueOAuthExchangeCode(loginResult: {
    access_token: string;
    user: any;
  }) {
    if (!this.cache)
      throw new ServiceUnavailableException("Sign-in is unavailable");
    const code = randomBytes(32).toString("base64url");
    const browser = randomBytes(32).toString("base64url");
    await this.cache.set(
      `oauth_exchange:${this.tokenHash(code)}`,
      {
        access_token: loginResult.access_token,
        user: loginResult.user,
        browser: this.tokenHash(browser),
      },
      EXCHANGE_TTL_SECONDS,
    );
    return { code, browser };
  }

  async exchangeOAuthCode(
    code: string,
    browser: string | null,
  ): Promise<{ access_token: string; user: any }> {
    const entry =
      code && browser
        ? await this.cache?.take<{
            access_token: string;
            user: any;
            browser: string;
          }>(`oauth_exchange:${this.tokenHash(code)}`)
        : null;
    if (!entry || !browser || entry.browser !== this.tokenHash(browser))
      throw new UnauthorizedException("Invalid or expired OAuth code");
    return { access_token: entry.access_token, user: entry.user };
  }

  async validateOAuthLogin(
    profile: any,
    provider: "google" | "facebook",
    referralCode?: string,
    request?: any,
  ) {
    if (!profile.email || typeof profile.email !== "string")
      throw new BadRequestException(
        "This provider did not share an email address.",
      );
    if (provider === "google" && profile.emailVerified !== true)
      throw new ForbiddenException("Google email address is not verified.");
    const email = profile.email.trim().toLowerCase();
    let user = await this.usersService.findByOAuthId(provider, profile.id);
    if (user) return this.login(user, request);
    user = await this.usersService.findOneByEmail(email);
    if (
      user &&
      provider === "google" &&
      !user.isEmailVerified &&
      (await this.usersService.claimUnverified(user.id, {
        googleId: profile.id,
        name: `${profile.firstName} ${profile.lastName}`,
        avatar: profile.picture,
        password: null as unknown as undefined,
        isEmailVerified: true,
        verificationToken: null,
        verificationExpires: null,
        resetPasswordToken: null,
        resetPasswordExpires: null,
      }))
    )
      return this.login({ ...user, avatar: profile.picture }, request);
    if (user)
      throw new ConflictException(
        "This email already has an account. Sign in with its original method.",
      );

    let referrerId: number | null = null;
    if (referralCode) {
      const referrer = await this.usersService.findByReferralCode(referralCode);
      referrerId = referrer ? referrer.id : null;
    }

    user = await this.usersService.create({
      email,
      name: `${profile.firstName} ${profile.lastName}`,
      avatar: profile.picture,
      isEmailVerified: provider === "google",
      referrerId,
      [`${provider}Id`]: profile.id,
    });
    void this.analytics?.track(
      "signup_completed",
      provider === "google" || provider === "facebook" ? provider : "oauth",
    );
    return this.login(user, request);
  }
}
