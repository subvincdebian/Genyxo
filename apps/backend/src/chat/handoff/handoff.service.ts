import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, IsNull, LessThan, Not, type Repository } from "typeorm";
import { UsersService } from "../../users/users.service";
import { Conversation } from "../conversation.entity";
import type { OpenChatDto, SaveDraftDto } from "./handoff.dto";
import { ChatHandoff } from "./handoff.entity";

const KEEP = 14 * 24 * 60 * 60_000;
const MAX_DRAFTS = 50;
const MAX_WITH_FILES = 5;
const LAST = "last";
const KEY = ["userId", "kind", "place"];

@Injectable()
export class HandoffService {
  constructor(
    @InjectRepository(ChatHandoff)
    private readonly rows: Repository<ChatHandoff>,
    @InjectRepository(Conversation)
    private readonly conversations: Repository<Conversation>,
    private readonly users: UsersService,
  ) {}

  async get(userId: number) {
    const rows = await this.rows.find({
      where: { userId },
      order: { updatedAt: "DESC" },
    });
    const fresh = rows.filter((row) => this.fresh(row));
    const chats = await this.chats(
      userId,
      fresh.flatMap((row) => row.conversationId ?? []),
    );
    const last = fresh.find((row) => row.kind === "open");
    const chat = chats.get(last?.conversationId ?? 0);
    return {
      chat:
        last && chat
          ? {
              id: chat.id,
              title: chat.title,
              projectId: chat.projectId ?? null,
              ...this.origin(last),
            }
          : null,
      drafts: fresh
        .filter(
          (row) =>
            row.kind === "draft" &&
            (row.conversationId === null || chats.has(row.conversationId)),
        )
        .map((row) => ({
          place: row.place,
          text: row.text,
          files: row.files,
          ...this.origin(row),
        })),
    };
  }

  async open(userId: number, input: OpenChatDto) {
    await this.own(userId, input.conversationId);
    if (await this.off(userId)) return { success: true };
    await this.write({
      userId,
      kind: "open",
      place: LAST,
      conversationId: input.conversationId,
      text: "",
      files: [],
      fileData: null,
      deviceId: input.deviceId,
      device: input.device,
    });
    return { success: true };
  }

  async save(userId: number, input: SaveDraftDto) {
    const conversationId = input.place === "new" ? null : Number(input.place);
    if (conversationId !== null) await this.own(userId, conversationId);
    if (await this.off(userId)) return { at: new Date() };
    const updatedAt = await this.write({
      userId,
      kind: "draft",
      place: input.place,
      conversationId,
      text: input.text,
      deviceId: input.deviceId,
      device: input.device,
      ...(input.files
        ? {
            files: input.files.map(({ name, mimeType, size }) => ({
              name,
              mimeType,
              size,
            })),
            fileData: input.files.length
              ? JSON.stringify(input.files.map(({ data }) => data))
              : null,
          }
        : {}),
    });
    await this.prune(userId);
    return { at: updatedAt };
  }

  async files(userId: number, place: string) {
    const row = await this.rows
      .createQueryBuilder("row")
      .addSelect("row.fileData")
      .where({ userId, kind: "draft", place })
      .getOne();
    if (!row || !this.fresh(row))
      throw new NotFoundException("Draft not found");
    const data: unknown = JSON.parse(row.fileData ?? "[]");
    return {
      items: row.files.map((file, index) => ({
        ...file,
        data: Array.isArray(data) ? String(data[index] ?? "") : "",
      })),
    };
  }

  async clear(userId: number) {
    await this.rows.delete({ userId });
    return { success: true };
  }

  async exported(userId: number) {
    const { drafts } = await this.get(userId);
    return drafts
      .filter((row) => row.text || row.files.length)
      .map(({ place, text, files, at }) => ({
        conversationId: place === "new" ? null : Number(place),
        text,
        files: files.map(({ name }) => name),
        updatedAt: at,
      }));
  }

  private async off(userId: number) {
    const settings: { handoff?: unknown } =
      await this.users.interactionSettings(userId);
    return settings.handoff === false;
  }

  private origin({ deviceId, device, updatedAt }: ChatHandoff) {
    return { deviceId, device, at: updatedAt };
  }

  private fresh(row: ChatHandoff) {
    return row.updatedAt.getTime() > Date.now() - KEEP;
  }

  private async chats(userId: number, ids: readonly number[]) {
    if (!ids.length) return new Map<number, Conversation>();
    const found = await this.conversations.find({
      where: { userId, id: In([...new Set(ids)]) },
    });
    return new Map(found.map((chat) => [chat.id, chat]));
  }

  private async own(userId: number, id: number) {
    if (!(await this.chats(userId, [id])).has(id))
      throw new NotFoundException("Chat not found");
  }

  private async write(
    row: Omit<ChatHandoff, "id" | "updatedAt" | "files" | "fileData"> &
      Partial<Pick<ChatHandoff, "files" | "fileData">>,
  ) {
    const updatedAt = new Date(Math.floor(Date.now() / 1000) * 1000);
    const { userId, kind, place } = row;
    const { affected } = await this.rows.update(
      { userId, kind, place },
      { ...row, updatedAt },
    );
    if (!affected)
      await this.rows.upsert(
        { files: [], fileData: null, ...row, updatedAt },
        KEY,
      );
    return updatedAt;
  }

  private async prune(userId: number) {
    await this.rows.delete({
      updatedAt: LessThan(new Date(Date.now() - KEEP)),
    });
    const extra = await this.rows.find({
      where: { userId, kind: "draft" },
      order: { updatedAt: "DESC" },
      select: { id: true },
      skip: MAX_DRAFTS,
      take: MAX_DRAFTS,
    });
    if (extra.length) await this.rows.delete(extra.map(({ id }) => id));
    const heavy = await this.rows.find({
      where: { userId, kind: "draft", fileData: Not(IsNull()) },
      order: { updatedAt: "DESC" },
      select: { id: true, updatedAt: true },
      skip: MAX_WITH_FILES,
      take: MAX_DRAFTS,
    });
    for (const { id, updatedAt } of heavy)
      await this.rows.update({ id }, { files: [], fileData: null, updatedAt });
  }
}
