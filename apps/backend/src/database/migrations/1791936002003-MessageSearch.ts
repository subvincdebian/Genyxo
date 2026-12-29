import { MigrationInterface, QueryRunner, TableIndex } from "typeorm";
import { addIndex, dropIndex, isPostgres, isTidb } from "../schema-steps";

const NAME = "FTX_messages_content";
const LOOKUPS = [
  ["IDX_chat_library_source", "sourceMessageId"],
  ["IDX_chat_library_conversation", "conversationId"],
  ["IDX_chat_library_folder", "folderId"],
] as const;

export class MessageSearch1791936002003 implements MigrationInterface {
  name = "MessageSearch1791936002003";

  async up(runner: QueryRunner) {
    if (isPostgres(runner))
      await runner.query(
        `CREATE INDEX IF NOT EXISTS "${NAME}" ON "messages" USING GIN (to_tsvector('simple', left("content", 200000)))`,
      );
    else if (!(await isTidb(runner))) {
      const table = await runner.getTable("messages");
      if (!table?.indices.some((index) => index.name === NAME))
        await runner.createIndex(
          "messages",
          new TableIndex({
            name: NAME,
            columnNames: ["content"],
            isFulltext: true,
          }),
        );
    }
    for (const [name, column] of LOOKUPS)
      await addIndex(runner, "chat_library_items", name, [column]);
  }

  async down(runner: QueryRunner) {
    for (const [name] of LOOKUPS)
      await dropIndex(runner, "chat_library_items", name);
    if (isPostgres(runner))
      await runner.query(`DROP INDEX IF EXISTS "${NAME}"`);
    else await dropIndex(runner, "messages", NAME);
  }
}
