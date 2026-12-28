import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBase64,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { MAX_SUPPORT_FILES } from "../support-files";
import { TicketPriority, TicketStatus } from "../support.entity";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

export class SupportUploadDto {
  @IsString()
  @Length(1, 200)
  name!: string;

  @IsBase64()
  @MaxLength(1_900_000)
  data!: string;
}

export class TicketFilesDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_SUPPORT_FILES)
  @ValidateNested({ each: true })
  @Type(() => SupportUploadDto)
  files?: SupportUploadDto[];
}

export class TicketMessageDto extends TicketFilesDto {
  @IsString()
  @Transform(trimmed)
  @Length(1, 5000)
  message!: string;
}

export class StaffAnswerDto extends TicketMessageDto {
  @IsOptional()
  @IsBoolean()
  close?: boolean;
}

export class MyTicketsDto {
  @IsOptional()
  @IsString()
  @Transform(trimmed)
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsEnum(TicketStatus)
  status?: TicketStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  before?: number;
}

export class StaffTicketsDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @Transform(trimmed)
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsEnum(TicketStatus)
  status?: TicketStatus;

  @IsOptional()
  @IsEnum(TicketPriority)
  priority?: TicketPriority;

  @IsOptional()
  @IsIn(["me", "none"])
  assignee?: "me" | "none";

  @IsOptional()
  @IsIn(["updated", "newest", "oldest", "priority"])
  sort?: "updated" | "newest" | "oldest" | "priority";
}

export class ChangeTicketDto {
  @IsOptional()
  @IsEnum(TicketStatus)
  status?: TicketStatus;

  @IsOptional()
  @IsEnum(TicketPriority)
  priority?: TicketPriority;

  @IsOptional()
  @ValidateIf((_object, value) => value !== null)
  @IsInt()
  @Min(1)
  assigneeId?: number | null;
}
