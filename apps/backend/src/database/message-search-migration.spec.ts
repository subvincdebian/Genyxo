import type { QueryRunner } from "typeorm";
import { MessageSearch1791936002003 } from "./migrations/1791936002003-MessageSearch";

const runner = (version: string) => {
  const createIndex = jest.fn();
  const value = {
    connection: { options: { type: "mysql" } },
    query: jest.fn().mockResolvedValue([{ version }]),
    getTable: jest.fn().mockResolvedValue({ indices: [] }),
    createIndex,
  };
  return { createIndex, value: value as unknown as QueryRunner };
};

describe("message search migration", () => {
  it.each([
    ["8.4.3", true],
    ["8.0.11-TiDB-v8.5.0-serverless", false],
  ])("on %s adds the full-text index: %s", async (version, wanted) => {
    const { createIndex, value } = runner(version);
    await new MessageSearch1791936002003().up(value);
    const names = createIndex.mock.calls.map(
      ([, index]: [string, { name: string }]) => index.name,
    );
    expect(names.includes("FTX_messages_content")).toBe(wanted);
    expect(names).toEqual(
      expect.arrayContaining([
        "IDX_chat_library_source",
        "IDX_chat_library_conversation",
        "IDX_chat_library_folder",
      ]),
    );
  });
});
