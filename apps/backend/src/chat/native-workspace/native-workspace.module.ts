import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Optional,
  Param,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
  VERSION_NEUTRAL,
  type CanActivate,
  type DynamicModule,
  type ExecutionContext,
} from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import type { FastifyReply, FastifyRequest } from "fastify";
import { nativeSiteBffRequest } from "../../auth/native-desktop/native-http.module";
import {
  CANONICAL_NATIVE_ACCOUNT_ORIGIN,
  REAL_NATIVE_ACCOUNT_IDENTITY,
} from "../../auth/native-desktop/real-native-account.module";
import type { RealNativeAccountSessions } from "../../auth/native-desktop/real-native-account-sessions";
import {
  bindVerifiedNativeBffOrigin,
  readNativeAccountAppOptions,
} from "../../auth/native-desktop/real-native-ingress";
import { nativeWorkspaceEnabled } from "../../auth/native-desktop/native-workspace-gate";
import { IntegrationsModule } from "../../integrations/integrations.module";
import { BillingModule } from "../../billing/billing.module";
import { InvoicesModule } from "../../invoices/invoices.module";
import { ProfileModule } from "../../profile/profile.module";
import { UsersModule } from "../../users/users.module";
import { AccountDataModule } from "../../account-data/account-data.module";
import { ActivityService } from "../../metrics/activity.service";
import { ChatController } from "../chat.controller";
import { ChatModule } from "../chat.module";
import { SkillsController } from "../skills/skills.controller";
import { VoiceController } from "../voice/voice.controller";
import { WorkspaceController } from "../workspace/workspace.controller";
import { NativeWorkspaceOperations } from "./native-workspace-operations";
import { isNativeWorkspaceOperation } from "./native-workspace-routes";

const PROOF = Symbol("nativeWorkspaceIngressKey");
const BEARER = /^Bearer (gx-native\.[A-Za-z0-9_-]{43})$/u;

type NativeWorkspaceRequest = FastifyRequest & { nativeAccountId?: number };

@Injectable()
export class NativeWorkspaceGuard implements CanActivate {
  constructor(
    @Inject(PROOF) private readonly key: Buffer,
    @Inject(REAL_NATIVE_ACCOUNT_IDENTITY)
    private readonly sessions: Pick<
      RealNativeAccountSessions,
      "fromNativeBearer" | "permitsWorkspace"
    >,
    @Optional() private readonly activity?: ActivityService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const http = context.switchToHttp();
    http.getResponse<FastifyReply>().headers({
      "Cache-Control": "private, no-store",
      Vary: "Authorization, Cookie",
      "X-Content-Type-Options": "nosniff",
    });
    const req = http.getRequest<NativeWorkspaceRequest>();
    if (!bindVerifiedNativeBffOrigin(req, this.key))
      throw new NotFoundException("native_workspace_not_found");
    const token = BEARER.exec(req.headers.authorization ?? "")?.[1];
    if (
      !token ||
      !nativeSiteBffRequest(
        req,
        CANONICAL_NATIVE_ACCOUNT_ORIGIN,
        "verified-bff",
      )
    )
      throw new UnauthorizedException("active_native_account_required");
    const principal = await this.available(() =>
      this.sessions.fromNativeBearer(token),
    );
    if (!principal)
      throw new UnauthorizedException("active_native_account_required");
    if (
      !(await this.available(() => this.sessions.permitsWorkspace(principal)))
    )
      throw new ForbiddenException("native_workspace_consent_required");
    req.nativeAccountId = principal.accountId;
    void this.activity?.seen(principal.accountId, "desktop");
    return true;
  }

  private async available<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch {
      throw new ServiceUnavailableException("native_workspace_unavailable");
    }
  }
}

@SkipThrottle()
@Controller({ path: "auth/native/workspace", version: VERSION_NEUTRAL })
@UseGuards(NativeWorkspaceGuard)
class NativeWorkspaceController {
  constructor(private readonly operations: NativeWorkspaceOperations) {}

  @Post("stream")
  async stream(
    @Req() req: NativeWorkspaceRequest,
    @Body() body: unknown,
    @Res({ passthrough: false }) reply: FastifyReply,
  ) {
    await this.operations.stream(this.account(req), body, reply);
  }

  @Post(":operation")
  @HttpCode(200)
  async run(
    @Req() req: NativeWorkspaceRequest,
    @Param("operation") operation: string,
    @Body() body: unknown,
  ) {
    if (!isNativeWorkspaceOperation(operation))
      throw new NotFoundException("native_workspace_not_found");
    return {
      data: await this.operations.run(this.account(req), operation, body),
    };
  }

  private account(req: NativeWorkspaceRequest): number {
    if (!req.nativeAccountId)
      throw new UnauthorizedException("active_native_account_required");
    return req.nativeAccountId;
  }
}

@Module({})
export class NativeWorkspaceModule {
  static forAccount(
    account: DynamicModule,
    env: NodeJS.ProcessEnv,
  ): DynamicModule {
    const security = readNativeAccountAppOptions(env);
    if (!security || !nativeWorkspaceEnabled(env))
      return { module: NativeWorkspaceModule };
    return {
      module: NativeWorkspaceModule,
      imports: [
        account,
        ChatModule,
        IntegrationsModule,
        UsersModule,
        ProfileModule,
        AccountDataModule,
        BillingModule,
        InvoicesModule,
      ],
      controllers: [NativeWorkspaceController],
      providers: [
        NativeWorkspaceGuard,
        NativeWorkspaceOperations,
        ChatController,
        WorkspaceController,
        VoiceController,
        SkillsController,
        { provide: PROOF, useValue: security.ingressKey },
      ],
    };
  }
}
