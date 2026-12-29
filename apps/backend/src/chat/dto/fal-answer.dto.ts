import {
  Allow,
  IsOptional,
  IsString,
  Length,
  MaxLength,
} from "class-validator";

export class FalAnswerDto {
  @IsString() @Length(1, 128) request_id!: string;
  @IsOptional() @IsString() @MaxLength(32) status?: string;
  @IsOptional() @IsString() @MaxLength(128) gateway_request_id?: string;
  @Allow() payload?: unknown;
  @Allow() error?: unknown;
  @Allow() payload_error?: unknown;
}

export function videoAddress(payload: unknown) {
  const video = (payload as { video?: { url?: unknown } } | null)?.video;
  const url = typeof video?.url === "string" ? video.url : "";
  return /^https:\/\/[^\s"<>]{1,2000}$/.test(url) ? url : null;
}
