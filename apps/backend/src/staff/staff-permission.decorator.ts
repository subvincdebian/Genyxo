import {
  applyDecorators,
  createParamDecorator,
  SetMetadata,
  UseGuards,
  type ExecutionContext,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import type { StaffPermissionName } from "./staff-roles";
import { StaffGuard, STAFF_RULE, type StaffRequest } from "./staff.guard";

export const StaffOnly = () =>
  applyDecorators(UseGuards(AuthGuard("jwt"), StaffGuard));

export const StaffPermission = (permission: StaffPermissionName) =>
  SetMetadata(STAFF_RULE, { permission, step: "elevated" });

export const StaffSensitive = (permission: StaffPermissionName) =>
  SetMetadata(STAFF_RULE, { permission, step: "fresh" });

export const StaffSignedIn = (step: "none" | "elevated" | "fresh" = "none") =>
  SetMetadata(STAFF_RULE, { permission: null, step });

export const Staff = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<StaffRequest>().staff,
);
