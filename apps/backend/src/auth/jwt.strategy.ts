import { Injectable, UnauthorizedException } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import { ConfigService } from "@nestjs/config";
import { Strategy } from "passport-jwt";
import { requestToken } from "./session-cookie";
import { UsersService } from "../users/users.service";
import { requestDevice } from "./device";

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
  ) {
    super({
      // A real bearer or ?token= first, else the httpOnly session cookie.
      jwtFromRequest: (req: any) => requestToken(req),
      ignoreExpiration: false,
      passReqToCallback: true,
      secretOrKey: configService.get<string>("JWT_SECRET")!,
    });
  }

  async validate(requestOrPayload: any, suppliedPayload?: JwtPayload) {
    const payload: JwtPayload = suppliedPayload || requestOrPayload;
    const request = suppliedPayload ? requestOrPayload : null;
    const user = await this.usersService.findAuthUserById(payload.sub);

    if (!user) {
      throw new UnauthorizedException("Unauthorized access");
    }

    if (
      (payload.sessionVersion ?? 0) !==
      (await this.usersService.getSessionVersion(payload.sub))
    ) {
      throw new UnauthorizedException("Session expired. Please sign in again.");
    }

    let sessionId: string | undefined;
    if (request) {
      const token = requestToken(request);
      const tracked =
        typeof token === "string"
          ? await this.usersService.trackSession(
              user.id,
              token,
              payload,
              request.headers?.["user-agent"] || "",
              request.ip || "",
              payload.deviceId || requestDevice(request),
            )
          : null;
      if (!tracked)
        throw new UnauthorizedException(
          "Session revoked. Please sign in again.",
        );
      sessionId = tracked;
    }
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      ...(sessionId ? { sessionId } : {}),
    };
  }
}
