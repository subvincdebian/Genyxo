import { replaceFences } from "../common/plain-text";
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";
import { Conversation } from "../chat/conversation.entity";
import { artifactIdOf } from "../chat/artifacts/artifact-kinds";
import { ArtifactsService } from "../chat/artifacts/artifacts.service";
import { ChatLibraryItem } from "../chat/library-item.entity";
import { MEDIA_URL_PREFIX } from "../chat/library-files";
import { GeneratedMedia } from "../chat/media/generated-media.entity";
import { Message } from "../chat/message.entity";
import { HandoffService } from "../chat/handoff/handoff.service";
import { ChatProject } from "../chat/project.entity";
import { ShareService } from "../chat/share/share.service";
import type { ConversationState } from "../chat/workspace/conversation-state.service";
import { WorkspaceRecord } from "../chat/workspace/workspace-record.entity";
import { WorkspaceService } from "../chat/workspace/workspace.service";
import { Transaction } from "../transactions/transaction.entity";
import { AuthSession } from "../users/auth-session.entity";
import { UsersService } from "../users/users.service";
import { dayStart, usageReport } from "./usage-report";

export const EXPORT_PARTS = [
  "profile",
  "chats",
  "messages",
  "projects",
  "memory",
  "skills",
  "tasks",
  "drafts",
  "files",
  "payments",
] as const;
export type ExportPart = (typeof EXPORT_PARTS)[number];
type ExportPage = Readonly<{ items: readonly object[]; next: number | null }>;

const MAX_FILES = 2_000;
const MAX_RATINGS = 1_000;
const PAGE = 100;
const PAGE_TEXT = 1_500_000;
const MAX_TEXT_FILE = 400_000;
const DAY = 86_400_000;

@Injectable()
export class AccountDataService {
  constructor(
    @InjectRepository(WorkspaceRecord)
    private readonly records: Repository<WorkspaceRecord>,
    @InjectRepository(Conversation)
    private readonly conversations: Repository<Conversation>,
    @InjectRepository(Message)
    private readonly messages: Repository<Message>,
    @InjectRepository(ChatProject)
    private readonly projects: Repository<ChatProject>,
    @InjectRepository(ChatLibraryItem)
    private readonly library: Repository<ChatLibraryItem>,
    @InjectRepository(GeneratedMedia)
    private readonly media: Repository<GeneratedMedia>,
    @InjectRepository(Transaction)
    private readonly transactions: Repository<Transaction>,
    @InjectRepository(AuthSession)
    private readonly sessions: Repository<AuthSession>,
    private readonly shares: ShareService,
    private readonly workspace: WorkspaceService,
    private readonly users: UsersService,
    private readonly artifacts: ArtifactsService,
    private readonly handoff: HandoffService,
  ) {}

  shared(userId: number) {
    return this.shares.list(userId);
  }

  async devices(userId: number, currentId?: string) {
    const rows = await this.users.listSessions(userId, currentId);
    const keys = await this.deviceKeys(
      userId,
      rows.map(({ id }) => id),
    );
    const names = new Map(
      (await this.records.find({ where: { userId, kind: "device-name" } })).map(
        (row) => [row.recordKey, String(row.data.name)],
      ),
    );
    return rows.map((row) => ({
      ...row,
      name: names.get(keys.get(row.id) ?? row.id) ?? null,
    }));
  }

  private async deviceKeys(userId: number, ids: readonly string[]) {
    if (!ids.length) return new Map<string, string>();
    const rows = await this.sessions.find({
      where: { userId, id: In([...ids]) },
      select: { id: true, deviceId: true },
    });
    return new Map(rows.map((row) => [row.id, row.deviceId || row.id]));
  }

  async renameDevice(userId: number, id: unknown, name: unknown) {
    if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id))
      throw new BadRequestException("Invalid session");
    const text =
      typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
    if (typeof name !== "string" || text.length > 60)
      throw new BadRequestException("Invalid name");
    const recordKey = (await this.deviceKeys(userId, [id])).get(id);
    if (!recordKey) throw new NotFoundException("Session not found");
    const data: WorkspaceRecord["data"] = { name: text };
    if (text)
      await this.records.upsert(
        { userId, kind: "device-name", recordKey, data },
        ["userId", "kind", "recordKey"],
      );
    else await this.records.delete({ userId, kind: "device-name", recordKey });
    return { success: true, name: text || null };
  }

  async files(userId: number) {
    await this.workspace.indexGeneratedMedia(userId);
    const hidden = new Set(await this.workspace.hiddenLibrarySources(userId));
    const rows = await this.library
      .createQueryBuilder("f")
      .select("f.id", "id")
      .addSelect("f.name", "name")
      .addSelect("f.type", "type")
      .addSelect("f.url", "url")
      .addSelect("f.isFavorite", "favorite")
      .addSelect("f.conversationId", "conversationId")
      .addSelect("f.sourceMessageId", "source")
      .addSelect("f.createdAt", "createdAt")
      .addSelect("LENGTH(f.content)", "length")
      .addSelect("SUBSTRING(f.content, 1, 5)", "head")
      .where("f.userId = :userId AND f.type <> 'place'", { userId })
      .orderBy("f.id", "DESC")
      .limit(MAX_FILES)
      .getRawMany<Record<string, unknown>>();
    const shown = rows.filter(
      (row) => !row.source || !hidden.has(Number(row.source)),
    );
    const mediaId = (row: Record<string, unknown>) =>
      typeof row.url === "string" && row.url.startsWith(MEDIA_URL_PREFIX)
        ? row.url.slice(MEDIA_URL_PREFIX.length)
        : null;
    const ids = shown.map(mediaId).filter((id): id is string => id !== null);
    const sizes = new Map(
      ids.length
        ? (
            await this.media
              .createQueryBuilder("m")
              .select("m.id", "id")
              .addSelect("LENGTH(m.data)", "size")
              .where("m.userId = :userId AND m.id IN (:...ids)", {
                userId,
                ids,
              })
              .getRawMany<{ id: string; size: unknown }>()
          ).map((row) => [row.id, Number(row.size) || 0])
        : [],
    );
    const titles = await this.titles(
      userId,
      shown.map((row) => Number(row.conversationId)),
    );
    const artifactOf = (row: { url?: unknown }) =>
      artifactIdOf(typeof row.url === "string" ? row.url : null) ?? "";
    const texts = await this.artifacts.contents(
      userId,
      shown.map(artifactOf).filter(Boolean),
    );
    return {
      items: shown.map((row) => {
        const id = mediaId(row);
        const length = Number(row.length) || 0;
        const conversationId = Number(row.conversationId) || null;
        return {
          id: Number(row.id),
          name: String(row.name),
          type: String(row.type),
          url: typeof row.url === "string" ? row.url : null,
          favorite: Boolean(Number(row.favorite)),
          conversationId,
          conversation: conversationId
            ? (titles.get(conversationId) ?? null)
            : null,
          bytes:
            (id && sizes.get(id)) ||
            Buffer.byteLength(texts.get(artifactOf(row)) ?? "") ||
            (row.head === "data:" ? Math.round(length * 0.75) : length),
          createdAt: row.createdAt,
        };
      }),
    };
  }

  private async titles(userId: number, ids: readonly number[]) {
    const wanted = [...new Set(ids.filter((id) => id > 0))];
    if (!wanted.length) return new Map<number, string>();
    const rows = await this.conversations.find({
      where: { userId, id: In(wanted) },
      select: { id: true, title: true },
    });
    return new Map(rows.map((row) => [row.id, row.title]));
  }

  async ratings(userId: number) {
    const states = await this.records.find({
      where: { userId, kind: "chat-state" },
      order: { updatedAt: "DESC" },
    });
    const found = states
      .flatMap((row) =>
        Object.entries((row.data as ConversationState).ratings ?? {}).map(
          ([messageId, rating]) => ({
            conversationId: Number(row.recordKey),
            messageId: Number(messageId),
            rating,
          }),
        ),
      )
      .slice(0, MAX_RATINGS);
    if (!found.length) return { items: [] };
    const titles = await this.titles(
      userId,
      found.map((item) => item.conversationId),
    );
    const rows = await this.messages
      .createQueryBuilder("m")
      .select("m.id", "id")
      .addSelect("m.model", "model")
      .addSelect("m.createdAt", "createdAt")
      .addSelect("SUBSTRING(m.content, 1, 400)", "text")
      .where("m.userId = :userId AND m.id IN (:...ids)", {
        userId,
        ids: found.map((item) => item.messageId),
      })
      .getRawMany<{
        id: number;
        model: string;
        createdAt: Date;
        text: string;
      }>();
    const messages = new Map(rows.map((row) => [Number(row.id), row]));
    return {
      items: found.flatMap((item) => {
        const message = messages.get(item.messageId);
        const title = titles.get(item.conversationId);
        return message && title !== undefined
          ? [
              {
                ...item,
                title,
                model: message.model,
                createdAt: message.createdAt,
                text: replaceFences(message.text, " ", true)
                  .replace(/\s+/g, " ")
                  .trim()
                  .slice(0, 160),
              },
            ]
          : [];
      }),
    };
  }

  async usage(
    userId: number,
    input: Readonly<{ from: unknown; to: unknown; model?: unknown }>,
  ) {
    if (
      input.model !== undefined &&
      (typeof input.model !== "string" || input.model.length > 200)
    )
      throw new BadRequestException("Invalid model");
    const report = await usageReport(this.transactions, userId, {
      from: input.from,
      to: input.to,
      model: input.model || undefined,
    });
    const rows = await this.messages
      .createQueryBuilder("m")
      .innerJoin(Conversation, "c", "c.id = m.conversationId")
      .select("c.projectId", "projectId")
      .addSelect("COUNT(*)", "answers")
      .where("m.userId = :userId AND m.sender = 'bot'", { userId })
      .andWhere("m.createdAt >= :from AND m.createdAt < :until", {
        from: dayStart(input.from),
        until: new Date(dayStart(input.to).getTime() + DAY),
      })
      .groupBy("c.projectId")
      .getRawMany<{ projectId: number | null; answers: unknown }>();
    const ids = rows.flatMap((row) => (row.projectId ? [row.projectId] : []));
    const names = new Map(
      ids.length
        ? (
            await this.projects.find({
              where: { userId, id: In(ids) },
              select: { id: true, name: true },
            })
          ).map((row) => [row.id, row.name])
        : [],
    );
    return {
      ...report,
      projects: rows
        .map((row) => ({
          id: row.projectId ? Number(row.projectId) : null,
          name: row.projectId ? (names.get(row.projectId) ?? null) : null,
          answers: Number(row.answers),
        }))
        .sort((left, right) => right.answers - left.answers),
    };
  }

  async export(
    userId: number,
    input: Readonly<{
      part: unknown;
      after?: unknown;
      from?: unknown;
      to?: unknown;
    }>,
  ): Promise<ExportPage> {
    const after = input.after ?? 0;
    if (typeof after !== "number" || !Number.isSafeInteger(after) || after < 0)
      throw new BadRequestException("Invalid page");
    const from = input.from === undefined ? null : dayStart(input.from);
    const until =
      input.to === undefined
        ? null
        : new Date(dayStart(input.to).getTime() + DAY);
    const range = { userId, after, from, until };
    switch (input.part) {
      case "profile":
        return this.single(await this.profile(userId));
      case "chats":
        return this.chats(range);
      case "messages":
        return this.texts(range);
      case "projects":
        return this.list(
          (await this.projects.find({ where: { userId } })).map((row) => ({
            id: row.id,
            name: row.name,
            instructions: row.instructions,
            files: (row.files ?? []).map(({ name }) => name),
            createdAt: row.createdAt,
          })),
        );
      case "memory":
        return this.list(
          (await this.workspace.listMemory(userId)).items.map((row) => ({
            text: row.content,
            enabled: row.enabled,
            projectId: row.projectId,
            createdAt: row.createdAt,
          })),
        );
      case "skills":
        return this.list(
          (await this.records.find({ where: { userId, kind: "preset" } })).map(
            ({ data }) => ({
              name: data.name,
              description: data.description,
              instructions: data.instructions,
            }),
          ),
        );
      case "drafts":
        return this.list(await this.handoff.exported(userId));
      case "tasks":
        return this.list(
          (await this.records.find({ where: { userId, kind: "task" } })).map(
            ({ data, createdAt }) => ({
              title: data.title,
              prompt: data.prompt,
              schedule: data.schedule,
              timezone: data.timezone,
              status: data.status,
              createdAt,
            }),
          ),
        );
      case "files":
        return this.documents(range);
      case "payments":
        return this.payments(range);
      default:
        throw new BadRequestException("Invalid part");
    }
  }

  private single(item: object): ExportPage {
    return { items: [item], next: null };
  }
  private list(items: readonly object[]): ExportPage {
    return { items, next: null };
  }

  private async profile(userId: number) {
    const [user, preferences, interactions] = await Promise.all([
      this.users.findOneById(userId),
      this.workspace.getPreferences(userId),
      this.users.interactionSettings(userId),
    ]);
    if (!user) throw new NotFoundException("Account not found");
    return {
      email: user.email,
      name: user.name ?? null,
      credits: Number(user.credits),
      preferences,
      interactions,
    };
  }

  private paged(
    query: ReturnType<Repository<Message>["createQueryBuilder"]>,
    alias: string,
    range: Readonly<{
      userId: number;
      after: number;
      from: Date | null;
      until: Date | null;
    }>,
  ) {
    query.where(`${alias}.userId = :userId AND ${alias}.id > :after`, {
      userId: range.userId,
      after: range.after,
    });
    if (range.from)
      query.andWhere(`${alias}.createdAt >= :from`, { from: range.from });
    if (range.until)
      query.andWhere(`${alias}.createdAt < :until`, { until: range.until });
    return query.orderBy(`${alias}.id`, "ASC").limit(PAGE);
  }

  private async chats(
    range: Parameters<AccountDataService["paged"]>[2],
  ): Promise<ExportPage> {
    const rows = await this.conversations.find({
      where: { userId: range.userId },
      select: {
        id: true,
        title: true,
        projectId: true,
        archivedAt: true,
        createdAt: true,
      },
      order: { id: "ASC" },
      skip: range.after,
      take: PAGE * 5,
    });
    return {
      items: rows,
      next: rows.length === PAGE * 5 ? range.after + rows.length : null,
    };
  }

  private async texts(
    range: Parameters<AccountDataService["paged"]>[2],
  ): Promise<ExportPage> {
    const mysql = this.messages.manager.connection.options.type !== "postgres";
    const query = this.messages
      .createQueryBuilder("m")
      .select("m.id", "id")
      .addSelect("m.conversationId", "conversationId")
      .addSelect("m.sender", "sender")
      .addSelect("m.model", "model")
      .addSelect("m.content", "content")
      .addSelect("m.createdAt", "createdAt")
      .addSelect(mysql ? "JSON_EXTRACT(m.files, '$[*].name')" : "NULL", "files")
      .innerJoin("m.conversation", "c");
    const rows = await this.paged(query, "m", range).getRawMany<{
      id: number;
      content: string;
      files: unknown;
    }>();
    const items: object[] = [];
    let text = 0;
    let last = range.after;
    for (const row of rows) {
      const length = row.content?.length ?? 0;
      if (items.length && text + length > PAGE_TEXT) break;
      text += length;
      last = Number(row.id);
      const files =
        typeof row.files === "string" ? JSON.parse(row.files) : row.files;
      items.push({ ...row, files: Array.isArray(files) ? files : [] });
    }
    return {
      items,
      next: items.length < rows.length || rows.length === PAGE ? last : null,
    };
  }

  private async documents(
    range: Parameters<AccountDataService["paged"]>[2],
  ): Promise<ExportPage> {
    const query = this.library
      .createQueryBuilder("f")
      .select("f.id", "id")
      .addSelect("f.name", "name")
      .addSelect("f.type", "type")
      .addSelect("f.url", "url")
      .addSelect("f.createdAt", "createdAt")
      .addSelect(
        `CASE WHEN f.content LIKE 'data:%' OR LENGTH(f.content) > ${MAX_TEXT_FILE} THEN NULL ELSE f.content END`,
        "text",
      );
    const rows = await this.paged(
      query as unknown as Parameters<AccountDataService["paged"]>[0],
      "f",
      range,
    )
      .limit(4)
      .getRawMany<{ id: number; url: string | null; text: string | null }>();
    const texts = await this.artifacts.contents(
      range.userId,
      rows.flatMap((row) => artifactIdOf(row.url) ?? []),
    );
    return {
      items: rows.map((row) => ({
        ...row,
        text: row.text ?? texts.get(artifactIdOf(row.url) ?? "") ?? null,
      })),
      next: rows.length === 4 ? rows[3].id : null,
    };
  }

  private async payments(
    range: Parameters<AccountDataService["paged"]>[2],
  ): Promise<ExportPage> {
    const query = this.transactions
      .createQueryBuilder("t")
      .select("t.id", "id")
      .addSelect("t.type", "type")
      .addSelect("t.status", "status")
      .addSelect("t.amount", "amount")
      .addSelect("t.creditsAmount", "credits")
      .addSelect("t.description", "description")
      .addSelect("t.createdAt", "createdAt");
    const rows = await this.paged(
      query as unknown as Parameters<AccountDataService["paged"]>[0],
      "t",
      range,
    )
      .limit(PAGE * 5)
      .getRawMany<{ id: number }>();
    return {
      items: rows,
      next: rows.length === PAGE * 5 ? Number(rows[rows.length - 1].id) : null,
    };
  }
}
