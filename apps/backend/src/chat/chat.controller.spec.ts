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
