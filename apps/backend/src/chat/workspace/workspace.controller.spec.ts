import { WorkspaceController } from "./workspace.controller";
import { WorkspaceService } from "./workspace.service";
import { ChatService } from "../chat.service";

it("reads and saves pins only for the signed-in user", async () => {
  const workspace = {
    listPins: jest.fn().mockResolvedValue({ items: [] }),
    savePin: jest.fn().mockResolvedValue({}),
  };
  const controller = new WorkspaceController(
    workspace as unknown as WorkspaceService,
    {} as ChatService,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const body = { kind: "plugin", id: "github", pinned: true, userId: 9 };
  await controller.pins({ user: { id: 7 } });
  await controller.updatePin({ user: { id: 7 } }, body);
  expect(workspace.listPins).toHaveBeenCalledWith(7);
  expect(workspace.savePin).toHaveBeenCalledWith(7, body);
});

it("includes generated media in the new filtered library route", async () => {
  const items: Array<{ id: number; type: string }> = [];
  const chat = {
    indexLegacyMedia: async (userId: number) => {
      expect(userId).toBe(7);
      items.push({ id: 11, type: "image" });
    },
  };
  const workspace = {
    indexGeneratedMedia: async (userId: number) => {
      expect(userId).toBe(7);
      items.push({ id: 12, type: "audio" });
    },
    listLibrary: async (userId: number, query: { tab: string }) => {
      expect(userId).toBe(7);
      expect(query.tab).toBe("images");
      return { items, hasMore: false };
    },
  };
  const controller = new WorkspaceController(
    workspace as unknown as WorkspaceService,
    chat as unknown as ChatService,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  expect(
    await controller.library({ user: { id: 7 } }, { tab: "images" }),
  ).toEqual({
    items: [
      { id: 11, type: "image" },
      { id: 12, type: "audio" },
    ],
    hasMore: false,
  });
});

it("offers credits for Auto only to people who bought some and have them left", async () => {
  const ask = (balance: number, bought: boolean) =>
    new WorkspaceController(
      {
        getPreferences: async () => ({ autoCredits: true }),
      } as unknown as WorkspaceService,
      {} as ChatService,
      {} as never,
      {} as never,
      {} as never,
      {
        getBalance: async () => balance,
        hasToppedUp: async () => bought,
      } as never,
    ).preferences({ user: { id: 7 } });
  expect(await ask(100, true)).toEqual({
    autoCredits: true,
    autoCreditsReady: true,
  });
  expect(await ask(100, false)).toMatchObject({ autoCreditsReady: false });
  expect(await ask(4, true)).toMatchObject({ autoCreditsReady: false });
});
