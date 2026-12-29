import type { Repository } from "typeorm";
import type { UsersService } from "../../users/users.service";
import type { Conversation } from "../conversation.entity";
import type { ChatHandoff } from "./handoff.entity";
import { HandoffService } from "./handoff.service";

const device = {
  deviceId: "6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b",
  device: "windows",
} as const;
const row = (patch: Partial<ChatHandoff>): Partial<ChatHandoff> => ({
  userId: 7,
  kind: "draft",
  place: "new",
  conversationId: null,
  text: "Hello",
  files: [],
  ...device,
  updatedAt: new Date(),
  ...patch,
});

function setup(
  rows: Partial<ChatHandoff>[] = [],
  own: number[] = [12],
  handoff = true,
) {
  const table = {
    find: jest.fn(async ({ skip }: { skip?: number }) => (skip ? [] : rows)),
    update: jest.fn(async () => ({ affected: 0 })),
    upsert: jest.fn(async () => undefined),
    delete: jest.fn(async () => undefined),
  };
  const conversations = {
    find: jest.fn(async () =>
      own.map((id) => ({ id, title: `Chat ${id}`, projectId: null })),
    ),
  };
  const service = new HandoffService(
    table as unknown as Repository<ChatHandoff>,
    conversations as unknown as Repository<Conversation>,
    {
      interactionSettings: async () => ({ handoff }),
    } as unknown as UsersService,
  );
  return { service, table };
}

describe("continue on another device", () => {
  it("hides old rows and chats that are gone", async () => {
    const { service } = setup([
      row({ kind: "open", place: "last", conversationId: 12, text: "" }),
      row({}),
      row({ place: "99", conversationId: 99, text: "Deleted chat" }),
      row({
        place: "12",
        conversationId: 12,
        text: "Too old",
        updatedAt: new Date(Date.now() - 15 * 86_400_000),
      }),
    ]);
    const found = await service.get(7);
    expect(found.chat).toMatchObject({ id: 12, title: "Chat 12" });
    expect(found.drafts.map(({ text }) => text)).toEqual(["Hello"]);
  });

  it("refuses a chat of another person", async () => {
    const { service, table } = setup([], []);
    await expect(
      service.save(7, { ...device, place: "12", text: "x" }),
    ).rejects.toThrow("Chat not found");
    await expect(
      service.open(7, { ...device, conversationId: 12 }),
    ).rejects.toThrow("Chat not found");
    expect(table.update).not.toHaveBeenCalled();
  });

  it("keeps saved files when only the text changed", async () => {
    const { service, table } = setup();
    await service.save(7, { ...device, place: "new", text: "a" });
    expect(table.update).toHaveBeenCalledWith(
      { userId: 7, kind: "draft", place: "new" },
      expect.not.objectContaining({ files: expect.anything() }),
    );
    await service.save(7, { ...device, place: "new", text: "a", files: [] });
    expect(table.update).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ files: [], fileData: null }),
    );
  });

  it("stores nothing when the person turned it off", async () => {
    const { service, table } = setup([], [12], false);
    await service.save(7, { ...device, place: "new", text: "Secret" });
    await service.open(7, { ...device, conversationId: 12 });
    expect(table.update).not.toHaveBeenCalled();
  });

  it("exports only drafts with content", async () => {
    const { service } = setup([row({}), row({ place: "12", text: "" })]);
    await expect(service.exported(7)).resolves.toEqual([
      expect.objectContaining({ conversationId: null, text: "Hello" }),
    ]);
  });
});
