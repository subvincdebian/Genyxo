import { Type } from "class-transformer";
import {
  Allow,
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

export class ConfigureOidcDto {
  @IsUrl({ protocols: ["https"], require_protocol: true })
  @MaxLength(512)
  issuer!: string;
  @IsString() @Length(1, 255) clientId!: string;
  @IsString() @Length(8, 1024) clientSecret!: string;
}
export class ScimTokenDto {
  @IsString() @Length(1, 160) name!: string;
}
export class ScimPageDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) startIndex?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(200) count?: number;
  @IsOptional() @IsString() @MaxLength(400) filter?: string;
}
class ScimRoleDto {
  @IsString() @MaxLength(64) value!: string;
  @Allow() display?: unknown;
  @Allow() primary?: unknown;
  @Allow() type?: unknown;
}
export class ScimUserDto {
  @IsString() @Length(3, 254) userName!: string;
  @IsOptional() @IsString() @MaxLength(255) externalId?: string;
  @Allow() active?: unknown;
  @IsOptional() @IsString() @MaxLength(255) displayName?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ScimRoleDto)
  roles?: ScimRoleDto[];
  @Allow() schemas?: unknown;
  @Allow() id?: unknown;
  @Allow() meta?: unknown;
  @Allow() name?: unknown;
  @Allow() emails?: unknown;
  @Allow() groups?: unknown;
  @Allow() locale?: unknown;
  @Allow() title?: unknown;
  @Allow() phoneNumbers?: unknown;
  @Allow() addresses?: unknown;
  @Allow() preferredLanguage?: unknown;
  @Allow() password?: unknown;
}
class ScimOperationDto {
  @IsString() @MaxLength(16) op!: string;
  @IsOptional() @IsString() @MaxLength(255) path?: string;
  @Allow() value?: unknown;
}
export class ScimPatchDto {
  @Allow() schemas?: unknown;
  @Allow() active?: unknown;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ScimOperationDto)
  Operations?: ScimOperationDto[];
}
