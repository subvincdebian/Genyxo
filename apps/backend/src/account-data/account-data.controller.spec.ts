import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import {
  AccountDataController,
  RateAnswerDto,
} from "./account-data.controller";
import type { AccountDataService } from "./account-data.service";
import type { AccountDeletionService } from "./account-deletion.service";
import type { ConversationStateService } from "../chat/workspace/conversation-state.service";

const errors = (body: object) =>
  validateSync(plainToInstance(RateAnswerDto, body)).map(
    ({ property }) => property,
  );

describe("answer ratings", () => {
  it("marks the answer for the signed-in person only", async () => {
    const mark = jest.fn().mockResolvedValue({});
    const controller = new AccountDataController(
      {} as AccountDataService,
      {} as AccountDeletionService,
      { mark } as unknown as ConversationStateService,
    );
    const body = { conversationId: 3, messageId: 9, rating: null };
    await expect(controller.rate({ user: { id: 7 } }, body)).resolves.toEqual(
      body,
    );
    expect(mark).toHaveBeenCalledWith(7, 3, 9, { rating: null });
  });

  it("accepts up, down and withdrawal, and refuses the rest", () => {
    const base = { conversationId: 3, messageId: 9 };
    expect(errors({ ...base, rating: "up" })).toEqual([]);
    expect(errors({ ...base, rating: null })).toEqual([]);
    expect(errors({ ...base, rating: "great" })).toEqual(["rating"]);
    expect(errors(base)).toEqual(["rating"]);
    expect(errors({ conversationId: 0, messageId: "9", rating: "up" })).toEqual(
      ["conversationId", "messageId"],
    );
  });
});
