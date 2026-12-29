import { StorageQuota } from "../../common/limits/storage-quota.service";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { randomUUID } from "node:crypto";
import { In, IsNull, Not, type EntityManager, type Repository } from "typeorm";
import { Conversation } from "../conversation.entity";
import { DESKTOP_FILE, MEDIA_URL_PREFIX } from "../library-files";
import { ChatLibraryItem } from "../library-item.entity";
import { GeneratedMedia } from "../media/generated-media.entity";
import { ChatArtifact, ChatArtifactVersion } from "./artifact.entity";
import {
  ARTIFACT_FORMATS,
  artifactName,
  artifactUrl,
  cleanTitle,
  isArtifactFormat,
  isArtifactKind,
  MAX_ARTIFACT_CHARS,
  titleFrom,
  type ArtifactAuthor,
  type ArtifactFormat,
  type ArtifactKind,
} from "./artifact-kinds";
import type { ArtifactCard, OpenArtifact } from "./artifact-prompt";
import { applyPatch, unwrap, type ArtifactTarget } from "./artifact-stream";
import { pictureSize } from "./render/image-size";
import { readDocument } from "./render/document-model";
import { renderDocx } from "./render/docx";
import { renderPdf } from "./render/pdf";
import { renderPptx } from "./render/pptx";
import { renderSlidesPdf } from "./render/slides-pdf";
import { renderCsv, renderXlsx } from "./render/xlsx";
import {
  renderScenePdf,
  renderSceneSvg,
  scenePictures,
  scenesOf,
} from "./render/scene";
import { parseBook } from "@genyxo/contracts";
import { parseDeck } from "@genyxo/contracts";

const MERGE_WINDOW = 10 * 60_000;
const MAX_VERSIONS = 60;
const MAX_OPEN = 6;
const FALLBACK_TITLE = "Untitled";
const MIME: Readonly<Record<ArtifactFormat, string>> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  md: "text/markdown; charset=utf-8",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv; charset=utf-8",
  svg: "image/svg+xml",
};

export type ArtifactInput = Readonly<{
  id?: unknown;
  kind?: unknown;
  title?: unknown;
  content?: unknown;
  revision?: unknown;
  conversationId?: unknown;
}>;

@Injectable()
export class ArtifactsService {
  constructor(
    @InjectRepository(ChatArtifact)
    private readonly artifacts: Repository<ChatArtifact>,
    @InjectRepository(ChatArtifactVersion)
    private readonly versionRows: Repository<ChatArtifactVersion>,
    @InjectRepository(Conversation)
    private readonly conversations: Repository<Conversation>,
    @InjectRepository(GeneratedMedia)
    private readonly media: Repository<GeneratedMedia>,
    @Optional() private readonly quota?: StorageQuota,
  ) {}

  private async owned(userId: number, id: unknown) {
    const row =
      typeof id === "string"
        ? await this.artifacts.findOne({ where: { id, userId } })
        : null;
    if (!row) throw new NotFoundException("File not found");
    return row;
  }

  private view(row: ChatArtifact) {
    const { id, kind, title, content, revision, author } = row;
    const { conversationId, createdAt, updatedAt } = row;
    return {
      id,
      kind,
      title,
      content,
      revision,
      author,
      conversationId,
      createdAt,
      updatedAt,
    };
  }

  async get(userId: number, id: unknown) {
    return this.view(await this.owned(userId, id));
  }

  async save(userId: number, input: ArtifactInput) {
    const { title, content } = input;
    if (typeof content !== "string" || content.length > MAX_ARTIFACT_CHARS)
      throw new BadRequestException("The file is too large");
    if (title !== undefined && typeof title !== "string")
      throw new BadRequestException("Invalid title");
    if (input.id === undefined) {
      if (!isArtifactKind(input.kind))
        throw new BadRequestException("Unknown kind of file");
      return this.view(
        await this.create(userId, {
          kind: input.kind,
          title: title ?? "",
          content,
          author: "user",
          conversationId: await this.chatOf(userId, input.conversationId),
        }),
      );
    }
    const row = await this.owned(userId, input.id);
    if (!Number.isSafeInteger(input.revision))
      throw new BadRequestException("The revision is required");
    if (input.revision !== row.revision)
      throw new ConflictException("The file was changed elsewhere");
    return this.view(
      await this.write(row, {
        title: title ?? row.title,
        content,
        author: "user",
      }),
    );
  }

  private async chatOf(userId: number, id: unknown): Promise<number | null> {
    if (id === undefined || id === null) return null;
    const chat = Number.isSafeInteger(id)
      ? await this.conversations.findOne({
          where: { id: id as number, userId },
          select: { id: true },
        })
      : null;
    if (!chat) throw new NotFoundException("Chat not found");
    return chat.id;
  }

  private async create(
    userId: number,
    input: Readonly<{
      kind: ArtifactKind;
      title: string;
      content: string;
      author: ArtifactAuthor;
      conversationId: number | null;
    }>,
  ) {
    const title =
      cleanTitle(input.title) || titleFrom(input.content) || FALLBACK_TITLE;
    return this.artifacts.manager.transaction(async (manager) => {
      const id = randomUUID();
      await manager.getRepository(ChatArtifact).insert({
        id,
        userId,
        kind: input.kind,
        title,
        content: input.content,
        revision: 1,
        author: input.author,
        conversationId: input.conversationId,
      });
      await manager.getRepository(ChatArtifactVersion).insert({
        artifactId: id,
        userId,
        revision: 1,
        title,
        content: input.content,
        author: input.author,
      });
      await manager.getRepository(ChatLibraryItem).insert({
        userId,
        name: artifactName(input.kind, title),
        type: "document",
        url: artifactUrl(input.kind, id),
        content: null,
        conversationId: input.conversationId,
        isFavorite: false,
        folderId: null,
        sourceMessageId: null,
      });
      return manager
        .getRepository(ChatArtifact)
        .findOneOrFail({ where: { id, userId } });
    });
  }

  private async write(
    row: ChatArtifact,
    input: Readonly<{ title: string; content: string; author: ArtifactAuthor }>,
  ) {
    const title = cleanTitle(input.title) || row.title;
    if (title === row.title && input.content === row.content) return row;
    return this.artifacts.manager.transaction(async (manager) => {
      const artifacts = manager.getRepository(ChatArtifact);
      const revision = row.revision + 1;
      const changed = await artifacts.update(
        { id: row.id, userId: row.userId, revision: row.revision },
        { title, content: input.content, author: input.author, revision },
      );
      if (!changed.affected)
        throw new ConflictException("The file was changed elsewhere");
      await this.remember(manager, row, { ...input, title, revision });
      if (title !== row.title)
        await manager
          .getRepository(ChatLibraryItem)
          .update(
            { userId: row.userId, url: artifactUrl(row.kind, row.id) },
            { name: artifactName(row.kind, title) },
          );
      return artifacts.findOneOrFail({
        where: { id: row.id, userId: row.userId },
      });
    });
  }

  private async remember(
    manager: EntityManager,
    row: ChatArtifact,
    next: Readonly<{
      title: string;
      content: string;
      author: ArtifactAuthor;
      revision: number;
    }>,
  ) {
    const versions = manager.getRepository(ChatArtifactVersion);
    const last = await versions.findOne({
      where: { artifactId: row.id, revision: row.revision },
      select: { id: true, author: true, createdAt: true },
    });
    const { title, content, author, revision } = next;
    if (
      last &&
      author === "user" &&
      last.author === "user" &&
      Date.now() - last.createdAt.getTime() < MERGE_WINDOW
    ) {
      await versions.update({ id: last.id }, { title, content, revision });
      return;
    }
    await versions.insert({
      artifactId: row.id,
      userId: row.userId,
      revision,
      title,
      content,
      author,
    });
    const old = await versions.find({
      where: { artifactId: row.id },
      select: { id: true },
      order: { revision: "DESC" },
      skip: MAX_VERSIONS,
      take: 20,
    });
    if (old.length) await versions.delete({ id: In(old.map(({ id }) => id)) });
  }

  async versions(userId: number, id: unknown) {
    const { id: artifactId, revision } = await this.owned(userId, id);
    const items = await this.versionRows.find({
      where: { artifactId, userId },
      select: { revision: true, title: true, author: true, createdAt: true },
      order: { revision: "DESC" },
    });
    return { revision, items };
  }

  async version(userId: number, id: unknown, revision: unknown) {
    const { id: artifactId } = await this.owned(userId, id);
    const row = Number.isSafeInteger(revision)
      ? await this.versionRows.findOne({
          where: { artifactId, userId, revision: revision as number },
        })
      : null;
    if (!row) throw new NotFoundException("Version not found");
    return {
      revision: row.revision,
      title: row.title,
      content: row.content,
      author: row.author,
      createdAt: row.createdAt,
    };
  }

  async rename(userId: number, id: unknown, name: string) {
    const row = await this.owned(userId, id);
    await this.write(row, {
      title: name.replace(
        new RegExp(`\\.${ARTIFACT_FORMATS[row.kind][0]}$`, "i"),
        "",
      ),
      content: row.content,
      author: "user",
    });
  }

  async remove(userId: number, id: unknown) {
    const row = await this.owned(userId, id);
    await this.setDeleted(row, new Date());
    return { success: true };
  }

  async restore(userId: number, id: string) {
    const row = await this.trashed(userId, id);
    if (row) await this.setDeleted(row, null);
  }

  async purge(userId: number, id: string) {
    const row = await this.trashed(userId, id);
    if (!row) return;
    await this.artifacts.manager.transaction(async (manager) => {
      await manager
        .getRepository(ChatArtifactVersion)
        .delete({ artifactId: row.id, userId });
      await manager.getRepository(ChatArtifact).delete({ id: row.id, userId });
      await manager
        .getRepository(ChatLibraryItem)
        .delete({ userId, url: artifactUrl(row.kind, row.id) });
    });
  }

  private trashed(userId: number, id: string) {
    return this.artifacts.findOne({
      where: { id, userId, deletedAt: Not(IsNull()) },
      withDeleted: true,
    });
  }

  private setDeleted(row: ChatArtifact, deletedAt: Date | null) {
    return this.artifacts.manager.transaction(async (manager) => {
      await manager
        .getRepository(ChatArtifact)
        .update(
          { id: row.id, userId: row.userId },
          { deletedAt, updatedAt: row.updatedAt },
        );
      await manager
        .getRepository(ChatLibraryItem)
        .update(
          { userId: row.userId, url: artifactUrl(row.kind, row.id) },
          { deletedAt },
        );
    });
  }

  async contents(userId: number, ids: readonly string[]) {
    const rows = ids.length
      ? await this.artifacts.find({
          where: { userId, id: In([...ids]) },
          select: { id: true, content: true },
        })
      : [];
    return new Map(rows.map((row) => [row.id, row.content]));
  }

  async addImage(userId: number, input: Readonly<{ data?: unknown }>) {
    const { data } = input;
    const bytes =
      typeof data === "string" && /^[A-Za-z0-9+/]+={0,2}$/.test(data)
        ? Buffer.from(data, "base64")
        : null;
    const size = bytes && pictureSize(bytes);
    if (!bytes || !size) throw new BadRequestException("Unsupported image");
    await this.quota?.reserve(userId, bytes.length);
    const id = randomUUID();
    const name = `image.${size.type}`;
    await this.media.insert({
      id,
      userId,
      conversationId: null,
      kind: "file",
      prompt: name,
      provider: DESKTOP_FILE,
      status: "ready",
      mimeType: `image/${size.type}`,
      fileName: name,
      data: bytes,
    });
    return { url: `${MEDIA_URL_PREFIX}${id}` };
  }

  async export(userId: number, id: unknown, format: unknown) {
    const row = await this.owned(userId, id);
    if (!isArtifactFormat(row.kind, format))
      throw new BadRequestException("Unknown file format");
    return {
      name: artifactName(row.kind, row.title).replace(/[^.]+$/, format),
      mime: MIME[format],
      data: await this.render(row, format),
    };
  }

  private async render(row: ChatArtifact, format: ArtifactFormat) {
    if (format === "md") return Buffer.from(row.content, "utf8");
    if (row.kind === "sheet") {
      const book = parseBook(row.content);
      return format === "csv" ? renderCsv(book) : renderXlsx(row.title, book);
    }
    if (row.kind === "slides") {
      const deck = parseDeck(row.content);
      const pictures = await this.pictures(
        row.userId,
        deck.slides.flatMap(({ image, body, side }) => [
          ...(image ? [image.url] : []),
          ...readDocument(body).images,
          ...readDocument(side).images,
        ]),
      );
      return format === "pdf"
        ? renderSlidesPdf(row.title, deck, pictures)
        : renderPptx(row.title, deck, pictures);
    }
    if (row.kind !== "doc") {
      if (format === "csv")
        return renderCsv(parseBook(row.content.replace(/^%%.*\n?/gm, "")));
      const scenes = scenesOf(row.kind, row.content);
      const pictures = await this.pictures(row.userId, scenePictures(scenes));
      return format === "svg"
        ? renderSceneSvg(scenes, pictures)
        : renderScenePdf(row.title, scenes, pictures);
    }
    const model = readDocument(row.content);
    const input = {
      title: row.title,
      blocks: model.blocks,
      pictures: await this.pictures(row.userId, model.images),
    };
    return format === "pdf" ? renderPdf(input) : renderDocx(input);
  }

  private async pictures(userId: number, urls: readonly string[]) {
    const found = new Map<string, Buffer>();
    const stored = new Map<string, string>();
    for (const url of new Set(urls)) {
      const inline = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(
        url,
      );
      if (inline) found.set(url, Buffer.from(inline[1], "base64"));
      else if (url.startsWith(MEDIA_URL_PREFIX))
        stored.set(url.slice(MEDIA_URL_PREFIX.length), url);
    }
    const ids = [...stored.keys()].slice(0, 40);
    if (ids.length)
      for (const row of await this.media.find({
        where: { id: In(ids), userId, status: "ready" },
        select: { id: true, data: true, mimeType: true },
      }))
        if (row.data && /^image\/(?:png|jpeg)$/.test(row.mimeType ?? ""))
          found.set(stored.get(row.id) ?? "", Buffer.from(row.data));
    return found;
  }

  async open(
    userId: number,
    conversationId: number,
    artifactId?: string,
  ): Promise<OpenArtifact[]> {
    if (artifactId) {
      const row = await this.owned(userId, artifactId);
      if (row.conversationId !== conversationId) {
        await this.artifacts.update(
          { id: row.id, userId },
          { conversationId, updatedAt: row.updatedAt },
        );
        await this.artifacts.manager
          .getRepository(ChatLibraryItem)
          .update(
            { userId, url: artifactUrl(row.kind, row.id) },
            { conversationId },
          );
      }
    }
    const rows = await this.artifacts.find({
      where: { userId, conversationId },
      order: { updatedAt: "DESC" },
      take: MAX_OPEN,
    });
    return rows
      .sort((a, b) => Number(b.id === artifactId) - Number(a.id === artifactId))
      .map(({ id, kind, title, content }) => ({ id, kind, title, content }));
  }

  async fromAgent(
    userId: number,
    conversationId: number,
    target: ArtifactTarget,
    body: string,
    whole: boolean,
  ): Promise<ArtifactCard | null> {
    const text = unwrap(body).slice(0, MAX_ARTIFACT_CHARS);
    if (!text) return null;
    if (target.action === "create") {
      const row = await this.create(userId, {
        kind: target.kind,
        title: target.title,
        content: text,
        author: "agent",
        conversationId,
      });
      return this.card(row, whole);
    }
    if (!whole) return null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const row = await this.owned(userId, target.id);
      const content =
        target.action === "patch" ? applyPatch(row.content, body) : text;
      if (content === null) return null;
      try {
        return this.card(
          await this.write(row, {
            title: target.title || row.title,
            content: content.slice(0, MAX_ARTIFACT_CHARS),
            author: "agent",
          }),
          true,
        );
      } catch (error) {
        if (!(error instanceof ConflictException) || attempt) throw error;
      }
    }
    return null;
  }

  private card(row: ChatArtifact, whole: boolean): ArtifactCard {
    const { id, kind, title, revision } = row;
    return { id, kind, title, revision, whole };
  }
}
