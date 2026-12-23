import {
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
  VERSION_NEUTRAL,
  type CanActivate,
  type DynamicModule,
  type ExecutionContext,
  type InjectionToken,
  type ModuleMetadata,
} from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { DataSource } from "typeorm";
import { nativeSiteBffRequest } from "../../auth/native-desktop/native-http.module";
import {
  personalHistoryEnabled,
  personalHistoryDriver,
} from "../../auth/native-desktop/native-personal-history-gate";
import {
  CANONICAL_NATIVE_ACCOUNT_ORIGIN,
  REAL_NATIVE_ACCOUNT_IDENTITY,
} from "../../auth/native-desktop/real-native-account.module";
import type { RealNativeAccountSessions } from "../../auth/native-desktop/real-native-account-sessions";
import {
  bindVerifiedNativeBffOrigin,
  readNativeAccountAppOptions,
} from "../../auth/native-desktop/real-native-ingress";
import {
  canonicalConversationId,
  PrimaryPersonalConversationDetail,
} from "./native-conversation-detail";
import {
  PrimaryPersonalRecentConversations,
  type NativeConversationScopeReader,
} from "./native-recent-conversations";

const PROOF = Symbol("canonicalConversationDetailBffProof");
const DRIVER = Symbol("explicitNativePersonalHistoryDriver");
const missing = () => new NotFoundException("native_conversation_not_found");
const required = () =>
  new UnauthorizedException("active_native_account_required");

function nativeBearer(req: FastifyRequest) {
  const header = req.headers.authorization;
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
  return header.slice(7);
}
async function safeRead<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch {
    throw new ServiceUnavailableException("native_conversation_unavailable");
  }
}

@Injectable()
class NativeConversationDetailIngressGuard implements CanActivate {
  constructor(@Inject(PROOF) private readonly key: Buffer) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    http.getResponse<FastifyReply>().headers({
      "Cache-Control": "private, no-store",
      Vary: "Authorization, Cookie",
      "X-Content-Type-Options": "nosniff",
    });
    const req =
      http.getRequest<FastifyRequest<{ Params: { publicId?: string } }>>();
    const { publicId } = req.params;
    // Check before any global tenant interceptor, including its API-key/scope resolution.
    if (
      (publicId !== undefined && !canonicalConversationId(publicId)) ||
      req.originalUrl !==
        "/auth/native/conversations" +
          (publicId === undefined ? "" : "/" + publicId) ||
      !bindVerifiedNativeBffOrigin(req, this.key)
    )
      throw missing();
    nativeBearer(req);
    return true;
  }
}

@Controller({ path: "auth/native/conversations", version: VERSION_NEUTRAL })
@UseGuards(NativeConversationDetailIngressGuard)
class NativeConversationDetailController {
  constructor(
    @Inject(REAL_NATIVE_ACCOUNT_IDENTITY)
    private readonly identity: Pick<
      RealNativeAccountSessions,
      "fromNativeBearer"
    >,
    private readonly details: PrimaryPersonalConversationDetail,
    private readonly recent: PrimaryPersonalRecentConversations,
    private readonly primary: DataSource,
    @Inject(DRIVER) private readonly driver: "mysql" | "postgres",
  ) {}

  private async withIdentity<T>(
    req: FastifyRequest,
    read: (p: { accountId: number; sessionId: string }) => Promise<T | null>,
    denied: () => Error,
  ) {
    const token = nativeBearer(req);
    const session = () => safeRead(() => this.identity.fromNativeBearer(token));
    const principal = await session();
    if (
      !principal ||
      !Number.isSafeInteger(principal.accountId) ||
      principal.accountId < 1 ||
      typeof principal.sessionId !== "string" ||
      principal.sessionId.length !== 71 ||
      !/^native:[a-f0-9]{64}$/u.test(principal.sessionId)
    )
      throw required();
    const result = await safeRead(async () => {
      if (
        !this.primary.isInitialized ||
        this.primary.options.type !== this.driver
      )
        throw Error("unsupported_native_history_database");
      return read(principal);
    });
    if (result === null) throw denied();
    const current = await session();
    if (
      !current ||
      current.accountId !== principal.accountId ||
      current.sessionId !== principal.sessionId
    )
      throw required();
    return result;
  }
  @Get()
  list(@Req() req: FastifyRequest) {
    return this.withIdentity(
      req,
      (p) => this.recent.read(p),
      () => new ForbiddenException("native_personal_scope_required"),
    );
  }
  @Get(":publicId")
  read(@Param("publicId") publicId: string, @Req() req: FastifyRequest) {
    return this.withIdentity(
      req,
      (p) => this.details.read(p, publicId),
      missing,
    );
  }
}

/** Composed only through an opt-in Account module with a current account +
 * native-session scope authority; never infer effective scope from a URL/header. */
@Module({})
export class NativeConversationDetailModule {
  static register(options?: {
    readonly imports: NonNullable<ModuleMetadata["imports"]>;
    readonly personalScopeToken: InjectionToken;
    readonly env: NodeJS.ProcessEnv;
  }): DynamicModule {
    const security = options && readNativeAccountAppOptions(options.env);
    if (!options || !security || !personalHistoryEnabled(options.env))
      return { module: NativeConversationDetailModule };
    if (
      !options.personalScopeToken ||
      options.personalScopeToken === DataSource ||
      options.personalScopeToken === REAL_NATIVE_ACCOUNT_IDENTITY
    )
      throw Error("explicit_verified_scope_required");
    return {
      module: NativeConversationDetailModule,
      imports: options.imports,
      controllers: [NativeConversationDetailController],
      providers: [
        NativeConversationDetailIngressGuard,
        { provide: PROOF, useValue: security.ingressKey },
        { provide: DRIVER, useValue: personalHistoryDriver(options.env) },
        {
          provide: PrimaryPersonalRecentConversations,
          inject: [DataSource, options.personalScopeToken],
          useFactory: (
            primary: DataSource,
            scopes: NativeConversationScopeReader,
          ) => new PrimaryPersonalRecentConversations(primary, scopes),
        },
        {
          provide: PrimaryPersonalConversationDetail,
          inject: [DataSource, options.personalScopeToken],
          useFactory: (
            primary: DataSource,
            scopes: NativeConversationScopeReader,
          ) => new PrimaryPersonalConversationDetail(primary, scopes),
        },
      ],
    };
  }
}
