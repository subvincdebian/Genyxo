import { Module, type DynamicModule } from "@nestjs/common";
import { REAL_NATIVE_ACCOUNT_IDENTITY } from "../../auth/native-desktop/real-native-account.module";
import type { RealNativeAccountSessions } from "../../auth/native-desktop/real-native-account-sessions";
import { personalHistoryEnabled } from "../../auth/native-desktop/native-personal-history-gate";
import { NativeConversationDetailModule } from "./native-conversation-detail.module";

const HISTORY_SCOPE = Symbol("realNativeSessionPersonalHistoryReadGrant");

@Module({})
class HistoryScopeModule {}

/** Keep exactly one instance of the canonical Account runtime, including when
 * optional history is disabled. Its session store is the only grant authority. */
@Module({})
export class NativePersonalHistoryAppModule {
  static forAccount(
    account: DynamicModule,
    env: NodeJS.ProcessEnv,
  ): DynamicModule {
    if (!personalHistoryEnabled(env))
      return {
        module: NativePersonalHistoryAppModule,
        imports: [account],
        exports: [account],
      };
    const authority = {
      module: HistoryScopeModule,
      imports: [account],
      providers: [
        {
          provide: HISTORY_SCOPE,
          inject: [REAL_NATIVE_ACCOUNT_IDENTITY],
          useFactory: (identity: RealNativeAccountSessions) => ({
            readEffectiveScope: identity.readEffectiveScope.bind(identity),
          }),
        },
      ],
      exports: [account, HISTORY_SCOPE],
    };
    return {
      module: NativePersonalHistoryAppModule,
      imports: [
        account,
        NativeConversationDetailModule.register({
          imports: [authority],
          personalScopeToken: HISTORY_SCOPE,
          env,
        }),
      ],
      exports: [account],
    };
  }
}
