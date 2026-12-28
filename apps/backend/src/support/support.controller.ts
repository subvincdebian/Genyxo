import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Request,
  StreamableFile,
  UseGuards,
  Header,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { LimitPerUser } from "../common/limits/user-limit.interceptor";
import { CreateTicketDto } from "./dto/create-ticket.dto";
import { MyTicketsDto, TicketMessageDto } from "./dto/ticket-message.dto";
import type { SupportFile } from "./support-message.entity";
import { SupportService } from "./support.service";

interface SignedIn {
  user: { id: number };
}

export const supportDownload = (
  file: Pick<SupportFile, "name" | "mimeType" | "data">,
) =>
  new StreamableFile(file.data, {
    type: file.mimeType.startsWith("image/")
      ? file.mimeType
      : "application/octet-stream",
    disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
  });

@ApiTags("Support")
@ApiBearerAuth("JWT-auth")
@Controller("support")
@UseGuards(AuthGuard("jwt"))
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @ApiOperation({ summary: "Create support ticket" })
  @LimitPerUser({ name: "support", minute: 3, day: 20 })
  @Post("create")
  createTicket(@Request() req: SignedIn, @Body() dto: CreateTicketDto) {
    return this.support.create(
      req.user.id,
      dto.subject,
      dto.message,
      dto.priority,
      dto.files,
    );
  }

  @Get("my-tickets")
  getMyTickets(@Request() req: SignedIn) {
    return this.support.getUserTickets(req.user.id);
  }

  @ApiOperation({ summary: "Search the user's support requests" })
  @Get("tickets")
  tickets(@Request() req: SignedIn, @Query() query: MyTicketsDto) {
    return this.support.mine(req.user.id, query);
  }

  @ApiOperation({ summary: "Read one support conversation" })
  @Get("tickets/:id")
  conversation(
    @Request() req: SignedIn,
    @Param("id", ParseIntPipe) id: number,
  ) {
    return this.support.conversation(req.user.id, id);
  }

  @ApiOperation({ summary: "Reply in a support conversation" })
  @LimitPerUser({ name: "support-reply", minute: 6, day: 100 })
  @Post("tickets/:id/messages")
  reply(
    @Request() req: SignedIn,
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: TicketMessageDto,
  ) {
    return this.support.reply(req.user.id, id, dto.message, dto.files);
  }

  @Post("tickets/:id/close")
  @HttpCode(200)
  close(@Request() req: SignedIn, @Param("id", ParseIntPipe) id: number) {
    return this.support.setOpen(req.user.id, id, false);
  }

  @LimitPerUser({ name: "support-reply", minute: 6, day: 100 })
  @Post("tickets/:id/reopen")
  @HttpCode(200)
  reopen(@Request() req: SignedIn, @Param("id", ParseIntPipe) id: number) {
    return this.support.setOpen(req.user.id, id, true);
  }

  @Get("files/:id")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async file(@Request() req: SignedIn, @Param("id", ParseUUIDPipe) id: string) {
    return supportDownload(await this.support.file(id, req.user.id));
  }
}
