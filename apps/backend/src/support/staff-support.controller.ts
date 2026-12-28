import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { StaffActor } from "../staff/staff.guard";
import {
  Staff,
  StaffOnly,
  StaffPermission,
} from "../staff/staff-permission.decorator";
import {
  ChangeTicketDto,
  StaffAnswerDto,
  StaffTicketsDto,
} from "./dto/ticket-message.dto";
import { supportDownload } from "./support.controller";
import { SupportService } from "./support.service";

@ApiExcludeController()
@Controller("staff-api/tickets")
@StaffOnly()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class StaffSupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  @StaffPermission("tickets.read")
  list(@Staff() actor: StaffActor, @Query() query: StaffTicketsDto) {
    return this.support.queue(actor, query);
  }

  @Get("files/:id")
  @StaffPermission("tickets.read")
  @Header("X-Content-Type-Options", "nosniff")
  async file(@Param("id", ParseUUIDPipe) id: string) {
    return supportDownload(await this.support.file(id));
  }

  @Get(":id")
  @StaffPermission("tickets.read")
  open(@Param("id", ParseIntPipe) id: number) {
    return this.support.open(id);
  }

  @Post(":id/messages")
  @StaffPermission("tickets.write")
  answer(
    @Staff() actor: StaffActor,
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: StaffAnswerDto,
  ) {
    return this.support.answer(
      actor,
      id,
      dto.message,
      dto.close ?? false,
      dto.files,
    );
  }

  @Patch(":id")
  @StaffPermission("tickets.write")
  change(
    @Staff() actor: StaffActor,
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: ChangeTicketDto,
  ) {
    return this.support.change(actor, id, dto);
  }
}
