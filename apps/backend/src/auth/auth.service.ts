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
import { createHash, randomBytes, randomUUID } from "crypto";
import { UsersService } from "../users/users.service";
import { EmailService } from "../email/email.service";
import { CreateUserDto } from "./dto/create-user.dto";
import { requestDevice } from "./device";

@Injectable()
export class AuthService {
  private tokenHash(token: string) {
    return createHash("sha256").update(token).digest("hex");
  }

  private readonly oauthCodes = new Map<
    string,
    { access_token: string; user: any; exp: number }
  >();

  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private emailService: EmailService,
    @Optional() private notifications?: NotificationsService,
    @Optional() private analytics?: AnalyticsService,
    @Optional() private auditService?: AuditService,
    @Optional() private notificationsGateway?: NotificationsGateway,
  ) {}
  private readonly logger = new Logger(AuthService.name);

  async validateUser(email: string, pass: string): Promise<any> {
    const user = await this.usersService.findOneByEmail(email);

    if (!user || !user.password) return null;

    const isMatch = await bcrypt.compare(pass, user.password);
    if (!isMatch) return null;

    if (!user.isEmailVerified) {
      throw new UnauthorizedException("Please verify your email first.");
    }

    const { password: _password, ...result } = user;
    return result;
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
    if (newDevice)
      void this.notifications
        ?.notify(user.id, {
          category: "security",
          title: "New sign-in to your account",
          message: `Your Genyxo account was signed in from ${describeDevice(agent)}. If this wasn’t you, sign out of all devices and change your password.`,
          link: "/profile#security",
          action: "Review security",
        })
        .catch(() => this.logger.warn("Sign-in alert could not be sent"));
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

    if (existingUser) {
      if (existingUser.googleId) {
        throw new ConflictException(
          "User already exists via Google. Please Login with Google.",
        );
      }
      throw new ConflictException("User with this email already exists.");
    }

    const referrerId = referrer ? referrer.id : null;

    const verificationToken = randomBytes(32).toString("hex");

    const newUser = await this.usersService.create({
      email: createUserDto.email,
      password: createUserDto.password,
      name: createUserDto.name,
      referrerId,
      isEmailVerified: false,
      verificationToken: this.tokenHash(verificationToken),
      verificationExpires: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    void this.analytics?.track("signup_completed", "email");

    try {
      await this.emailService.sendVerificationEmail(
        newUser.email,
        verificationToken,
      );
    } catch {
      throw new ServiceUnavailableException(
        "Account created, but the verification email could not be sent. Please request another email.",
      );
    }

    return {
      message: "Registration successful. Please check your email to verify.",
    };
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

  async verifyEmail(token: string) {
    if (!token || typeof token !== "string" || !token.trim()) {
      throw new BadRequestException("Invalid or expired token");
    }
    const user = await this.usersService.verifyEmailWithToken(
      this.tokenHash(token),
    );
    if (!user) {
      throw new BadRequestException("Invalid or expired token");
    }
    void this.analytics?.track("email_verified");
    return this.login(user);
  }

  async resendVerification(email: string) {
    const user = await this.usersService.findOneByEmail(
      email.trim().toLowerCase(),
    );
    if (user && !user.isEmailVerified) {
      const token = randomBytes(32).toString("hex");
      user.verificationToken = this.tokenHash(token);
      user.verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);
      await this.usersService.save(user);
      await this.emailService.sendVerificationEmail(user.email, token);
    }
    return {
      message: "If this address needs verification, an email has been sent.",
    };
  }

  async requestPasswordReset(email: string) {
    const user = await this.usersService.findOneByEmail(
      email.trim().toLowerCase(),
    );
    if (user?.password) {
      const token = randomBytes(32).toString("hex");
      user.resetPasswordToken = this.tokenHash(token);
      user.resetPasswordExpires = new Date(Date.now() + 30 * 60 * 1000);
      await this.usersService.save(user);
      await this.emailService.sendPasswordResetEmail(user.email, token);
    }
    return { message: "If an account exists, a reset link has been sent." };
  }

  async resetPassword(token: string, password: string) {
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await this.usersService.resetPasswordWithToken(
      this.tokenHash(token),
      passwordHash,
    );
    if (!user) {
      throw new BadRequestException("Invalid or expired reset link");
    }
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

  issueOAuthExchangeCode(loginResult: {
    access_token: string;
    user: any;
  }): string {
    const now = Date.now();
    for (const [key, entry] of this.oauthCodes) {
      if (entry.exp <= now) this.oauthCodes.delete(key);
    }
    const code = randomBytes(32).toString("base64url");
    this.oauthCodes.set(code, {
      access_token: loginResult.access_token,
      user: loginResult.user,
      exp: now + 60_000,
    });
    return code;
  }

  exchangeOAuthCode(code: string): { access_token: string; user: any } {
    if (!code || typeof code !== "string") {
      throw new UnauthorizedException("Invalid or expired OAuth code");
    }
    const entry = this.oauthCodes.get(code);
    this.oauthCodes.delete(code);
    if (!entry || entry.exp <= Date.now()) {
      throw new UnauthorizedException("Invalid or expired OAuth code");
    }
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
