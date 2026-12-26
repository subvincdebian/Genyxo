import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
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
  IsIn,
} from "class-validator";
import { Type } from "class-transformer";
import { SkillsService } from "./skills.service";

type AuthRequest = { user: { id: number } };

export class SkillCatalogDto {
  @IsOptional()
  @IsIn(["popular", "trending", "official"])
  view?: "popular" | "trending" | "official";

  @IsOptional()
  @IsString()
  @MaxLength(100)
  query?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(400)
  page?: number;
}
export class SkillDetailDto {
  @IsOptional()
  @IsString()
  @Length(3, 600)
  id?: string;

  @IsOptional()
  @IsString()
  @Length(3, 600)
  link?: string;
}
export class InstallSkillDto {
  @IsString()
  @Length(3, 600)
  id!: string;

  @Matches(/^[\da-f]{64}$/)
  hash!: string;

  @IsOptional()
  @IsBoolean()
  accepted?: boolean;
}
export class EnableSkillDto {
  @IsString()
  @Length(3, 600)
  id!: string;

  @IsBoolean()
  enabled!: boolean;
}
export class RemoveSkillDto {
  @IsString()
  @Length(3, 600)
  id!: string;
}

@ApiTags("Skills")
@ApiBearerAuth("JWT-auth")
@UseGuards(AuthGuard("jwt"))
@Controller("chat/workspace/skills")
export class SkillsController {
  constructor(private readonly skills: SkillsService) {}

  @Get()
  async installed(@Request() req: AuthRequest) {
    return { items: await this.skills.installed(req.user.id) };
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get("catalog")
  catalog(@Request() req: AuthRequest, @Query() query: SkillCatalogDto) {
    return this.skills.catalog(req.user.id, { ...query });
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get("item")
  detail(@Request() req: AuthRequest, @Query() query: SkillDetailDto) {
    return this.skills.detail(req.user.id, query);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post()
  install(@Request() req: AuthRequest, @Body() body: InstallSkillDto) {
    return this.skills.install(req.user.id, body);
  }

  @Patch()
  enable(@Request() req: AuthRequest, @Body() body: EnableSkillDto) {
    return this.skills.setEnabled(req.user.id, body.id, body.enabled);
  }

  @Delete()
  remove(@Request() req: AuthRequest, @Query() query: RemoveSkillDto) {
    return this.skills.remove(req.user.id, query.id);
  }
}
