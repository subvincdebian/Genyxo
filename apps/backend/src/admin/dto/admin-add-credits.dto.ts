import { IsInt, Max, Min } from "class-validator";

export class AdminAddCreditsDto {
  @IsInt()
  @Min(1)
  userId!: number;

  @IsInt()
  @Min(1)
  @Max(1_000_000)
  amount!: number;
}
