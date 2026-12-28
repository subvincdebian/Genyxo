import {
  MigrationInterface,
  QueryRunner,
  Table,
  TableColumn,
  TableIndex,
  type TableColumnOptions,
} from "typeorm";

export class StaffPortal1791936001000 implements MigrationInterface {
  name = "StaffPortal1791936001000";

  async up(runner: QueryRunner) {
    const postgres = runner.connection.options.type === "postgres";
    const id = (name: string) => (postgres ? `"${name}"` : `\`${name}\``);
    const moment = (
      name: string,
      options: Partial<TableColumnOptions> = {},
    ): TableColumnOptions => ({
      name,
      type: postgres ? "timestamp" : "datetime",
      ...options,
    });
    const now = postgres ? "now()" : "CURRENT_TIMESTAMP";
    const serial: TableColumnOptions = {
      name: "id",
      type: "int",
      isPrimary: true,
      isGenerated: true,
      generationStrategy: "increment",
    };
    const total = (name: string, type = "int"): TableColumnOptions => ({
      name,
      type,
      default: 0,
    });

    if (!(await runner.hasColumn("users", "blockedAt")))
      await runner.addColumn(
        "users",
        new TableColumn(moment("blockedAt", { isNullable: true })),
      );
    if (!(await runner.hasColumn("users", "createdAt")))
      await runner.addColumn(
        "users",
        new TableColumn(moment("createdAt", { isNullable: true })),
      );
    const first = ["messages", "transactions", "auth_sessions"].map(
      (table) =>
        `SELECT ${id("userId")}, MIN(${id("createdAt")}) AS ${id("at")} FROM ${table} GROUP BY ${id("userId")}`,
    );
    const known = `(SELECT ${id("userId")}, MIN(${id("at")}) AS ${id("at")} FROM (${first.join(" UNION ALL ")}) e GROUP BY ${id("userId")}) f`;
    await runner.query(
      postgres
        ? `UPDATE users SET "createdAt" = f."at" FROM ${known} WHERE f."userId" = users."id" AND users."createdAt" IS NULL`
        : `UPDATE users u JOIN ${known} ON f.\`userId\` = u.\`id\` SET u.\`createdAt\` = f.\`at\` WHERE u.\`createdAt\` IS NULL`,
    );
    await runner.query(
      postgres
        ? `ALTER TABLE users ALTER COLUMN "createdAt" SET DEFAULT now()`
        : "ALTER TABLE `users` MODIFY COLUMN `createdAt` datetime NULL DEFAULT CURRENT_TIMESTAMP",
    );
    await this.index(runner, "users", "IDX_users_created", ["createdAt"]);

    const chain: TableColumnOptions[] = [
      { name: "org_id", type: "varchar", length: "36", isNullable: true },
      { name: "sequence_number", type: "bigint", isNullable: true },
      { name: "prev_hash", type: "varchar", length: "64", isNullable: true },
      { name: "entry_hash", type: "varchar", length: "64", isNullable: true },
    ];
    for (const column of chain)
      if (!(await runner.hasColumn("audit_logs", column.name)))
        await runner.addColumn("audit_logs", new TableColumn(column));
    await this.index(runner, "audit_logs", "IDX_audit_org", ["org_id"]);

    if (!(await runner.hasTable("staff_members")))
      await runner.createTable(
        new Table({
          name: "staff_members",
          columns: [
            serial,
            { name: "userId", type: "int" },
            { name: "role", type: "varchar", length: "20" },
            {
              name: "status",
              type: "varchar",
              length: "20",
              default: "'active'",
            },
            { name: "addedBy", type: "int", isNullable: true },
            { name: "accessVersion", type: "int", default: 1 },
            {
              name: "totpSecret",
              type: "varchar",
              length: "512",
              isNullable: true,
            },
            moment("totpConfirmedAt", { isNullable: true }),
            total("totpLastStep"),
            { name: "recoveryCodes", type: "json", isNullable: true },
            moment("createdAt", { default: now }),
            moment("lastSeenAt", { isNullable: true }),
          ],
          foreignKeys: [
            {
              name: "FK_staff_members_user",
              columnNames: ["userId"],
              referencedTableName: "users",
              referencedColumnNames: ["id"],
              onDelete: "CASCADE",
            },
          ],
          indices: [
            {
              name: "UQ_staff_members_user",
              columnNames: ["userId"],
              isUnique: true,
            },
          ],
        }),
      );
    await runner.query(
      `INSERT INTO staff_members (${id("userId")}, ${id("role")}) SELECT u.${id("id")}, CASE WHEN u.${id("id")} = (SELECT MIN(o.${id("id")}) FROM users o WHERE o.${id("role")} = 'admin') THEN 'owner' ELSE 'admin' END FROM users u WHERE u.${id("role")} = 'admin' AND NOT EXISTS (SELECT 1 FROM staff_members s)`,
    );

    if (!(await runner.hasTable("activity_daily"))) {
      await runner.createTable(
        new Table({
          name: "activity_daily",
          columns: [
            { name: "day", type: "date", isPrimary: true },
            { name: "userId", type: "int", isPrimary: true },
            { name: "surface", type: "varchar", length: "10", isPrimary: true },
          ],
          indices: [
            {
              name: "IDX_activity_daily_user",
              columnNames: ["userId", "day"],
            },
          ],
        }),
      );
      await runner.query(
        `INSERT INTO activity_daily (${id("day")}, ${id("userId")}, ${id("surface")}) SELECT DISTINCT CAST(m.${id("createdAt")} AS DATE), m.${id("userId")}, 'web' FROM messages m WHERE m.${id("sender")} = 'user' AND m.${id("createdAt")} >= ${postgres ? "now() - INTERVAL '400 days'" : "NOW() - INTERVAL 400 DAY"}`,
      );
    }

    if (!(await runner.hasTable("metrics_daily")))
      await runner.createTable(
        new Table({
          name: "metrics_daily",
          columns: [
            { name: "day", type: "date", isPrimary: true },
            { name: "metric", type: "varchar", length: "40", isPrimary: true },
            {
              name: "dimension",
              type: "varchar",
              length: "150",
              isPrimary: true,
            },
            {
              name: "value",
              type: "decimal",
              precision: 20,
              scale: 4,
              default: 0,
            },
          ],
        }),
      );

    if (!(await runner.hasTable("ai_usage_daily")))
      await runner.createTable(
        new Table({
          name: "ai_usage_daily",
          columns: [
            { name: "day", type: "date", isPrimary: true },
            { name: "model", type: "varchar", length: "150", isPrimary: true },
            { name: "kind", type: "varchar", length: "10", isPrimary: true },
            total("answers"),
            total("errors"),
            total("inputTokens", "bigint"),
            total("outputTokens", "bigint"),
            total("firstTokenMs", "bigint"),
            total("firstTokenCount"),
            total("costMicros", "bigint"),
          ],
        }),
      );

    if (!(await runner.hasTable("service_settings")))
      await runner.createTable(
        new Table({
          name: "service_settings",
          columns: [
            { name: "name", type: "varchar", length: "60", isPrimary: true },
            { name: "value", type: "json" },
            { name: "updatedBy", type: "int", isNullable: true },
            moment("updatedAt"),
          ],
        }),
      );

    if (!(await runner.hasColumn("support_tickets", "assigneeId")))
      await runner.addColumn(
        "support_tickets",
        new TableColumn({ name: "assigneeId", type: "int", isNullable: true }),
      );
    if (!(await runner.hasTable("support_messages"))) {
      await runner.createTable(
        new Table({
          name: "support_messages",
          columns: [
            serial,
            { name: "ticketId", type: "int" },
            { name: "userId", type: "int" },
            { name: "author", type: "varchar", length: "10" },
            { name: "authorId", type: "int", isNullable: true },
            { name: "body", type: "text" },
            postgres
              ? moment("createdAt", { default: now })
              : moment("createdAt", {
                  precision: 6,
                  default: "CURRENT_TIMESTAMP(6)",
                }),
          ],
          indices: [
            {
              name: "IDX_support_messages_ticket",
              columnNames: ["ticketId", "id"],
            },
            { name: "IDX_support_messages_user", columnNames: ["userId"] },
          ],
        }),
      );
      const columns = ["ticketId", "userId", "author", "authorId", "body"]
        .concat("createdAt")
        .map(id)
        .join(", ");
      await runner.query(
        `INSERT INTO support_messages (${columns}) SELECT t.${id("id")}, t.${id("userId")}, 'user', t.${id("userId")}, t.${id("message")}, t.${id("createdAt")} FROM support_tickets t ORDER BY t.${id("id")}`,
      );
      await runner.query(
        `INSERT INTO support_messages (${columns}) SELECT t.${id("id")}, t.${id("userId")}, 'staff', NULL, t.${id("adminResponse")}, COALESCE(t.${id("updatedAt")}, t.${id("createdAt")}) FROM support_tickets t WHERE t.${id("adminResponse")} IS NOT NULL AND t.${id("adminResponse")} <> '' ORDER BY t.${id("id")}`,
      );
    }
    if (!(await runner.hasTable("support_files")))
      await runner.createTable(
        new Table({
          name: "support_files",
          columns: [
            { name: "id", type: "varchar", length: "36", isPrimary: true },
            { name: "ticketId", type: "int" },
            { name: "messageId", type: "int" },
            { name: "userId", type: "int" },
            { name: "name", type: "varchar", length: "200" },
            { name: "mimeType", type: "varchar", length: "100" },
            { name: "size", type: "int" },
            { name: "data", type: postgres ? "bytea" : "longblob" },
          ],
          indices: [
            { name: "IDX_support_files_ticket", columnNames: ["ticketId"] },
            { name: "IDX_support_files_user", columnNames: ["userId"] },
          ],
        }),
      );
  }

  private async index(
    runner: QueryRunner,
    table: string,
    name: string,
    columnNames: string[],
  ) {
    const found = await runner.getTable(table);
    if (!found?.indices.some((index) => index.name === name))
      await runner.createIndex(table, new TableIndex({ name, columnNames }));
  }

  async down(runner: QueryRunner) {
    for (const table of [
      "support_files",
      "support_messages",
      "service_settings",
      "ai_usage_daily",
      "metrics_daily",
      "activity_daily",
      "staff_members",
    ])
      await runner.dropTable(table, true);
    await runner.dropColumn("support_tickets", "assigneeId");
    await runner.dropIndex("audit_logs", "IDX_audit_org");
    await runner.dropIndex("users", "IDX_users_created");
    await runner.dropColumns("users", ["createdAt", "blockedAt"]);
  }
}
