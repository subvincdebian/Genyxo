import { MigrationInterface, QueryRunner, Table } from "typeorm";
import { addColumns, dropColumns } from "../schema-steps";

export class ModelQuality1791936002004 implements MigrationInterface {
  name = "ModelQuality1791936002004";

  async up(runner: QueryRunner) {
    await addColumns(runner, "ai_usage_daily", [
      { name: "cachedTokens", type: "bigint", default: 0 },
    ]);
    if (!(await runner.hasTable("ai_failures_daily")))
      await runner.createTable(
        new Table({
          name: "ai_failures_daily",
          columns: [
            { name: "day", type: "date", isPrimary: true },
            { name: "model", type: "varchar", length: "150", isPrimary: true },
            { name: "reason", type: "varchar", length: "20", isPrimary: true },
            { name: "total", type: "int", default: 0 },
          ],
        }),
      );
  }

  async down(runner: QueryRunner) {
    await runner.dropTable("ai_failures_daily", true);
    await dropColumns(runner, "ai_usage_daily", ["cachedTokens"]);
  }
}
