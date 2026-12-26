import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
  Request,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import { RemoteService, type RemoteCommand } from "./remote.service";

export class RemotePairDto {
  @IsString()
  @MaxLength(64)
  code!: string;
}

export class RemoteCommandDto {
  @IsString()
  @MaxLength(36)
  id!: string;

  @IsIn(["message", "approve", "reject", "stop"])
  type!: RemoteCommand["type"];

  @IsOptional()
  @IsString()
  @MaxLength(2_000)
  text?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  step?: string;
}

const TOKEN = "x-genyxo-remote";
type Caller = Readonly<{ user: { id: number } }>;

@ApiTags("Desktop remote control")
@ApiBearerAuth()
@UseGuards(AuthGuard("jwt"))
@Throttle({ default: { limit: 120, ttl: 60_000 } })
@Controller("chat/remote")
export class RemoteController {
  constructor(private readonly remote: RemoteService) {}

  @ApiOperation({ summary: "Connect this phone with a one-time code" })
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post(":id/pair")
  pair(
    @Param("id") id: string,
    @Body() body: RemotePairDto,
    @Request() req: Caller,
  ) {
    return this.remote.pair(req.user.id, id, body.code);
  }

  @ApiOperation({ summary: "What the connected computer shows now" })
  @Header("Cache-Control", "private, no-store")
  @Get(":id")
  view(
    @Param("id") id: string,
    @Headers(TOKEN) token: string | undefined,
    @Request() req: Caller,
  ) {
    return this.remote.view(req.user.id, id, token);
  }

  @ApiOperation({ summary: "Send a message or a decision to the computer" })
  @HttpCode(202)
  @Post(":id/commands")
  send(
    @Param("id") id: string,
    @Headers(TOKEN) token: string | undefined,
    @Body() body: RemoteCommandDto,
    @Request() req: Caller,
  ) {
    return this.remote.send(req.user.id, id, token, body);
  }

  @ApiOperation({ summary: "Disconnect this phone" })
  @Delete(":id")
  leave(
    @Param("id") id: string,
    @Headers(TOKEN) token: string | undefined,
    @Request() req: Caller,
  ) {
    return this.remote.leave(req.user.id, id, token);
  }
}
