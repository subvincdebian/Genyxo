import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBase64,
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
  ValidateNested,
} from "class-validator";
import { DEVICES, type DeviceKind } from "./handoff.entity";

export const PLACE = /^(new|[1-9]\d{0,9})$/;

class DeviceDto {
  @IsUUID()
  deviceId!: string;

  @IsIn(DEVICES)
  device!: DeviceKind;
}

export class OpenChatDto extends DeviceDto {
  @IsInt()
  @Min(1)
  conversationId!: number;
}

export class DraftFileDto {
  @IsString()
  @Length(1, 255)
  name!: string;

  @IsString()
  @MaxLength(120)
  mimeType!: string;

  @IsInt()
  @Min(1)
  @Max(1_500_000)
  size!: number;

  @IsBase64()
  data!: string;
}

export class SaveDraftDto extends DeviceDto {
  @Matches(PLACE)
  place!: string;

  @IsString()
  @MaxLength(20_000)
  text!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => DraftFileDto)
  files?: DraftFileDto[];
}

export class DraftPlaceDto {
  @Matches(PLACE)
  place!: string;
}
