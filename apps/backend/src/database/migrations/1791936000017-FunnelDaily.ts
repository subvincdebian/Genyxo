import { MigrationInterface, QueryRunner, Table, TableIndex } from "typeorm";

/** Daily marketing-funnel counters (no personal data). */
export class FunnelDaily1791936000017 implements MigrationInterface {
  name = "FunnelDaily1791936000017";
  async up(runner: QueryRunner) {
    if (await runner.hasTable("funnel_daily")) return;
    await runner.createTable(
      new Table({
        name: "funnel_daily",
        columns: [
          {
            name: "id",
            type: "int",
            isPrimary: true,
            isGenerated: true,
            generationStrategy: "increment",
          },
          { name: "day", type: "date" },
          { name: "event", type: "varchar", length: "40" },
          { name: "label", type: "varchar", length: "40", default: "''" },
          { name: "count", type: "int", unsigned: true, default: 0 },
        ],
      }),
    );
    await runner.createIndex(
      "funnel_daily",
      new TableIndex({
        name: "UQ_funnel_daily_day_event_label",
        columnNames: ["day", "event", "label"],
        isUnique: true,
      }),
    );
  }
  async down(runner: QueryRunner) {
    await runner.dropTable("funnel_daily", true);
  }
}
