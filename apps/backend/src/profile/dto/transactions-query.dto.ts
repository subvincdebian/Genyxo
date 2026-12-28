import { IsEnum, IsOptional } from "class-validator";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { TransactionType } from "../../transactions/transaction.entity";
import { ApiPropertyOptional } from "@nestjs/swagger";

export class TransactionsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(TransactionType)
  @ApiPropertyOptional({ enum: TransactionType })
  type?: TransactionType;
}
