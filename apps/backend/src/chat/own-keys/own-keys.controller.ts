import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Request,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";
import { OwnKeysService } from "./own-keys.service";
import { OWN_PROVIDERS, type OwnProvider } from "./own-models";

type AuthRequest = { user: { id: number } };

export class OwnProviderDto {
  @IsIn(OWN_PROVIDERS)
  provider!: OwnProvider;
}

export class SaveOwnKeyDto {
  @IsString()
  @MaxLength(500)
  apiKey!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  models?: string[];
}

@ApiTags("Own API keys")
@ApiBearerAuth("JWT-auth")
@UseGuards(AuthGuard("jwt"))
@Controller("chat/workspace/own-keys")
export class OwnKeysController {
  constructor(private readonly keys: OwnKeysService) {}

  @Get()
  list(@Request() req: AuthRequest) {
    return this.keys.list(req.user.id);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(":provider")
  save(
    @Request() req: AuthRequest,
    @Param() { provider }: OwnProviderDto,
    @Body() body: SaveOwnKeyDto,
  ) {
    return this.keys.save(req.user.id, provider, body.apiKey, body);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(":provider/refresh")
  refresh(@Request() req: AuthRequest, @Param() { provider }: OwnProviderDto) {
    return this.keys.refresh(req.user.id, provider);
  }

  @Delete(":provider")
  remove(@Request() req: AuthRequest, @Param() { provider }: OwnProviderDto) {
    return this.keys.remove(req.user.id, provider);
  }
}
