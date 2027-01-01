import { ParseIntPipe } from "@nestjs/common";
import { ROUTE_ARGS_METADATA } from "@nestjs/common/constants";
import { RouteParamtypes } from "@nestjs/common/enums/route-paramtypes.enum";
import { Test, TestingModule } from "@nestjs/testing";
import { ChatController } from "./chat.controller";

import { ChatService } from "./chat.service";
import { UsersService } from "../users/users.service";
import { FalService } from "./fal.service";
import { PricingService } from "./pricing.service";
import { ConfigService } from "@nestjs/config";

describe("ChatController", () => {
  let controller: ChatController;
  const getModelConfig = jest.fn();
  const updateVideoUrl = jest.fn().mockResolvedValue(undefined);

  const isAnswerTo = jest.fn();

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ChatController],
      providers: [
        { provide: ChatService, useValue: { updateVideoUrl } },
        { provide: UsersService, useValue: {} },
        { provide: FalService, useValue: { isAnswerTo } },
        { provide: PricingService, useValue: { getModelConfig } },
        { provide: ConfigService, useValue: { get: () => "fixture-secret" } },
      ],
    }).compile();

    controller = module.get<ChatController>(ChatController);
  });

  it("publishes only positive standard rates without private model fields", () => {
    getModelConfig.mockImplementation((id: string) =>
      id === "openai/dall-e-3"
        ? { type: "image", cost: 83, internal: true }
        : { cost: 0 },
    );
    expect(controller.creditExamples()).toEqual([
      { name: "DALL\u00b7E 3", type: "image", cost: 83 },
    ]);
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });

  it("checks every number that comes in an address", () => {
    const open = Object.getOwnPropertyNames(ChatController.prototype).flatMap(
      (name) => {
        const types: unknown[] =
          Reflect.getMetadata(
            "design:paramtypes",
            ChatController.prototype,
            name,
          ) ?? [];
        const taken: Record<string, { index: number; pipes: unknown[] }> =
          Reflect.getMetadata(ROUTE_ARGS_METADATA, ChatController, name) ?? {};
        return Object.entries(taken)
          .filter(
            ([key, { index, pipes }]) =>
              key.startsWith(`${RouteParamtypes.PARAM}:`) &&
              types[index] === Number &&
              !pipes.includes(ParseIntPipe),
          )
          .map(() => name);
      },
    );
    expect(open).toEqual([]);
  });

  const answer = {
    request_id: "fixture",
    status: "COMPLETED",
    payload: { video: { url: "https://example.test/video.mp4" } },
  };

  it("saves the video only when the answer belongs to its job", async () => {
    isAnswerTo.mockResolvedValueOnce(true);
    await controller.handleFalWebhook(answer, "job", "proof");
    expect(isAnswerTo).toHaveBeenCalledWith("job", "proof", "fixture");
    expect(updateVideoUrl).toHaveBeenCalledWith(
      "fixture",
      "https://example.test/video.mp4",
    );
    updateVideoUrl.mockClear();
    isAnswerTo.mockResolvedValueOnce(false);
    await expect(controller.handleFalWebhook(answer)).rejects.toThrow(
      "Invalid webhook proof",
    );
    expect(updateVideoUrl).not.toHaveBeenCalled();
  });
});

describe("Auto with credits", () => {
  const hard =
    "Design and implement a full booking system: database schema, REST API, authentication, tests and deployment. Compare the trade-offs and explain why.";
  const send = async (options: {
    bought?: boolean;
    on?: boolean;
    deducts?: boolean;
    dto?: object;
  }) => {
    const { bought = true, on = true, deducts = true, dto } = options;
    const start = jest.fn();
    const deduct = jest.fn(async () => deducts);
    const controller = new ChatController(
      { processStreamingMessage: start } as any,
      {
        deductCredits: deduct,
        getBalance: async () => 500,
        hasToppedUp: async () => bought,
      } as any,
      {} as any,
      new PricingService(),
      {} as any,
      {
        getPreferences: async () => ({ autoCredits: on }),
        validateChatInput: async () => undefined,
      } as any,
    );
    await controller.streamMessage(
      { message: hard, model: "auto", routePreference: "quality", ...dto },
      { user: { id: 1 } },
      {
        raw: { setHeader: jest.fn(), write: jest.fn(), end: jest.fn() },
      } as any,
    );
    return { model: start.mock.calls[0][2], cost: start.mock.calls[0][4] };
  };

  it("pays only with consent, a purchase and a chat message", async () => {
    expect(await send({})).toEqual({
      model: "anthropic/claude-opus-5.6",
      cost: 75,
    });
    for (const options of [
      { on: false },
      { bought: false },
      { dto: { voice: true } },
      { dto: { mode: "agent" } },
      {
        dto: { files: [{ name: "genyxo-code.txt", mime_type: "text/plain" }] },
      },
    ])
      expect((await send(options)).cost).toBe(0);
  });

  it("answers for free when the credits are gone by then", async () => {
    const sent = await send({ deducts: false });
    expect(sent.cost).toBe(0);
    expect(new PricingService().getCost(sent.model)).toBe(0);
  });
});
