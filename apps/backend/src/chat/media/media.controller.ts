import {
  Controller,
  Get,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsOptional, IsString } from "class-validator";
import { mediaLinkValid } from "./media-link";
import { MediaService } from "./media.service";

const INLINE_TYPES =
  /^(image\/(png|jpeg|webp|gif)|audio\/(wav|x-wav|mpeg|mp3|ogg|webm|aac|mp4)|video\/(mp4|webm|quicktime))$/;

class MediaQuery {
  @IsOptional()
  @IsString()
  until?: string;

  @IsOptional()
  @IsString()
  key?: string;
}

interface Viewer {
  user?: { id: number } | null;
}

@Injectable()
class MaybeSignedIn extends AuthGuard("jwt") {
  handleRequest<User>(_error: unknown, user: User) {
    return (user || null) as User;
  }
}

/**
 * Generated media for its owner (the session cookie travels with <img>,
 * <audio> and <video>) or for anyone holding a signed link that expires.
 */
@ApiTags("Chat media")
@UseGuards(MaybeSignedIn)
@Throttle({ default: { limit: 240, ttl: 60_000 } })
@Controller("chat/media")
export class MediaController {
  constructor(private readonly media: MediaService) {}

  private async allow(id: string, query: MediaQuery, request: Viewer) {
    const owner = await this.media.owner(id);
    if (
      owner === null ||
      (request.user?.id !== owner &&
        !mediaLinkValid(id, owner, query.until, query.key))
    )
      throw new NotFoundException("Media not found");
  }

  @Get(":id/status")
  async status(
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: MediaQuery,
    @Req() request: Viewer,
  ) {
    await this.allow(id, query, request);
    return this.media.status(id);
  }

  @Get(":id")
  async file(
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: MediaQuery,
    @Req() request: Viewer,
    @Res() reply: any,
  ) {
    await this.allow(id, query, request);
    const file = await this.media.file(id);
    const inline = INLINE_TYPES.test(file.mimeType);
    return reply
      .header(
        "Content-Type",
        inline ? file.mimeType : "application/octet-stream",
      )
      .header(
        "Content-Disposition",
        `${inline ? "inline" : "attachment"}${
          file.fileName
            ? `; filename="${file.fileName.replace(/[^\w.\- ()]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`
            : ""
        }`,
      )
      .header("Cache-Control", "private, max-age=3600")
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "default-src 'none'; sandbox")
      .send(file.data);
  }
}
