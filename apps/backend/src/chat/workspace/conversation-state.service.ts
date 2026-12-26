import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, IsNull, MoreThan, Repository } from "typeorm";
import { Conversation } from "../conversation.entity";
import { Message } from "../message.entity";
import { WorkspaceRecord } from "./workspace-record.entity";

export const MAX_CHAPTERS = 100;
const MAX_RATINGS = 500;
const COPY_BATCH = 25;

export type Rating = "up" | "down";
export type ConversationState = Readonly<{
  unread: boolean;
  section: string | null;
  chapters: readonly Readonly<{ messageId: number; title: string }>[];
  ratings: Readonly<Record<string, Rating>>;
  forkedFrom: Readonly<{ id: number; title: string }> | null;
  plugins: readonly string[];
}>;
type Input = Record<string, unknown>;

export const emptyConversationState: ConversationState = {
  unread: false,
  section: null,
  chapters: [],
  ratings: {},
  forkedFrom: null,
  plugins: [],
};

const line = (value: unknown, name: string, limit: number) => {
  const text =
    typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!text || text.length > limit)
    throw new BadRequestException(`Invalid ${name}`);
  return text;
};

@Injectable()
export class ConversationStateService {
  constructor(
    @InjectRepository(WorkspaceRecord)
    private readonly records: Repository<WorkspaceRecord>,
    @InjectRepository(Conversation)
    private readonly conversations: Repository<Conversation>,
    @InjectRepository(Message)
    private readonly messages: Repository<Message>,
  ) {}

  async of(userId: number, conversationId: number): Promise<ConversationState> {
    const row = await this.records.findOne({
      where: { userId, kind: "chat-state", recordKey: String(conversationId) },
    });
    return { ...emptyConversationState, ...(row?.data ?? {}) };
  }

  async ofMany(userId: number, ids: readonly number[]) {
    const rows = ids.length
      ? await this.records.find({
          where: {
            userId,
            kind: "chat-state",
            recordKey: In(ids.map(String)),
          },
        })
      : [];
    return new Map<number, ConversationState>(
      rows.map((row) => [
        Number(row.recordKey),
        { ...emptyConversationState, ...row.data },
      ]),
    );
  }

  async place(userId: number, id: number, input: Input) {
    await this.owned(userId, id);
    const state = await this.of(userId, id);
    if (input.unread !== undefined && typeof input.unread !== "boolean")
      throw new BadRequestException("Invalid unread");
    return this.save(userId, id, {
      ...state,
      ...(typeof input.unread === "boolean" ? { unread: input.unread } : {}),
      ...(input.section !== undefined
        ? {
            section:
              input.section === null
                ? null
                : line(input.section, "section", 40),
          }
        : {}),
    });
  }

  async load(userId: number, id: number, plugins: readonly string[]) {
    const state = await this.of(userId, id);
    const all = [...new Set([...state.plugins, ...plugins])].slice(0, 100);
    if (all.length > state.plugins.length)
      await this.save(userId, id, { ...state, plugins: all });
    return all;
  }

  async mark(userId: number, id: number, messageId: number, input: Input) {
    await this.owned(userId, id);
    const message = await this.messages.findOne({
      where: { id: messageId, conversationId: id, userId, sender: "bot" },
      select: { id: true },
    });
    if (!message) throw new NotFoundException("Message not found");
    const state = await this.of(userId, id);
    const chapters = state.chapters.filter(
      (item) => item.messageId !== messageId,
    );
    const ratings = { ...state.ratings };
    if (input.rating !== undefined) {
      if (input.rating === null) delete ratings[messageId];
      else if (input.rating === "up" || input.rating === "down")
        ratings[messageId] = input.rating;
      else throw new BadRequestException("Invalid rating");
      if (Object.keys(ratings).length > MAX_RATINGS)
        delete ratings[Object.keys(ratings)[0]];
    }
    if (input.chapter && chapters.length >= MAX_CHAPTERS)
      throw new BadRequestException("Too many chapters");
    return this.save(userId, id, {
      ...state,
      ratings,
      chapters:
        input.chapter === undefined
          ? state.chapters
          : input.chapter === null
            ? chapters
            : [
                ...chapters,
                { messageId, title: line(input.chapter, "chapter", 80) },
              ].sort((left, right) => left.messageId - right.messageId),
    });
  }

  async fork(
    userId: number,
    id: number,
    input: Readonly<{ title: unknown; messageId?: number }>,
  ): Promise<Conversation> {
    const source = await this.owned(userId, id);
    const title = line(input.title, "title", 120);
    if (
      input.messageId !== undefined &&
      !(await this.messages.findOne({
        where: { id: input.messageId, conversationId: id, userId },
        select: { id: true },
      }))
    )
      throw new NotFoundException("Message not found");
    return this.conversations.manager.transaction(async (manager) => {
      const conversations = manager.getRepository(Conversation);
      const messages = manager.getRepository(Message);
      const copy = await conversations.save(
        conversations.create({
          userId,
          title,
          titleSource: "manual",
          titleStatus: "complete",
          projectId: source.projectId,
          presetId: source.presetId,
        }),
      );
      let copied = 0;
      let summaryThrough = 0;
      let summaryFits = source.summaryThroughMessageId > 0;
      for (let from = 0; ;) {
        const batch = await messages.find({
          where: {
            conversationId: id,
            userId,
            alternativeToMessageId: IsNull(),
            id: MoreThan(from),
          },
          order: { id: "ASC" },
          take: COPY_BATCH,
        });
        const kept = batch.filter(
          (row) => input.messageId === undefined || row.id <= input.messageId,
        );
        const saved = await messages.save(
          kept.map((row) =>
            messages.create({
              userId,
              conversationId: copy.id,
              content: row.content,
              sender: row.sender,
              model: row.model,
              type: row.type,
              files: row.files,
              activity: row.activity,
              sources: row.sources,
              meta: row.meta,
              createdAt: row.createdAt,
            }),
          ),
        );
        kept.forEach((row, index) => {
          if (row.id <= source.summaryThroughMessageId)
            summaryThrough = saved[index].id;
        });
        copied += kept.length;
        if (batch.length < COPY_BATCH || kept.length < batch.length) break;
        from = batch[batch.length - 1].id;
      }
      if (!copied) throw new BadRequestException("This chat has no messages");
      if (
        input.messageId !== undefined &&
        input.messageId < source.summaryThroughMessageId
      )
        summaryFits = false;
      if (summaryFits && summaryThrough) {
        copy.contextSummary = source.contextSummary;
        copy.summaryThroughMessageId = summaryThrough;
        await conversations.update(
          { id: copy.id, userId },
          {
            contextSummary: copy.contextSummary,
            summaryThroughMessageId: summaryThrough,
          },
        );
      }
      const data: Record<string, any> = {
        ...emptyConversationState,
        plugins: (await this.of(userId, id)).plugins,
        forkedFrom: { id: source.id, title: source.title },
      };
      await manager.getRepository(WorkspaceRecord).insert({
        userId,
        kind: "chat-state",
        recordKey: String(copy.id),
        data,
      });
      return copy;
    });
  }

  private async owned(userId: number, id: number) {
    const row = await this.conversations.findOne({ where: { id, userId } });
    if (!row) throw new NotFoundException("Chat not found");
    return row;
  }

  private async save(userId: number, id: number, state: ConversationState) {
    const data: Record<string, any> = state;
    await this.records.upsert(
      { userId, kind: "chat-state", recordKey: String(id), data },
      ["userId", "kind", "recordKey"],
    );
    return state;
  }
}
