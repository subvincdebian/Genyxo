import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { OrgRole } from "@genyxo/db";
import { OrgPermission } from "./rbac-abac.policy";

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DOMAIN =
  /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export class CreateOrganizationDto {
  @IsString() @Length(1, 160) name!: string;
  @Matches(SLUG) slug!: string;
  @IsOptional() @Matches(DOMAIN) domain?: string;
}
export class UpdateZdrDto {
  @IsBoolean() zdrEnabled!: boolean;
  @IsOptional() @IsString() @MaxLength(512) byokKmsKeyArn?: string | null;
}
export class MemberAttributesDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  allowedWorkspaceIds?: string[];
}
export class UpsertMemberDto {
  @IsInt() @Min(1) userId!: number;
  @IsEnum(OrgRole) role!: OrgRole;
  @IsOptional()
  @ValidateNested()
  @Type(() => MemberAttributesDto)
  attributes?: MemberAttributesDto;
}
export class CreateWorkspaceDto {
  @IsString() @Length(1, 160) name!: string;
  @Matches(SLUG) slug!: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
}
export class CreateApiKeyDto {
  @IsString() @Length(1, 160) name!: string;
  @IsOptional() @IsUUID() workspaceId?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(40)
  @ArrayUnique()
  @IsEnum(OrgPermission, { each: true })
  scopes!: OrgPermission[];
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) spendLimitCents?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000) rateLimitRpm?: number;
  @IsOptional() @IsDateString() expiresAt?: string;
}
export class SiemSettingsDto {
  @IsIn(["splunk_hec", "datadog", "aws_s3", "webhook"])
  provider!: "splunk_hec" | "datadog" | "aws_s3" | "webhook";
  @IsString() @MaxLength(1024) endpointUrl!: string;
  @IsIn(["JSONL", "CEF", "OCSF"]) format!: "JSONL" | "CEF" | "OCSF";
  @IsString() @MaxLength(2048) authHeader!: string;
  @IsBoolean() enabled!: boolean;
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  events!: string[];
}
export class DepartmentBudgetDto {
  @IsString() @MaxLength(64) id!: string;
  @IsString() @MaxLength(160) department!: string;
  @Min(0) @Max(1e9) monthlyLimitUsd!: number;
  @Min(0) @Max(1e9) currentSpendUsd!: number;
  @Min(0) @Max(100) alertThresholdPct!: number;
  @IsBoolean() hardCap!: boolean;
  @IsInt() @Min(0) rpmLimit!: number;
  @IsInt() @Min(0) tpmLimit!: number;
}
export class EnterpriseSettingsDto {
  @IsIn(["off", "audit", "mask", "block"])
  dlpMode!: "off" | "audit" | "mask" | "block";
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  dlpCategories!: string[];
  @ValidateNested() @Type(() => SiemSettingsDto) siem!: SiemSettingsDto;
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => DepartmentBudgetDto)
  budgets!: DepartmentBudgetDto[];
}
export class PutEnterpriseSettingsDto {
  @IsObject()
  @ValidateNested()
  @Type(() => EnterpriseSettingsDto)
  settings!: EnterpriseSettingsDto;
}
