import {
  Controller,
  Post,
  Get,
  Body,
  UseGuards,
  Request,
  Query,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Role } from "../users/role.enum";
import { Roles } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import { LimitPerUser } from "../common/limits/user-limit.interceptor";
import { SupportService } from "./support.service";
import { CreateTicketDto } from "./dto/create-ticket.dto";
import { ResolveTicketDto } from "./dto/resolve-ticket.dto";
import { PaginationQueryDto } from "../common/dto/pagination-query.dto";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";

@ApiTags("Support")
@ApiBearerAuth("JWT-auth")
@Controller("support")
@UseGuards(AuthGuard("jwt"))
export class SupportController {
  constructor(private supportService: SupportService) {}

  @ApiOperation({ summary: "Create support ticket" })
  @LimitPerUser({ name: "support", minute: 3, day: 20 })
  @Post("create")
  async createTicket(@Request() req, @Body() dto: CreateTicketDto) {
    return this.supportService.create(
      req.user.id,
      dto.subject,
      dto.message,
      dto.priority,
    );
  }

  @Get("my-tickets")
  async getMyTickets(@Request() req) {
    return this.supportService.getUserTickets(req.user.id);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @Get("admin/all")
  async getAllTickets(@Query() paginationQuery: PaginationQueryDto) {
    return this.supportService.getAllTickets(paginationQuery);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @Post("admin/resolve")
  async resolveTicket(@Request() req, @Body() dto: ResolveTicketDto) {
    return this.supportService.resolveTicket(
      dto.ticketId,
      dto.response,
      req.user?.id,
      {
        ipAddress: req.ip || null,
        userAgent: req.headers?.["user-agent"]
          ? String(req.headers["user-agent"]).slice(0, 512)
          : null,
      },
    );
  }
}
