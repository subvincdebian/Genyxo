import { FindOperator, type Repository } from "typeorm";
import type { ArtifactsService } from "../artifacts/artifacts.service";
import { Conversation } from "../conversation.entity";
import { ChatLibraryItem } from "../library-item.entity";
import { GeneratedMedia } from "../media/generated-media.entity";
import { ChatProject } from "../project.entity";
import { TrashService } from "./trash.service";
import { WorkspaceRecord } from "./workspace-record.entity";
import { WorkspaceService } from "./workspace.service";

type Row = Record<string, any>;

const holds = (value: unknown, wanted: unknown): boolean => {
  if (!(wanted instanceof FindOperator)) return value === wanted;
  if (wanted.type === "not") return !holds(value, wanted.child ?? wanted.value);
  if (wanted.type === "isNull") return value === null || value === undefined;
  if (wanted.type === "in")
    return (wanted.value as unknown as unknown[]).includes(value);
  if (wanted.type === "lessThan")
    return value !== null && (value as Date) < (wanted.value as Date);
  throw new Error(`Unexpected operator ${wanted.type}`);
};

class Table {
  manager: unknown;
  constructor(public rows: Row[]) {}
  hits(where: Row, withDeleted = true) {
    return this.rows.filter(
      (row) =>
        (withDeleted || !row.deletedAt) &&
        Object.entries(where).every(([key, value]) => holds(row[key], value)),
    );
  }
  find = async (options: Row) =>
    this.hits(options.where, Boolean(options.withDeleted))
      .slice(0, options.take)
      .map((row) => ({ ...row }));
  findOne = async (options: Row) => (await this.find(options))[0] ?? null;
  findOneOrFail = async (options: Row) => (await this.find(options))[0];
  update = async (where: Row, patch: Row) => {
    const hits = this.hits(where);
    hits.forEach((row) => Object.assign(row, patch));
    return { affected: hits.length };
  };
  create = (row: Row) => row;
  save = async (row: Row) => {
    this.rows.push({ id: this.rows.length + 100, ...row });
    return row;
  };
  upsert = async (row: Row) => {
    this.rows.push({ id: this.rows.length + 100, ...row });
  };
  delete = async (where: Row) => {
    const hits = new Set(this.hits(where));
    this.rows = this.rows.filter((row) => !hits.has(row));
    return { affected: hits.size };
  };
  createQueryBuilder = () => {
    let patch: Row = {};
    const builder = {
      update: () => builder,
      set: (value: Row) => {
        patch = Object.fromEntries(
          Object.entries(value).filter(
            ([, item]) => typeof item !== "function",
          ),
        );
        return builder;
      },
      where: (_sql: string, values: Row) => {
        builder.apply = () =>
          this.rows
            .filter(
              (row) =>
                row.userId === values.userId &&
                (values.chats
                  ? values.chats.includes(row.id) && row.projectId === null
                  : "projectId" in patch
                    ? row.projectId === values.id
                    : row.id === values.id),
            )
            .forEach((row) => Object.assign(row, patch));
        return builder;
      },
      apply: () => undefined as void,
      execute: async () => builder.apply(),
    };
    return builder;
  };
}

function setup() {
  const chats = new Table([
    { id: 5, userId: 1, title: "Trip", projectId: 3, deletedAt: null },
    { id: 6, userId: 2, title: "Other", projectId: null, deletedAt: null },
  ]);
  const projects = new Table([
    { id: 3, userId: 1, name: "Site", deletedAt: null },
  ]);
  const library = new Table([
    {
      id: 8,
      userId: 1,
      name: "a.pdf",
      type: "document",
      url: "/api/chat/media/m1",
      conversationId: 5,
      sourceMessageId: null,
      deletedAt: null,
    },
  ]);
  const media = new Table([
    { id: "m1", userId: 1, conversationId: 5, deletedAt: null },
  ]);
  const records = new Table([
    { id: 1, userId: 1, kind: "task", data: { conversationId: 5 } },
    { id: 2, userId: 1, kind: "share", data: { conversationId: 5 } },
    { id: 3, userId: 1, kind: "memory", data: { projectId: 3 } },
    { id: 4, userId: 1, kind: "memory", data: {} },
  ]);
  const tables = new Map<unknown, Table>([
    [Conversation, chats],
    [ChatProject, projects],
    [ChatLibraryItem, library],
    [GeneratedMedia, media],
    [WorkspaceRecord, records],
  ]);
  const manager = {
    getRepository: (entity: unknown) => tables.get(entity),
    transaction: (run: (inner: unknown) => Promise<unknown>) => run(manager),
  };
  for (const table of tables.values()) table.manager = manager;
  const repo = <T extends object>(table: Table) =>
    table as unknown as Repository<T>;
  const workspace = new WorkspaceService(
    { get: () => undefined } as never,
    repo(chats),
    repo(projects),
    repo(records),
    repo(library),
    repo(new Table([])),
    repo(media),
  );
  const temporal = { deleteTaskSchedule: jest.fn(async () => undefined) };
  const trash = new TrashService(
    repo(chats),
    repo(projects),
    repo(library),
    repo(records),
    workspace,
    {} as ArtifactsService,
    temporal as never,
  );
  return {
    chats,
    projects,
    library,
    media,
    records,
    workspace,
    trash,
    temporal,
  };
}

describe("TrashService", () => {
  it("hides a deleted chat, stops its link and brings it back with its tasks", async () => {
    const f = setup();
    await f.workspace.deleteConversation(1, 5);
    expect(await f.chats.findOne({ where: { id: 5 } })).toBeNull();
    expect(f.media.rows[0].deletedAt).toBeInstanceOf(Date);
    expect(f.records.rows.map((row) => row.kind)).toEqual([
      "task-trash",
      "memory",
      "memory",
    ]);
    const { items, days } = await f.trash.list(1);
    expect(days).toBe(30);
    expect(items).toEqual([
      expect.objectContaining({ kind: "chat", id: 5, name: "Trip" }),
    ]);
    expect(
      items[0].expiresAt.getTime() - new Date(items[0].deletedAt!).getTime(),
    ).toBe(30 * 86_400_000);
    await f.trash.restore(1, "chat", 5);
    expect(f.chats.rows[0].deletedAt).toBeNull();
    expect(f.media.rows[0].deletedAt).toBeNull();
    expect(f.records.rows[0].kind).toBe("task");
  });

  it("returns a project with its chats and memory", async () => {
    const f = setup();
    await f.workspace.deleteProject(1, 3);
    expect(f.chats.rows[0].projectId).toBeNull();
    expect(f.records.rows[2].kind).toBe("memory-trash");
    expect(f.records.rows[3].kind).toBe("memory");
    await f.trash.restore(1, "project", 3);
    expect(f.projects.rows[0].deletedAt).toBeNull();
    expect(f.chats.rows[0].projectId).toBe(3);
    expect(f.records.rows[2].kind).toBe("memory");
    expect(f.records.rows.some((row) => row.kind === "project-trash")).toBe(
      false,
    );
  });

  it("returns a library file and forgets that it was hidden", async () => {
    const f = setup();
    await f.workspace.deleteLibrary(1, 8);
    expect(await f.library.findOne({ where: { id: 8 } })).toBeNull();
    expect(
      f.records.rows.filter((row) => row.kind === "library-hidden"),
    ).toHaveLength(2);
    await f.trash.restore(1, "library", 8);
    expect(f.library.rows[0].deletedAt).toBeNull();
    expect(
      f.records.rows.filter((row) => row.kind === "library-hidden"),
    ).toHaveLength(0);
  });

  it("answers only to the owner and only for deleted items", async () => {
    const f = setup();
    await f.workspace.deleteConversation(1, 5);
    await expect(f.trash.restore(2, "chat", 5)).rejects.toThrow("Nothing");
    await expect(f.trash.purge(2, "chat", 5)).rejects.toThrow("Nothing");
    await expect(f.trash.restore(2, "chat", 6)).rejects.toThrow("Nothing");
    await expect(f.trash.restore(1, "user", 5)).rejects.toThrow("Unknown");
    expect((await f.trash.list(2)).items).toEqual([]);
  });

  it("removes for good only what has waited 30 days", async () => {
    const f = setup();
    await f.workspace.deleteConversation(1, 5);
    await f.workspace.deleteProject(1, 3);
    f.chats.rows[0].deletedAt = new Date(Date.now() - 31 * 86_400_000);
    expect(await f.trash.purgeExpired()).toBe(1);
    expect(f.chats.rows.map((row) => row.id)).toEqual([6]);
    expect(f.media.rows).toHaveLength(0);
    expect(f.projects.rows).toHaveLength(1);
    expect(f.temporal.deleteTaskSchedule).toHaveBeenCalledWith(1);
    expect(await f.trash.empty(1)).toMatchObject({ purged: 1 });
    expect(f.projects.rows).toHaveLength(0);
    expect(f.records.rows.map((row) => row.id)).toEqual([4]);
  });
});
