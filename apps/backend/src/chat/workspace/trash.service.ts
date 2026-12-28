import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import {
  In,
  IsNull,
  LessThan,
  Not,
  Repository,
  type FindOptionsWhere,
} from "typeorm";
import { TemporalService } from "../../temporal/temporal.service";
import { artifactIdOf } from "../artifacts/artifact-kinds";
import { ArtifactsService } from "../artifacts/artifacts.service";
import { Conversation } from "../conversation.entity";
import { ChatLibraryItem } from "../library-item.entity";
import { GeneratedMedia } from "../media/generated-media.entity";
import { ChatProject } from "../project.entity";
import { WorkspaceRecord } from "./workspace-record.entity";
import { WorkspaceService } from "./workspace.service";

export const TRASH_DAYS = 30;
const DAY = 86_400_000;
const LIST = 200;
const PURGE_BATCH = 200;
const MEDIA_URL = "/api/chat/media/";
const KINDS = ["chat", "project", "library"] as const;
type TrashKind = (typeof KINDS)[number];
type Trashed = { id: number; userId: number; deletedAt: Date | null };

@Injectable()
export class TrashService {
  private readonly logger = new Logger(TrashService.name);

  constructor(
    @InjectRepository(Conversation)
    private readonly conversations: Repository<Conversation>,
    @InjectRepository(ChatProject)
    private readonly projects: Repository<ChatProject>,
    @InjectRepository(ChatLibraryItem)
    private readonly library: Repository<ChatLibraryItem>,
    @InjectRepository(WorkspaceRecord)
    private readonly records: Repository<WorkspaceRecord>,
    private readonly workspace: WorkspaceService,
    private readonly artifacts: ArtifactsService,
    @Optional() private readonly temporal?: TemporalService,
  ) {}

  private kind(value: unknown): TrashKind {
    const kind = KINDS.find((item) => item === value);
    if (!kind) throw new BadRequestException("Unknown kind of item");
    return kind;
  }

  private find(
    kind: TrashKind,
    where: FindOptionsWhere<Trashed>,
    take: number,
  ): Promise<
    (Trashed & { name: string; type?: string; url?: string | null })[]
  > {
    const options = {
      withDeleted: true,
      order: { deletedAt: "DESC", id: "DESC" },
      take,
    } as const;
    if (kind === "chat")
      return this.conversations
        .find({
          ...options,
          where,
          select: ["id", "userId", "title", "deletedAt"],
        })
        .then((rows) => rows.map((row) => ({ ...row, name: row.title })));
    if (kind === "project")
      return this.projects.find({
        ...options,
        where,
        select: ["id", "userId", "name", "deletedAt"],
      });
    return this.library.find({
      ...options,
      where,
      select: ["id", "userId", "name", "type", "url", "deletedAt"],
    });
  }

  async list(userId: number, only?: unknown) {
    const kinds = only === undefined ? KINDS : [this.kind(only)];
    const found = await Promise.all(
      kinds.map(async (kind) =>
        (await this.find(kind, { userId, deletedAt: Not(IsNull()) }, LIST)).map(
          (row) => ({
            kind,
            id: row.id,
            name: row.name,
            type: row.type ?? null,
            deletedAt: row.deletedAt,
            expiresAt: new Date(
              new Date(row.deletedAt!).getTime() + TRASH_DAYS * DAY,
            ),
          }),
        ),
      ),
    );
    return {
      days: TRASH_DAYS,
      items: found
        .flat()
        .sort(
          (a, b) =>
            new Date(b.deletedAt!).getTime() - new Date(a.deletedAt!).getTime(),
        ),
    };
  }

  private async item(userId: number, kind: TrashKind, id: number) {
    const [row] = await this.find(
      kind,
      { id, userId, deletedAt: Not(IsNull()) },
      1,
    );
    if (!row) throw new NotFoundException("Nothing to restore");
    return row;
  }

  async restore(userId: number, value: unknown, id: number) {
    const kind = this.kind(value);
    await this.item(userId, kind, id);
    if (kind === "chat") await this.restoreChat(userId, id);
    else if (kind === "project") await this.restoreProject(userId, id);
    else await this.restoreLibrary(userId, id);
    return { success: true, kind, id };
  }

  private restoreChat(userId: number, id: number) {
    return this.conversations.manager.transaction(async (manager) => {
      const records = manager.getRepository(WorkspaceRecord);
      const tasks = (
        await records.find({ where: { userId, kind: "task-trash" } })
      ).filter((row) => row.data.conversationId === id);
      if (tasks.length)
        await records.update(
          { userId, id: In(tasks.map((row) => row.id)) },
          { kind: "task" },
        );
      await manager
        .getRepository(GeneratedMedia)
        .update({ userId, conversationId: id }, { deletedAt: null });
      await manager
        .getRepository(Conversation)
        .createQueryBuilder()
        .update()
        .set({ deletedAt: null, updatedAt: () => "updatedAt" })
        .where("id = :id AND userId = :userId", { id, userId })
        .execute();
    });
  }

  private restoreProject(userId: number, id: number) {
    return this.projects.manager.transaction(async (manager) => {
      const records = manager.getRepository(WorkspaceRecord);
      const key = {
        userId,
        kind: "project-trash",
        recordKey: String(id),
      } as const;
      const kept = await records.findOne({ where: key });
      const chats: number[] = kept?.data.conversationIds ?? [];
      if (chats.length)
        await manager
          .getRepository(Conversation)
          .createQueryBuilder()
          .update()
          .set({ projectId: id, updatedAt: () => "updatedAt" })
          .where(
            "userId = :userId AND projectId IS NULL AND id IN (:...chats)",
            { userId, chats },
          )
          .execute();
      const memories = (
        await records.find({ where: { userId, kind: "memory-trash" } })
      ).filter((row) => row.data.projectId === id);
      if (memories.length)
        await records.update(
          { userId, id: In(memories.map((row) => row.id)) },
          { kind: "memory" },
        );
      await records.delete(key);
      await manager
        .getRepository(ChatProject)
        .update({ id, userId }, { deletedAt: null });
    });
  }

  private async restoreLibrary(userId: number, id: number) {
    const item = await this.library.findOneOrFail({
      where: { id, userId },
      withDeleted: true,
    });
    const artifactId = artifactIdOf(item.url);
    if (artifactId) await this.artifacts.restore(userId, artifactId);
    const mediaId = item.url?.startsWith(MEDIA_URL)
      ? item.url.slice(MEDIA_URL.length)
      : null;
    const hidden = [
      ...(mediaId ? [`media-${mediaId}`] : []),
      ...(item.sourceMessageId ? [`source-${item.sourceMessageId}`] : []),
      ...(item.conversationId && item.type === "document"
        ? [this.workspace.hiddenFileKey(item.conversationId, item.name)]
        : []),
    ];
    if (hidden.length)
      await this.records.delete({
        userId,
        kind: "library-hidden",
        recordKey: In(hidden),
      });
    if (mediaId) await this.workspace.keepDesktopFile(userId, mediaId);
    await this.library.update({ id, userId }, { deletedAt: null });
  }

  async purge(userId: number, value: unknown, id: number) {
    const kind = this.kind(value);
    await this.erase(kind, await this.item(userId, kind, id));
    return { success: true };
  }

  async empty(userId: number) {
    let purged = 0;
    for (const kind of KINDS)
      for (const row of await this.find(
        kind,
        { userId, deletedAt: Not(IsNull()) },
        LIST,
      )) {
        await this.erase(kind, row);
        purged += 1;
      }
    return { success: true, purged };
  }

  async purgeExpired(now = new Date()) {
    const due = LessThan(new Date(now.getTime() - TRASH_DAYS * DAY));
    let purged = 0;
    for (const kind of KINDS)
      for (const row of await this.find(kind, { deletedAt: due }, PURGE_BATCH))
        try {
          await this.erase(kind, row);
          purged += 1;
        } catch {
          this.logger.error(`An expired ${kind} was not removed`);
        }
    return purged;
  }

  private async erase(kind: TrashKind, row: Trashed & { url?: string | null }) {
    const { id, userId } = row;
    if (kind === "library") {
      const artifactId = artifactIdOf(row.url ?? null);
      if (artifactId) await this.artifacts.purge(userId, artifactId);
      await this.workspace.dropDesktopFile(userId, row.url ?? null);
      await this.library.delete({ id, userId });
      return;
    }
    if (kind === "project") {
      await this.projects.manager.transaction(async (manager) => {
        const records = manager.getRepository(WorkspaceRecord);
        const memories = (
          await records.find({ where: { userId, kind: "memory-trash" } })
        ).filter((item) => item.data.projectId === id);
        if (memories.length)
          await records.delete({
            userId,
            id: In(memories.map((item) => item.id)),
          });
        await records.delete({
          userId,
          kind: In(["project-state", "project-trash"]),
          recordKey: String(id),
        });
        await manager.getRepository(ChatProject).delete({ id, userId });
      });
      return;
    }
    const tasks = (
      await this.records.find({ where: { userId, kind: "task-trash" } })
    ).filter((item) => item.data.conversationId === id);
    await this.conversations.manager.transaction(async (manager) => {
      await manager
        .getRepository(GeneratedMedia)
        .delete({ userId, conversationId: id });
      const records = manager.getRepository(WorkspaceRecord);
      await records.delete({
        userId,
        kind: "preset-selection",
        recordKey: `conversation-${id}`,
      });
      await records.delete({
        userId,
        kind: "chat-state",
        recordKey: String(id),
      });
      if (tasks.length)
        await records.delete({
          userId,
          id: In(tasks.map((item) => item.id)),
        });
      await manager.getRepository(Conversation).delete({ id, userId });
    });
    for (const task of tasks)
      await this.temporal
        ?.deleteTaskSchedule(task.id)
        .catch(() => this.logger.warn("A task schedule was not removed"));
  }
}
