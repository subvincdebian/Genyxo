import { MigrationInterface, QueryRunner } from "typeorm";
import { addColumns, dropColumns, isPostgres } from "../schema-steps";

export class StoredFiles1791936002002 implements MigrationInterface {
  name = "StoredFiles1791936002002";

  async up(runner: QueryRunner) {
    await addColumns(runner, "chat_projects", [
      { name: "fileList", type: "json", isNullable: true },
    ]);
    await addColumns(runner, "knowledge_sources", [
      {
        name: "fileData",
        type: isPostgres(runner) ? "bytea" : "longblob",
        isNullable: true,
      },
    ]);
  }

  async down(runner: QueryRunner) {
    await dropColumns(runner, "knowledge_sources", ["fileData"]);
    await dropColumns(runner, "chat_projects", ["fileList"]);
  }
}
