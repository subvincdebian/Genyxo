import { PassportStrategy } from "@nestjs/passport";
import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuthService } from "../auth.service";
import { Strategy, VerifyCallback } from "passport-google-oauth20";

@Injectable()
export class GoogleStrategy extends PassportStrategy(Strategy, "google") {
  constructor(
    private configService: ConfigService,
    private authService: AuthService,
  ) {
    super({
      passReqToCallback: true,
      clientID: configService.get<string>("GOOGLE_CLIENT_ID")!,
      clientSecret: configService.get<string>("GOOGLE_CLIENT_SECRET")!,
      callbackURL:
        configService.get<string>("GOOGLE_CALLBACK_URL") ||
        "https://genyxo.com/auth/google/callback",
      scope: ["email", "profile"],
    });
  }

  authorizationParams(options: any): Record<string, string> {
    const params: Record<string, string> = {};
    if (options?.codeChallenge) {
      params.code_challenge = options.codeChallenge;
      params.code_challenge_method = options.codeChallengeMethod || "S256";
    }
    return params;
  }

  tokenParams(options: any): Record<string, string> {
    const params: Record<string, string> = {};
    if (options?.codeVerifier) {
      params.code_verifier = options.codeVerifier;
    }
    return params;
  }

  async validate(
    request: any,
    accessToken: string,
    refreshToken: string,
    profile: any,
    done: VerifyCallback,
  ): Promise<any> {
    const { name, emails, photos, id } = profile;
    const userEmail = emails && emails.length > 0 ? emails[0].value : null;
    const user = {
      email: userEmail,
      firstName: name.givenName || "User",
      lastName: name.familyName || ":)",
      picture: photos && photos.length > 0 ? photos[0].value : null,
      id: id,
      emailVerified: profile._json?.email_verified === true,
    };

    const result = await this.authService.validateOAuthLogin(
      user,
      "google",
      undefined,
      request,
    );
    done(null, result);
  }
}
