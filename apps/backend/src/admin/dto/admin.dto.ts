import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { TransactionStatus } from "../../transactions/transaction.entity";

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;
const yesNo = ({ obj, key }: { obj: Record<string, unknown>; key: string }) =>
  obj[key] === "true" || obj[key] === true
    ? true
    : obj[key] === "false" || obj[key] === false
      ? false
      : obj[key];

export const USER_SORTS = ["newest", "oldest", "balance", "name"] as const;
export const PAYMENT_SORTS = ["newest", "oldest", "amount"] as const;

export class UsersQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @Transform(trimmed)
  @MaxLength(120)
  q?: string;

  @IsOptional()
  @IsIn(["user", "staff"])
  role?: "user" | "staff";

  @IsOptional()
  @Transform(yesNo)
  @IsBoolean()
  verified?: boolean;

  @IsOptional()
  @Transform(yesNo)
  @IsBoolean()
  paying?: boolean;

  @IsOptional()
  @Transform(yesNo)
  @IsBoolean()
  blocked?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  activeDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minBalance?: number;

  @IsOptional()
  @IsIn(USER_SORTS)
  sort?: (typeof USER_SORTS)[number];
}

export class PaymentsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @Transform(trimmed)
  @MaxLength(120)
  q?: string;

  @IsOptional()
  @IsEnum(TransactionStatus)
  status?: TransactionStatus;

  @IsOptional()
  @IsIn(["purchase", "gift", "spend", "refund"])
  kind?: "purchase" | "gift" | "spend" | "refund";

  @IsOptional()
  @IsDateString({ strict: true })
  from?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  to?: string;

  @IsOptional()
  @IsIn(PAYMENT_SORTS)
  sort?: (typeof PAYMENT_SORTS)[number];
}

export class SearchDto {
  @IsString()
  @Transform(trimmed)
  @MaxLength(120)
  q!: string;
}

export class PaymentDecisionDto {
  @IsInt()
  @Min(1)
  txId!: number;
}

export class SpendLimitsDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  serviceUsd!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  accountUsd!: number;
}
