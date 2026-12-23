import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Module,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type {
  DynamicModule,
  InjectionToken,
  ModuleMetadata,
} from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { DataSource } from "typeorm";
import { PricingService } from "../pricing.service";
import { nativeModelCatalog } from "./native-model-catalog";
import {
  NativeTextAdmission,
  type NativeTextAuthority,
} from "./native-text-admission";
import { PrimaryPersonalRecentConversations } from "./native-recent-conversations";
import type {
  NativeConversationPrincipal,
  NativeConversationScopeReader,
} from "./native-recent-conversations";

const IDENTITY = Symbol("liveNativeAccountIdentityForReads");
const RECENT = Symbol("verifiedPersonalRecentConversations");
const AUTHORIZATION = /^Bearer (gx-native\.[A-Za-z0-9_-]{43})$/u;
const SCOPE_HEADERS = [
  "x-account-id",
  "x-user-id",
  "x-org-id",
  "x-organization-id",
  "x-tenant-id",
  "x-project-id",
  "x-workspace-id",
];

/** An existing Account's dedicated native session, revalidated at read time.
 * The implementer must check expiry, revocation and current Account version.
 * This is not a token issuer and does not accept ordinary web identity. */
export interface NativeAccountModelIdentity {
  fromNativeBearer(token: string): Promise<NativeConversationPrincipal | null>;
}

async function nativePrincipal(
  req: FastifyRequest,
  reply: FastifyReply,
  identity: NativeAccountModelIdentity,
  unavailable: string,
): Promise<NativeConversationPrincipal> {
  reply
    .header("Cache-Control", "private, no-store")
    .header("Vary", "Authorization, Cookie");
  const auth = req.headers.authorization ?? "";
  const token = auth.length === 60 ? AUTHORIZATION.exec(auth)?.[1] : undefined;
  const mode = req.headers["sec-fetch-mode"];
  // The Account Next proxy uses Node fetch, which adds mode=cors on its own.
  // Never treat that isolated transport header as identity or browser consent.
  if (
    !token ||
    auth !== "Bearer " + token ||
    req.headers.cookie !== undefined ||
    req.headers.origin !== undefined ||
    (mode !== undefined && mode !== "cors") ||
    req.headers["sec-fetch-site"] !== undefined ||
    req.headers["sec-fetch-dest"] !== undefined ||
    req.headers["sec-fetch-user"] !== undefined
  )
    throw new UnauthorizedException("native_session_required");
  if (SCOPE_HEADERS.some((name) => Object.hasOwn(req.headers, name)))
    throw new ForbiddenException("native_scope_not_supported");
  if (req.url.includes("?")) throw new BadRequestException("unexpected_query");
  let principal: NativeConversationPrincipal | null;
  try {
    principal = await identity.fromNativeBearer(token);
  } catch {
    throw new ServiceUnavailableException(unavailable);
  }
  if (
    !principal ||
    !Number.isSafeInteger(principal.accountId) ||
    principal.accountId < 1 ||
    typeof principal.sessionId !== "string" ||
    !principal.sessionId ||
    principal.sessionId.length > 256
  )
    throw new UnauthorizedException("native_session_required");
  return { accountId: principal.accountId, sessionId: principal.sessionId };
}

@Controller("chat/native")
class NativeAccountChatController {
  constructor(
    @Inject(IDENTITY) private readonly identity: NativeAccountModelIdentity,
    private readonly pricing: PricingService,
  ) {}

  @Get("models")
  async models(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const unavailable = "native_model_catalogue_unavailable";
    await nativePrincipal(req, reply, this.identity, unavailable);
    try {
      return nativeModelCatalog(this.pricing);
    } catch {
      throw new ServiceUnavailableException(unavailable);
    }
  }
}

@Controller("chat/native")
class NativePersonalRecentController {
  constructor(
    @Inject(IDENTITY) private readonly identity: NativeAccountModelIdentity,
    @Inject(RECENT) private readonly recent: PrimaryPersonalRecentConversations,
  ) {}

  @Get("conversations")
  async list(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const unavailable = "native_recent_unavailable";
    const principal = await nativePrincipal(
      req,
      reply,
      this.identity,
      unavailable,
    );
    let page;
    try {
      page = await this.recent.read(principal);
    } catch {
      throw new ServiceUnavailableException(unavailable);
    }
    if (!page) throw new ForbiddenException("native_personal_scope_required");
    return page;
  }
}

type RecentOptions = {
  readonly personalScopeToken: InjectionToken;
  readonly accountDataSourceToken: InjectionToken;
};

/**
 * Intentionally not imported into AppModule. The deploying Account service must
 * explicitly provide the dedicated product identity dependency; this does not
 * modify ordinary AuthGuard("jwt"), billing or web routes.
 */
@Module({})
export class NativeAccountChatModule {
  static register(
    options:
      | { nativeModelCatalog?: false }
      | {
          nativeModelCatalog: true;
          imports?: ModuleMetadata["imports"];
          identityToken: InjectionToken;
          recent?: RecentOptions;
          /** Adds a server-only preflight port, not a stream route or capability. */
          textAdmission?: { readonly authorityToken: InjectionToken };
        } = {},
  ): DynamicModule {
    if (options.nativeModelCatalog !== true)
      return { module: NativeAccountChatModule };
    if (!options.identityToken || options.identityToken === IDENTITY)
      throw new Error("explicit_product_native_identity_required");
    if (
      options.recent &&
      (!options.recent.personalScopeToken ||
        !options.recent.accountDataSourceToken ||
        new Set([
          options.identityToken,
          options.recent.personalScopeToken,
          options.recent.accountDataSourceToken,
        ]).size !== 3)
    )
      throw new Error("explicit_native_recent_dependencies_required");
    if (
      options.textAdmission &&
      (!options.textAdmission.authorityToken ||
        [
          IDENTITY,
          RECENT,
          options.identityToken,
          PricingService,
          NativeTextAdmission,
        ].some((token) => token === options.textAdmission?.authorityToken))
    )
      throw new Error("explicit_native_text_authority_required");
    return {
      module: NativeAccountChatModule,
      imports: options.imports,
      controllers: [
        NativeAccountChatController,
        ...(options.recent ? [NativePersonalRecentController] : []),
      ],
      providers: [
        PricingService,
        { provide: IDENTITY, useExisting: options.identityToken },
        ...(options.textAdmission
          ? [
              {
                provide: NativeTextAdmission,
                inject: [PricingService, options.textAdmission.authorityToken],
                useFactory(
                  pricing: PricingService,
                  authority: NativeTextAuthority,
                ) {
                  return new NativeTextAdmission(pricing, authority);
                },
              },
            ]
          : []),
        ...(options.recent
          ? [
              {
                provide: RECENT,
                inject: [
                  options.recent.accountDataSourceToken,
                  options.recent.personalScopeToken,
                ],
                useFactory(
                  source: DataSource,
                  scopeReader: NativeConversationScopeReader,
                ) {
                  return new PrimaryPersonalRecentConversations(
                    source,
                    scopeReader,
                  );
                },
              },
            ]
          : []),
      ],
      exports: options.textAdmission ? [NativeTextAdmission] : [],
    };
  }
}
