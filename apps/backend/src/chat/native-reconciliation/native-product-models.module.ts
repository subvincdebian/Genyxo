import {
  Controller,
  Get,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
  VERSION_NEUTRAL,
  type CanActivate,
  type DynamicModule,
  type ExecutionContext,
} from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import {
  CANONICAL_NATIVE_ACCOUNT_ORIGIN,
  REAL_NATIVE_ACCOUNT_IDENTITY,
} from "../../auth/native-desktop/real-native-account.module";
import type { RealNativeAccountSessions } from "../../auth/native-desktop/real-native-account-sessions";
import { nativeSiteBffRequest } from "../../auth/native-desktop/native-http.module";
import {
  bindVerifiedNativeBffOrigin,
  readNativeAccountAppOptions,
} from "../../auth/native-desktop/real-native-ingress";
import { PricingService } from "../pricing.service";
import { nativeModelCatalog } from "./native-model-catalog";

const PROOF = Symbol("nativeProductModelCatalogIngressKey");

@Injectable()
class ProductModelCatalogGuard implements CanActivate {
  constructor(
    @Inject(PROOF) private readonly key: Buffer,
    @Inject(REAL_NATIVE_ACCOUNT_IDENTITY)
    private readonly sessions: Pick<
      RealNativeAccountSessions,
      "fromNativeBearer"
    >,
  ) {}
  async canActivate(context: ExecutionContext) {
    const http = context.switchToHttp();
    http.getResponse<FastifyReply>().headers({
      "Cache-Control": "private, no-store",
      Vary: "Authorization, Cookie",
      "X-Content-Type-Options": "nosniff",
    });
    const req = http.getRequest<FastifyRequest>();
    // Authenticate the canonical path and the current native caller BEFORE
    // the application's global tenant/context interceptor is run.
    if (
      req.originalUrl !== "/auth/native/models" ||
      req.method !== "GET" ||
      !bindVerifiedNativeBffOrigin(req, this.key)
    )
      throw new NotFoundException("native_models_not_found");
    const header = req.headers.authorization;
    const required = () =>
      new UnauthorizedException("active_native_account_required");
    if (
      !nativeSiteBffRequest(
        req,
        CANONICAL_NATIVE_ACCOUNT_ORIGIN,
        "verified-bff",
      ) ||
      Object.hasOwn(req.headers, "sec-fetch-user") ||
      typeof header !== "string" ||
      header.length !== 60 ||
      !/^Bearer gx-native\.[A-Za-z0-9_-]{43}$/u.test(header)
    )
      throw required();
    let principal;
    try {
      principal = await this.sessions.fromNativeBearer(header.slice(7));
    } catch {
      throw new ServiceUnavailableException("native_models_unavailable");
    }
    if (
      !principal ||
      !Number.isSafeInteger(principal.accountId) ||
      principal.accountId < 1 ||
      typeof principal.sessionId !== "string" ||
      principal.sessionId.length !== 71 ||
      !/^native:[a-f0-9]{64}$/u.test(principal.sessionId)
    )
      throw required();
    return true;
  }
}

@Controller({ path: "auth/native/models", version: VERSION_NEUTRAL })
@UseGuards(ProductModelCatalogGuard)
class ProductModelCatalogController {
  constructor(private readonly pricing: PricingService) {}
  @Get()
  list() {
    try {
      return nativeModelCatalog(this.pricing);
    } catch {
      throw new ServiceUnavailableException("native_models_unavailable");
    }
  }
}

/** Public product pricing metadata for an active native Account. This module
 * has no source/scope reader, provider, ledger, chat-dispatch or write service.
 * Configured models/prices are not per-user entitlements or live availability. */
@Module({})
export class NativeProductModelsModule {
  static forAccount(
    account: DynamicModule,
    env: NodeJS.ProcessEnv,
  ): DynamicModule {
    const security = readNativeAccountAppOptions(env);
    if (!security) return { module: NativeProductModelsModule };
    return {
      module: NativeProductModelsModule,
      imports: [account],
      controllers: [ProductModelCatalogController],
      providers: [
        ProductModelCatalogGuard,
        PricingService,
        { provide: PROOF, useValue: security.ingressKey },
      ],
    };
  }
}
