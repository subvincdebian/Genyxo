import { IsIn, IsOptional, IsString, Length, MaxLength } from "class-validator";
import { TEXT_ACTIONS, type TextAction } from "./text-help.service";

export class TextHelpDto {
  @IsString()
  @Length(1, 20_000)
  text!: string;

  @IsIn(TEXT_ACTIONS)
  action!: TextAction;

  @IsIn(["en", "uk", "ru", "es", "de", "fr"])
  language!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  instruction?: string;
}
