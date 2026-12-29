import { MigrationInterface, QueryRunner } from "typeorm";
import { addColumns, addIndex, dropColumns, dropIndex } from "../schema-steps";

export class NotificationLinks1791936002000 implements MigrationInterface {
  name = "NotificationLinks1791936002000";

  async up(runner: QueryRunner) {
    await addColumns(runner, "notifications", [
      { name: "link", type: "varchar", length: "512", isNullable: true },
      { name: "category", type: "varchar", length: "32", isNullable: true },
    ]);
    await addIndex(runner, "notifications", "IDX_notifications_created", [
      "createdAt",
    ]);
  }

  async down(runner: QueryRunner) {
    await dropIndex(runner, "notifications", "IDX_notifications_created");
    await dropColumns(runner, "notifications", ["link", "category"]);
  }
}
