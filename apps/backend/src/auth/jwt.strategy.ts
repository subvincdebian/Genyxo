import { Injectable, Optional, UnauthorizedException } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import { ConfigService } from "@nestjs/config";
import { Strategy } from "passport-jwt";
import { requestToken } from "./session-cookie";
import { UsersService } from "../users/users.service";
import { Role } from "../users/role.enum";
import { requestDevice } from "./device";
import { ActivityService, surfaceOf } from "../metrics/activity.service";

export interface JwtPayload {
  email: string;
  sub: number;
  role: string;
  sessionVersion?: number;
  iat?: number;
  exp?: number;
  deviceId?: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private configService: ConfigService,
    private usersService: UsersService,
    @Optional() private activity?: ActivityService,
  ) {
    const secret = configService.get<string>("JWT_SECRET") || "";
    if (process.env.NODE_ENV === "production" && secret.length < 32) {
      throw new Error(
        "JWT_SECRET must be at least 32 characters in production",
      );
    }
    super({
      // A real bearer first, else the httpOnly session cookie.
      jwtFromRequest: (req: any) => requestToken(req),
      ignoreExpiration: false,
      passReqToCallback: true,
      secretOrKey: secret,
      algorithms: ["HS256"],
    });
  }

  async validate(requestOrPayload: any, suppliedPayload?: JwtPayload) {
    const payload: JwtPayload = suppliedPayload || requestOrPayload;
    const request = suppliedPayload ? requestOrPayload : null;
    const user = await this.usersService.findAuthUserById(payload.sub);

    if (!user) {
      throw new UnauthorizedException("Unauthorized access");
    }

    const role =
      user.role === Role.ADMIN
        ? await this.usersService.currentRole(user.id)
        : user.role;

    if (
      (payload.sessionVersion ?? 0) !==
      (await this.usersService.getSessionVersion(payload.sub))
    ) {
      throw new UnauthorizedException("Session expired. Please sign in again.");
    }

    let sessionId: string | undefined;
    if (request) {
      const token = requestToken(request);
      const verified =
        typeof token === "string"
          ? await this.usersService.verifySession(
              user.id,
              token,
              payload.deviceId || requestDevice(request),
            )
          : null;
      if (!verified)
        throw new UnauthorizedException(
          "Session revoked. Please sign in again.",
        );
      sessionId = verified;
      void this.activity?.seen(user.id, surfaceOf(request));
    }
    return {
      id: user.id,
      email: user.email,
      role,
      ...(sessionId ? { sessionId } : {}),
    };
  }
}
