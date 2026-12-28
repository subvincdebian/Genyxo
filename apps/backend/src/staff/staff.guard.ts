import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { StaffAccess } from "./staff-access.service";
import {
  allows,
  type StaffPermissionName,
  type StaffRole,
} from "./staff-roles";

export const STAFF_RULE = "genyxo:staff-rule";

export interface StaffRule {
  permission: StaffPermissionName | null;
  step: "none" | "elevated" | "fresh";
}

export interface StaffActor {
  userId: number;
  role: StaffRole;
  sessionId: string;
  accessVersion: number;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface StaffRequest {
  user?: { id?: number; sessionId?: string };
  ip?: string;
  headers?: Record<string, string | string[] | undefined>;
  staff?: StaffActor;
}

interface Reply {
  header(name: string, value: string): unknown;
}

export class CodeNeeded extends HttpException {
  constructor(message = "Enter the code from your authenticator app.") {
    super(message, HttpStatus.PRECONDITION_REQUIRED);
  }
}

@Injectable()
export class StaffGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: StaffAccess,
  ) {}

  async canActivate(context: ExecutionContext) {
    const http = context.switchToHttp();
    const request = http.getRequest<StaffRequest>();
    http.getResponse<Reply>().header("Cache-Control", "private, no-store");
    const userId = request.user?.id;
    const sessionId = request.user?.sessionId;
    const member =
      userId && sessionId ? await this.access.member(userId) : null;
    if (!member || !sessionId || member.status !== "active")
      throw new NotFoundException();
    const rule = this.reflector.getAllAndOverride<StaffRule | undefined>(
      STAFF_RULE,
      [context.getHandler(), context.getClass()],
    );
    if (
      !rule ||
      (rule.permission !== null && !allows(member.role, rule.permission))
    )
      throw new ForbiddenException("Your role does not include this.");
    const agent = request.headers?.["user-agent"];
    request.staff = {
      userId: member.userId,
      role: member.role,
      sessionId,
      accessVersion: member.accessVersion,
      ipAddress: request.ip ?? null,
      userAgent: typeof agent === "string" ? agent.slice(0, 512) : null,
    };
    if (rule.step === "none") return true;
    const pass = await this.access.pass(request.staff);
    if (!pass) throw new CodeNeeded();
    if (rule.step === "fresh" && !pass.fresh)
      throw new CodeNeeded("Enter a fresh code to continue.");
    return true;
  }
}
