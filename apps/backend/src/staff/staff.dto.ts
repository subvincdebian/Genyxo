import { IsEmail, IsIn, IsString, Length, MaxLength } from "class-validator";
import { STAFF_ROLES, type StaffRole } from "./staff-roles";

export class StaffCodeDto {
  @IsString()
  @Length(6, 24)
  code!: string;
}

export class ArrivalDto {
  @IsString()
  @Length(43, 43)
  code!: string;
}

export class StaffRoleDto {
  @IsIn(STAFF_ROLES)
  role!: StaffRole;
}

export class AddStaffDto extends StaffRoleDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
