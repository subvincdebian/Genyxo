import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Put,
  Request,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { DraftPlaceDto, OpenChatDto, SaveDraftDto } from "./handoff.dto";
import { HandoffService } from "./handoff.service";

type Caller = Readonly<{ user: { id: number } }>;

@ApiTags("Continue on another device")
@ApiBearerAuth()
@UseGuards(AuthGuard("jwt"))
@Throttle({ default: { limit: 120, ttl: 60_000 } })
@Controller("chat/handoff")
export class HandoffController {
  constructor(private readonly handoff: HandoffService) {}

  @ApiOperation({ summary: "The last open chat and unsent drafts" })
  @Get()
  get(@Request() req: Caller) {
    return this.handoff.get(req.user.id);
  }

  @ApiOperation({ summary: "Remember the open chat" })
  @Put("open")
  open(@Request() req: Caller, @Body() body: OpenChatDto) {
    return this.handoff.open(req.user.id, body);
  }

  @ApiOperation({ summary: "Save an unsent draft with its files" })
  @Put("draft")
  save(@Request() req: Caller, @Body() body: SaveDraftDto) {
    return this.handoff.save(req.user.id, body);
  }

  @ApiOperation({ summary: "Files of one draft" })
  @Get("draft/:place/files")
  files(@Request() req: Caller, @Param() { place }: DraftPlaceDto) {
    return this.handoff.files(req.user.id, place);
  }

  @ApiOperation({ summary: "Delete every draft and the open chat mark" })
  @Delete()
  clear(@Request() req: Caller) {
    return this.handoff.clear(req.user.id);
  }
}
