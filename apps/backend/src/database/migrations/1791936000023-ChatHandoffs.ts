import { MigrationInterface, QueryRunner, Table, TableIndex } from "typeorm";

export class ChatHandoffs1791936000023 implements MigrationInterface {
  name = "ChatHandoffs1791936000023";

  async up(runner: QueryRunner) {
    if (await runner.hasTable("chat_handoffs")) return;
    const postgres = runner.connection.options.type === "postgres";
    const text = postgres ? "text" : "mediumtext";
    await runner.createTable(
      new Table({
        name: "chat_handoffs",
        columns: [
          {
            name: "id",
            type: "int",
            isPrimary: true,
            isGenerated: true,
            generationStrategy: "increment",
          },
          { name: "userId", type: "int" },
          { name: "kind", type: "varchar", length: "10" },
          { name: "place", type: "varchar", length: "20" },
          { name: "conversationId", type: "int", isNullable: true },
          { name: "text", type: text },
          { name: "files", type: "json" },
          { name: "fileData", type: text, isNullable: true },
          { name: "deviceId", type: "varchar", length: "36" },
          { name: "device", type: "varchar", length: "10" },
          postgres
            ? { name: "updatedAt", type: "timestamp" }
            : { name: "updatedAt", type: "datetime" },
        ],
      }),
    );
    await runner.createIndices("chat_handoffs", [
      new TableIndex({
        name: "UQ_chat_handoffs_place",
        columnNames: ["userId", "kind", "place"],
        isUnique: true,
      }),
      new TableIndex({
        name: "IDX_chat_handoffs_updated",
        columnNames: ["updatedAt"],
      }),
    ]);
  }

  async down(runner: QueryRunner) {
    await runner.dropTable("chat_handoffs", true);
  }
}
