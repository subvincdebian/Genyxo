import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export const MEETING_LANGUAGES = ["en", "uk", "ru", "es", "de", "fr"] as const;
export type MeetingLanguage = (typeof MEETING_LANGUAGES)[number];

export class MeetingPartDto {
  @IsUUID()
  meeting!: string;

  @IsInt()
  @Min(0)
  @Max(2_000)
  part!: number;

  @IsString()
  @MinLength(16)
  @MaxLength(1_600_000)
  audio!: string;

  @IsString()
  @Matches(/^audio\/[\w.+-]+(;[\w=.,+ -]*)?$/, {
    message: "Unsupported audio type.",
  })
  mimeType!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z]{2,3}(-[A-Za-z0-9]{2,8})*$/)
  language?: string;
}

export class MeetingSummaryDto {
  @IsString()
  @Length(1, 400_000)
  text!: string;

  @IsIn(MEETING_LANGUAGES)
  language!: MeetingLanguage;
}
