import { MigrationInterface, QueryRunner } from "typeorm";
import {
  addColumns,
  addIndex,
  dropColumns,
  dropIndex,
  moment,
} from "../schema-steps";

const TABLES = [
  "conversation",
  "chat_projects",
  "chat_library_items",
  "chat_artifacts",
  "generated_media",
];

export class ChatTrash1791936002001 implements MigrationInterface {
  name = "ChatTrash1791936002001";

  async up(runner: QueryRunner) {
    for (const table of TABLES) {
      await addColumns(runner, table, [moment(runner, "deletedAt")]);
      await addIndex(runner, table, `IDX_${table}_deleted`, ["deletedAt"]);
    }
  }

  async down(runner: QueryRunner) {
    for (const table of TABLES) {
      await dropIndex(runner, table, `IDX_${table}_deleted`);
      await dropColumns(runner, table, ["deletedAt"]);
    }
  }
}
