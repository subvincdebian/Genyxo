import { Global, Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { UserLimitInterceptor } from "./user-limit.interceptor";
import { StorageQuota } from "./storage-quota.service";
import { UserLimits } from "./user-limits.service";

@Global()
@Module({
  providers: [
    UserLimits,
    StorageQuota,
    { provide: APP_INTERCEPTOR, useClass: UserLimitInterceptor },
  ],
  exports: [UserLimits, StorageQuota],
})
export class LimitsModule {}
