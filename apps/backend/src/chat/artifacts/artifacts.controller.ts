import {
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Query,
  Request,
  Res,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { FastifyReply } from "fastify";
import { isArtifactKind } from "./artifact-kinds";
import { ArtifactsService } from "./artifacts.service";

@ApiTags("Chat files")
@ApiBearerAuth()
@UseGuards(AuthGuard("jwt"))
@Throttle({ default: { limit: 30, ttl: 60_000 } })
@Controller("chat/artifacts")
export class ArtifactsController {
  constructor(private readonly artifacts: ArtifactsService) {}

  @Get(":kind/:id")
  async file(
    @Param("kind") kind: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("format") format: string | undefined,
    @Request() req: { user: { id: number } },
    @Res() reply: FastifyReply,
  ) {
    if (!isArtifactKind(kind)) throw new NotFoundException("File not found");
    const file = await this.artifacts.export(
      req.user.id,
      id.toLowerCase(),
      format || "pdf",
    );
    return reply
      .header("Content-Type", file.mime)
      .header(
        "Content-Disposition",
        `attachment; filename="${file.name.replace(/[^\w.\- ()]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      )
      .header("Cache-Control", "private, no-store")
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "default-src 'none'; sandbox")
      .send(file.data);
  }
}
