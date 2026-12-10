import { Injectable } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import { ConfigService } from "@nestjs/config";
import { AuthService } from "../auth.service";
import { Strategy } from "passport-facebook";

@Injectable()
export class FacebookStrategy extends PassportStrategy(Strategy, "facebook") {
  constructor(
    private configService: ConfigService,
    private authService: AuthService,
  ) {
    super({
      passReqToCallback: true,
      clientID: configService.get<string>("FACEBOOK_APP_ID")!,
      clientSecret: configService.get<string>("FACEBOOK_APP_SECRET")!,
      callbackURL:
        configService.get<string>("FACEBOOK_CALLBACK_URL") ||
        "https://genyxo.com/auth/facebook/callback",
      scope: ["email", "public_profile"],
      profileFields: ["id", "emails", "name", "picture.type(large)"],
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
    done: (err: any, result: any, info?: any) => void,
  ): Promise<any> {
    const { name, emails, photos, id } = profile;

    const user = {
      email: emails && emails[0] ? emails[0].value : null,

      firstName: name.givenName,
      lastName: name.familyName,
      picture: photos && photos[0] ? photos[0].value : null,
      id: id,
    };

    const result = await this.authService.validateOAuthLogin(
      user,
      "facebook",
      undefined,
      request,
    );
    done(null, result);
  }
}
