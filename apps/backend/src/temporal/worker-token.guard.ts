import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { timingSafeEqual } from "crypto";

@Injectable()
export class WorkerTokenGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const expected = this.config.get<string>("INTERNAL_WORKER_TOKEN")?.trim();
    if (!expected) {
      if (process.env.NODE_ENV === "production") {
        throw new UnauthorizedException("Worker token is not configured");
      }
      return true;
    }

    const req = context.switchToHttp().getRequest();
    const provided = String(req.headers?.["x-worker-token"] || "").trim();
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException("Invalid worker token");
    }
    return true;
  }
}
