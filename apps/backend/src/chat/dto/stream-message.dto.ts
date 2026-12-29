import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { ApiProperty } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ARTIFACT_KINDS, type ArtifactKind } from "../artifacts/artifact-kinds";
import { SendMessageDto } from "./send-message.dto";

const LANGUAGE_TAG = /^[a-zA-Z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** Where the user is, shared on the Maps page for nearby questions. */
export class SharedLocationDto {
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat!: number;

  @IsNumber()
  @Min(-180)
  @Max(180)
  lng!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100_000)
  accuracy?: number;
}

/** A place the user picked on the map and mentioned with "@". */
export class PinnedPlaceDto {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsNumber()
  @Min(-90)
  @Max(90)
  lat!: number;

  @IsNumber()
  @Min(-180)
  @Max(180)
  lng!: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  address?: string;
}

export class StreamMessageDto extends SendMessageDto {
  /** The message was spoken in voice mode, so the reply is read aloud. */
  @IsOptional()
  @IsBoolean()
  voice?: boolean;

  /** Language the speech was recognised in. */
  @IsOptional()
  @IsString()
  @Matches(LANGUAGE_TAG)
  language?: string;

  /** navigator.languages, most preferred first. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsString({ each: true })
  @Matches(LANGUAGE_TAG, { each: true })
  locales?: string[];

  /** Shared on the Maps page: enables the built-in map tools for this turn. */
  @IsOptional()
  @ValidateNested()
  @Type(() => SharedLocationDto)
  location?: SharedLocationDto;

  /** "+" menu modes: always search the web, run Deep research, or work as an agent. */
  @IsOptional()
  @IsIn(["search", "research", "agent"])
  mode?: "search" | "research" | "agent";

  /** The file open beside this chat. */
  @IsOptional()
  @IsUUID()
  artifactId?: string;

  /** A new blank file is open beside this chat. */
  @IsOptional()
  @IsIn(ARTIFACT_KINDS)
  artifactKind?: ArtifactKind;

  /** Auto mode: cheaper, balanced or best quality. */
  @IsOptional()
  @IsIn(["economy", "balanced", "quality"])
  routePreference?: "economy" | "balanced" | "quality";

  /** Map places mentioned in the message, with their address and coordinates. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => PinnedPlaceDto)
  pinnedPlaces?: PinnedPlaceDto[];
}

export class RoutePreviewFileDto {
  @IsString()
  @MaxLength(100)
  mime_type!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;
}

/** What the composer knows while the user types, to preview Auto's pick. */
export class RoutePreviewDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  message?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => RoutePreviewFileDto)
  files?: RoutePreviewFileDto[];

  @IsOptional()
  @IsIn(["search", "research"])
  mode?: "search" | "research";

  @IsOptional()
  @IsIn(["economy", "balanced", "quality"])
  preference?: "economy" | "balanced" | "quality";
}

export class FactCheckDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  model?: string;

  /** Compare with the chat's documents, the web, or both. */
  @IsOptional()
  @IsIn(["web", "documents", "both"])
  scope?: "web" | "documents" | "both";
}

/** A question about the user's earlier chats. */
export class RecallDto {
  @IsString()
  @MaxLength(500)
  question!: string;
}

/** A code block from an answer, run in the isolated sandbox. */
export class RunSnippetDto {
  @IsIn(["python"])
  language!: "python";

  @IsString()
  @MaxLength(20_000)
  code!: string;
}

/** Rewrite one part of an answer in place. */
export class RateAnswerDto {
  @ApiProperty({ enum: ["like", "dislike"], nullable: true })
  @ValidateIf((_, value) => value !== null)
  @IsIn(["like", "dislike"])
  rating!: "like" | "dislike" | null;
}

export class ReviseAnswerDto {
  /** The text the user selected, as shown on screen. */
  @IsString()
  @MaxLength(6000)
  selection!: string;

  @IsString()
  @MaxLength(500)
  instruction!: string;
}
