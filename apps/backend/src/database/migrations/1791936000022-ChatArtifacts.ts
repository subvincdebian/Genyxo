import {
  MigrationInterface,
  QueryRunner,
  Table,
  TableIndex,
  type TableColumnOptions,
} from "typeorm";

export class ChatArtifacts1791936000022 implements MigrationInterface {
  name = "ChatArtifacts1791936000022";

  async up(runner: QueryRunner) {
    const postgres = runner.connection.options.type === "postgres";
    const text = postgres ? "text" : "mediumtext";
    const moment = (name: string): TableColumnOptions =>
      postgres
        ? { name, type: "timestamp", default: "now()" }
        : {
            name,
            type: "datetime",
            precision: 6,
            default: "CURRENT_TIMESTAMP(6)",
            ...(name === "updatedAt"
              ? { onUpdate: "CURRENT_TIMESTAMP(6)" }
              : {}),
          };
    if (!(await runner.hasTable("chat_artifacts"))) {
      await runner.createTable(
        new Table({
          name: "chat_artifacts",
          columns: [
            { name: "id", type: "varchar", length: "36", isPrimary: true },
            { name: "userId", type: "int" },
            { name: "kind", type: "varchar", length: "20" },
            { name: "title", type: "varchar", length: "200" },
            { name: "content", type: text },
            { name: "revision", type: "int", default: 1 },
            { name: "author", type: "varchar", length: "10" },
            { name: "conversationId", type: "int", isNullable: true },
            moment("createdAt"),
            moment("updatedAt"),
          ],
        }),
      );
      await runner.createIndices("chat_artifacts", [
        new TableIndex({
          name: "IDX_chat_artifacts_user",
          columnNames: ["userId"],
        }),
        new TableIndex({
          name: "IDX_chat_artifacts_conversation",
          columnNames: ["conversationId"],
        }),
      ]);
    }
    if (!(await runner.hasTable("chat_artifact_versions"))) {
      await runner.createTable(
        new Table({
          name: "chat_artifact_versions",
          columns: [
            {
              name: "id",
              type: "int",
              isPrimary: true,
              isGenerated: true,
              generationStrategy: "increment",
            },
            { name: "artifactId", type: "varchar", length: "36" },
            { name: "userId", type: "int" },
            { name: "revision", type: "int" },
            { name: "title", type: "varchar", length: "200" },
            { name: "content", type: text },
            { name: "author", type: "varchar", length: "10" },
            moment("createdAt"),
          ],
        }),
      );
      await runner.createIndices("chat_artifact_versions", [
        new TableIndex({
          name: "UQ_chat_artifact_versions",
          columnNames: ["artifactId", "revision"],
          isUnique: true,
        }),
        new TableIndex({
          name: "IDX_chat_artifact_versions_user",
          columnNames: ["userId"],
        }),
      ]);
    }
  }

  async down(runner: QueryRunner) {
    await runner.dropTable("chat_artifact_versions", true);
    await runner.dropTable("chat_artifacts", true);
  }
}
