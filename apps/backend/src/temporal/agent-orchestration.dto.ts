import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export class StartAgentRunBody {
  @IsString() @Length(1, 16_000) prompt!: string;
  @IsOptional() @IsString() @MaxLength(120) model?: string;
  @IsOptional() @IsInt() @Min(1) conversationId?: number;
  @IsOptional() @IsInt() @Min(1) @Max(24) maxSteps?: number;
  @IsOptional() @IsInt() @Min(1024) @Max(200_000) maxTokens?: number;
  @IsOptional() @IsInt() @Min(1) @Max(4) maxParallelSubAgents?: number;
  @IsOptional() @IsBoolean() computerUseEnabled?: boolean;
  @IsOptional() @IsBoolean() orchestrationEnabled?: boolean;
  @IsOptional() @IsBoolean() subAgentsEnabled?: boolean;
}
export class AgentDecisionBody {
  @IsString() @Length(1, 200) toolCallId!: string;
  @IsBoolean() approved!: boolean;
  @IsOptional() @IsString() @MaxLength(1000) reason?: string;
}
export class ScratchpadBody {
  @Matches(/^[\p{L}\p{N} _.-]{1,80}$/u) key!: string;
  @IsString() @MaxLength(16_000) value!: string;
  @IsOptional() @IsString() @MaxLength(400) summary?: string;
}
