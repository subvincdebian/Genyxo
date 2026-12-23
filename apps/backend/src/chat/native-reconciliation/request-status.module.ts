import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  Module,
  NotFoundException,
  Param,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import {
  BadStatusKey,
  isUnprojectedPersonalScope,
  NativeRequestStatus,
} from "./request-status";
import type {
  OwnedRequestReader,
  RequestScope,
  SettledChargeReader,
} from "./request-status";

const READER = Symbol("nativeRequestStatus");
const IDENTITY = Symbol("nativeRequestStatusIdentity");
const nativeBearer = /^Bearer (gx(?:-[a-z0-9]+)*-native\.[A-Za-z0-9_-]{43})$/;

export interface NativeStatusIdentity {
  /** Recheck issued native credential, session expiry, revoke, and effective
   * Account scope. Never consult web cookie auth or accept client scope. */
  verifyNativeBearer(token: string): Promise<{
    accountId: number;
    sessionId: string;
    scope: RequestScope;
  } | null>;
}

@Controller("chat/workspace/requests")
class NativeStatusController {
  constructor(
    @Inject(READER) private readonly status: NativeRequestStatus,
    @Inject(IDENTITY) private readonly identity: NativeStatusIdentity,
  ) {}

  @Get(":clientRequestId/status")
  async read(
    @Param("clientRequestId") key: string,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    res
      .header("Cache-Control", "private, no-store")
      .header("Vary", "Authorization, Cookie");
    const auth = req.headers.authorization ?? "";
    const token = auth.length <= 128 ? nativeBearer.exec(auth)?.[1] : undefined;
    if (
      !token ||
      req.headers.cookie !== undefined ||
      req.headers.origin !== undefined ||
      req.headers["sec-fetch-mode"] !== undefined
    )
      throw new UnauthorizedException("native_session_required");
    let principal;
    try {
      principal = await this.identity.verifyNativeBearer(token);
    } catch {
      throw new ServiceUnavailableException("request_status_unavailable");
    }
    if (
      !principal ||
      !Number.isSafeInteger(principal.accountId) ||
      principal.accountId <= 0 ||
      typeof principal.sessionId !== "string" ||
      !principal.sessionId ||
      principal.sessionId.length > 256
    )
      throw new UnauthorizedException("native_session_required");
    if (
      !isUnprojectedPersonalScope(principal.scope) ||
      ["x-org-id", "x-tenant-id", "x-project-id", "x-workspace-id"].some((k) =>
        Object.hasOwn(req.headers, k),
      )
    )
      throw new NotFoundException("request_not_found");
    if (req.url.includes("?"))
      throw new BadRequestException("unexpected_query");
    let result;
    try {
      result = await this.status.read(principal.accountId, key);
    } catch (err) {
      if (err instanceof BadStatusKey)
        throw new BadRequestException("invalid_client_request_id");
      throw new ServiceUnavailableException("request_status_unavailable");
    }
    if (!result) throw new NotFoundException("request_not_found");
    return result;
  }
}

@Module({})
export class NativeRequestStatusModule {
  static register(
    options:
      | { requestStatus?: false }
      | {
          requestStatus: true;
          identity: NativeStatusIdentity;
          records: OwnedRequestReader;
          ledger?: SettledChargeReader;
        } = {},
  ): DynamicModule {
    if (options.requestStatus !== true)
      return { module: NativeRequestStatusModule };
    if (typeof options.identity?.verifyNativeBearer !== "function")
      throw new Error("explicit_native_status_identity_required");
    return {
      module: NativeRequestStatusModule,
      controllers: [NativeStatusController],
      providers: [
        { provide: IDENTITY, useValue: options.identity },
        {
          provide: READER,
          useValue: new NativeRequestStatus(options.records, options.ledger),
        },
      ],
    };
  }
}
