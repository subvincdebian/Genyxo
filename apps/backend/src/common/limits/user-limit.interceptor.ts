import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { UserLimits, type UserLimit } from "./user-limits.service";

const KEY = "genyxo:user-limit";

export const LimitPerUser = (limit: UserLimit) => SetMetadata(KEY, limit);

@Injectable()
export class UserLimitInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly limits: UserLimits,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler) {
    const limit = this.reflector.getAllAndOverride<UserLimit | undefined>(KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const userId = Number(context.switchToHttp().getRequest()?.user?.id);
    if (limit && Number.isInteger(userId) && userId > 0)
      await this.limits.spend(userId, limit);
    return next.handle();
  }
}
